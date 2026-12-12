"""tusd's HTTP hooks (https://tus.github.io/tusd/advanced-topics/hooks/).

tusd calls POST /internal/tusd-hooks on these events:
- pre-create: may this browser start this upload? Creates the media row (status uploading)
  and hands tusd a secret upload id to use as the file name.
- post-finish: the upload is complete. Marks the media processing and enqueues the job.
- post-terminate: the browser cancelled the upload. Removes the media row.

The endpoint answers 200 with a JSON hook response. A rejection carries the status and
message tusd passes on to the browser. Caddy never routes /internal/*; the secret is a
second line of defence. Caddy (Vite in development) adds it as X-Hook-Secret to every
request it passes to tusd, overwriting the client's, and tusd forwards that header
(-hooks-http-forward-headers). Not in the URL: that would put it into tusd's startup log
and the access log."""

import hmac
import json
import secrets
import uuid
from datetime import timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Header
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio import ratelimit
from purrfolio.audit import record_audit
from purrfolio.auth.sessions import SESSION_COOKIE, resolve_session
from purrfolio.config import Settings
from purrfolio.deps import AppSettings, Db
from purrfolio.errors import not_found
from purrfolio.jobs import JobType, enqueue
from purrfolio.models.cat import Cat
from purrfolio.models.media import Media, MediaKind, MediaStatus
from purrfolio.models.user import User
from purrfolio.policy import Action, can
from purrfolio.settings_store import get_value
from purrfolio.timeutil import utcnow

router = APIRouter(prefix="/internal", include_in_schema=False)

MB = 1024 * 1024
MAX_PHOTO_BYTES = 25 * MB  # the browser already resized the photo to 2048 px
UPLOADS_PER_HOUR = 100
FILE_TYPES: dict[str, MediaKind] = {
    "image/jpeg": MediaKind.PHOTO,
    "image/png": MediaKind.PHOTO,
    "image/webp": MediaKind.PHOTO,
    "video/mp4": MediaKind.VIDEO,
    "video/quicktime": MediaKind.VIDEO,
    "video/webm": MediaKind.VIDEO,
}
COUNTED = (MediaStatus.UPLOADING, MediaStatus.PROCESSING, MediaStatus.READY)


class _TusdModel(BaseModel):
    # tusd may add fields in later versions: ignore what we don't use.
    model_config = ConfigDict(extra="ignore")


class HookUpload(_TusdModel):
    id: str | None = Field(default=None, alias="ID")
    size: int | None = Field(default=None, alias="Size")
    size_is_deferred: bool = Field(default=False, alias="SizeIsDeferred")
    offset: int = Field(default=0, alias="Offset")
    meta: dict[str, str] = Field(default_factory=dict, alias="MetaData")


class HookRequest(_TusdModel):
    header: dict[str, list[str]] = Field(default_factory=dict, alias="Header")

    def first(self, name: str) -> str | None:
        """First value of a browser request header (names are case-insensitive)."""
        for key, values in self.header.items():
            if key.lower() == name.lower() and values:
                return values[0]
        return None


class HookEvent(_TusdModel):
    upload: HookUpload = Field(alias="Upload")
    http_request: HookRequest = Field(default_factory=HookRequest, alias="HTTPRequest")


class HookIn(_TusdModel):
    type: str = Field(alias="Type")
    event: HookEvent = Field(alias="Event")


def _reject(status: int, message: str) -> dict[str, Any]:
    return {
        "RejectUpload": True,
        "HTTPResponse": {
            "StatusCode": status,
            "Body": json.dumps({"detail": message}),
            "Header": {"Content-Type": "application/json"},
        },
    }


def _cookie(header: str | None, name: str) -> str | None:
    for part in (header or "").split(";"):
        key, _, value = part.strip().partition("=")
        if key == name and value:
            return value
    return None


def _uuid(raw: str | None) -> uuid.UUID | None:
    try:
        return uuid.UUID(raw or "")
    except ValueError:
        return None


@router.post("/tusd-hooks")
async def tusd_hook(
    body: HookIn,
    db: Db,
    settings: AppSettings,
    secret: Annotated[str, Header(alias="X-Hook-Secret", include_in_schema=False)] = "",
) -> dict[str, Any]:
    if not hmac.compare_digest(secret.encode(), settings.hook_secret.encode()):
        raise not_found()
    match body.type:
        case "pre-create":
            return await _pre_create(db, settings, body.event)
        case "post-finish":
            await _post_finish(db, body.event.upload)
        case "post-terminate":
            await _post_terminate(db, body.event.upload)
    return {}


async def _pre_create(db: AsyncSession, settings: Settings, event: HookEvent) -> dict[str, Any]:
    upload, request = event.upload, event.http_request
    # tusd sends no Origin of its own; this is the browser's, checked like origin.py does.
    if request.first("Origin") != settings.app_origin:
        return _reject(403, "Origin not allowed")
    token = _cookie(request.first("Cookie"), SESSION_COOKIE)
    user = await resolve_session(db, token, settings=settings, now=utcnow()) if token else None
    if user is None:
        return _reject(401, "Not logged in")

    cat_id = _uuid(upload.meta.get("cat_id"))
    cat = None
    if cat_id is not None:
        # Locked until commit, so parallel uploads for one cat are counted one after another.
        cat = (
            await db.execute(select(Cat).where(Cat.id == cat_id).with_for_update())
        ).scalar_one_or_none()
    if cat is None or not can(user, Action.EDIT_CAT, cat):
        return _reject(404, "Not found")

    kind = FILE_TYPES.get(upload.meta.get("filetype", "").lower())
    if kind is None:
        return _reject(415, "Upload a JPEG, PNG or WebP photo, or an MP4, MOV or WebM video")
    if upload.size_is_deferred or upload.size is None:
        return _reject(411, "The upload size must be known in advance")
    max_bytes: int = (
        MAX_PHOTO_BYTES
        if kind == MediaKind.PHOTO
        else await get_value(db, "max_video_upload_mb") * MB
    )
    if upload.size > max_bytes:
        return _reject(413, f"The file is larger than {max_bytes // MB} MB")

    limit_key = "max_photos_per_cat" if kind == MediaKind.PHOTO else "max_videos_per_cat"
    limit: int = await get_value(db, limit_key)
    used = await db.scalar(
        select(func.count())
        .select_from(Media)
        .where(Media.cat_id == cat.id, Media.kind == kind, Media.status.in_(COUNTED))
    )
    if (used or 0) >= limit:
        noun = "photos" if kind == MediaKind.PHOTO else "videos"
        return _reject(409, f"This cat already has {limit} {noun}, the maximum")

    allowed = await ratelimit.hit(
        db,
        f"upload:{user.id}",
        limit=UPLOADS_PER_HOUR,
        window=timedelta(hours=1),
        now=utcnow(),
    )
    if not allowed:
        await db.commit()  # keep the count
        return _reject(429, "Too many uploads. Try again in an hour")

    position = await db.scalar(
        select(func.coalesce(func.max(Media.position) + 1, 0)).where(Media.cat_id == cat.id)
    )
    media = Media(
        cat_id=cat.id,
        kind=kind,
        status=MediaStatus.UPLOADING,
        position=position or 0,
        uploaded_by=user.id,
        upload_id=secrets.token_hex(16),
    )
    db.add(media)
    await db.commit()
    return {"ChangeFileInfo": {"ID": media.upload_id}}


async def _uploading(db: AsyncSession, upload_id: str | None) -> Media | None:
    if not upload_id:
        return None
    return (
        await db.execute(
            select(Media)
            .where(Media.upload_id == upload_id, Media.status == MediaStatus.UPLOADING)
            .with_for_update()
        )
    ).scalar_one_or_none()


async def _post_finish(db: AsyncSession, upload: HookUpload) -> None:
    media = await _uploading(db, upload.id)
    if media is None or upload.size is None or upload.offset != upload.size:
        return  # unknown, already handled, or not complete: nothing to do
    media.status = MediaStatus.PROCESSING
    await enqueue(db, JobType.PROCESS_MEDIA, {"media_id": str(media.id)})
    await record_audit(
        db,
        actor=await db.get(User, media.uploaded_by) if media.uploaded_by else None,
        entity="cat",
        entity_id=media.cat_id,
        action="add_media",
        changes={"media": [None, {"id": str(media.id), "kind": media.kind.value}]},
    )
    await db.commit()


async def _post_terminate(db: AsyncSession, upload: HookUpload) -> None:
    media = await _uploading(db, upload.id)
    if media is not None:
        await db.delete(media)
        await db.commit()
