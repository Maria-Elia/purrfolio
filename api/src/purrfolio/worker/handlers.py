"""What each job type does."""

import asyncio
import uuid
from pathlib import Path
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.config import Settings
from purrfolio.jobs import JobType, PermanentJobError
from purrfolio.mail.notifications import build_email
from purrfolio.mail.sender import EmailSender
from purrfolio.media.files import new_key, output_names
from purrfolio.media.processing import InvalidMediaError, process_photo, process_video
from purrfolio.models.media import Media, MediaKind, MediaStatus
from purrfolio.settings_store import get_value
from purrfolio.timeutil import utcnow
from purrfolio.translation.client import NoTranslator, Translator
from purrfolio.translation.service import translate_cat
from purrfolio.worker.hourly import run_hourly
from purrfolio.worker.nightly import run_nightly
from purrfolio.worker.runner import JobHandler


async def _processing_media(db: AsyncSession, payload: dict[str, Any]) -> Media | None:
    media = await db.get(Media, uuid.UUID(str(payload["media_id"])))
    if media is None or media.status != MediaStatus.PROCESSING or media.upload_id is None:
        return None
    return media


def _remove(folder: Path, names: list[str]) -> None:
    for name in names:
        (folder / name).unlink(missing_ok=True)


def _upload_files(upload_id: str) -> list[str]:
    return [upload_id, f"{upload_id}.info"]


async def process_media(db: AsyncSession, payload: dict[str, Any], *, settings: Settings) -> None:
    """Turn a finished upload into the served files and delete the original.
    If the media (or its cat) was deleted meanwhile there is nothing to do: the
    nightly garbage collector removes the orphaned upload."""
    media = await _processing_media(db, payload)
    if media is None or media.upload_id is None:
        return
    source = settings.upload_dir / media.upload_id
    key = new_key()
    duration: float | None = None
    try:
        if media.kind == MediaKind.PHOTO:
            await asyncio.to_thread(process_photo, source, settings.media_dir, key)
        else:
            max_seconds: int = await get_value(db, "max_video_seconds")
            _, duration = await asyncio.to_thread(
                process_video, source, settings.media_dir, key, max_seconds=max_seconds
            )
    except Exception as exc:
        _remove(settings.media_dir, output_names(media.kind, key))
        if isinstance(exc, InvalidMediaError):
            raise PermanentJobError(str(exc)) from exc
        raise
    media.file_key = key
    media.duration_seconds = duration
    media.status = MediaStatus.READY
    _remove(settings.upload_dir, _upload_files(media.upload_id))


async def mark_failed(db: AsyncSession, payload: dict[str, Any], *, settings: Settings) -> None:
    """After the last try: the rescuer sees "Couldn't be processed, try another file"."""
    media = await _processing_media(db, payload)
    if media is None or media.upload_id is None:
        return
    media.status = MediaStatus.FAILED
    _remove(settings.upload_dir, _upload_files(media.upload_id))


async def send_email(
    db: AsyncSession, payload: dict[str, Any], *, app_url: str, mailer: EmailSender
) -> None:
    """Render and send a notification. A sending error raises, so the job is retried.
    Delivery is at least once: a crash after sending and before the commit sends again."""
    email = await build_email(db, payload, app_url=app_url)
    if email is not None:
        await mailer.send(email)


def make_handlers(
    settings: Settings, mailer: EmailSender, translator: Translator | None = None
) -> dict[str, JobHandler]:
    active_translator: Translator = translator or NoTranslator()

    async def run_process_media(db: AsyncSession, payload: dict[str, Any]) -> None:
        await process_media(db, payload, settings=settings)

    async def give_up_process_media(db: AsyncSession, payload: dict[str, Any]) -> None:
        await mark_failed(db, payload, settings=settings)

    async def run_nightly_job(db: AsyncSession, payload: dict[str, Any]) -> None:
        await run_nightly(db, settings=settings, now=utcnow())

    async def run_hourly_job(db: AsyncSession, payload: dict[str, Any]) -> None:
        await run_hourly(db, now=utcnow())

    async def run_send_email(db: AsyncSession, payload: dict[str, Any]) -> None:
        await send_email(db, payload, app_url=settings.app_url, mailer=mailer)

    async def run_translate(db: AsyncSession, payload: dict[str, Any]) -> None:
        await translate_cat(db, payload, translator=active_translator, now=utcnow())

    return {
        JobType.TRANSLATE.value: JobHandler(run_translate),
        JobType.PROCESS_MEDIA.value: JobHandler(run_process_media, give_up_process_media),
        JobType.NIGHTLY.value: JobHandler(run_nightly_job),
        JobType.SEND_EMAIL.value: JobHandler(run_send_email),
        JobType.HOURLY.value: JobHandler(run_hourly_job),
    }
