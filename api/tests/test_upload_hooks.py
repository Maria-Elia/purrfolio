import json
from collections.abc import Callable
from datetime import UTC, datetime

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.config import Settings
from purrfolio.media import hooks
from purrfolio.models.audit import AuditLog
from purrfolio.models.cat import Cat
from purrfolio.models.job import Job
from purrfolio.models.media import Media, MediaKind, MediaStatus
from purrfolio.models.user import Role, User
from tests.helpers import (
    HOOK_SECRET,
    add_media,
    hook_event,
    make_cat,
    make_user,
    session_cookie,
    set_setting,
)

HOOKS = "/internal/tusd-hooks"
MB = 1024 * 1024


@pytest.fixture
def tusd(make_client: Callable[..., AsyncClient]) -> AsyncClient:
    """tusd calls the hooks server-to-server: no Origin header. Caddy adds the secret to the
    client's request, tusd forwards it."""
    client = make_client(origin=None)
    client.headers["X-Hook-Secret"] = HOOK_SECRET
    return client


async def _rescuer_with_cat(db: AsyncSession, settings: Settings) -> tuple[User, Cat, str]:
    rescuer = await make_user(db, "rescuer@example.com", Role.RESCUER)
    cat = await make_cat(db, rescuer)
    return rescuer, cat, await session_cookie(db, rescuer, settings)


def _meta(cat: Cat, filetype: str = "image/jpeg") -> dict[str, str]:
    return {"cat_id": str(cat.id), "filetype": filetype, "filename": "luna.jpg"}


async def _all_media(db: AsyncSession) -> list[Media]:
    result = await db.execute(
        select(Media).order_by(Media.position).execution_options(populate_existing=True)
    )
    return list(result.scalars())


async def _jobs(db: AsyncSession) -> list[Job]:
    return list((await db.execute(select(Job))).scalars())


def _rejection(r: Response) -> tuple[int, str]:
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["RejectUpload"] is True
    response = body["HTTPResponse"]
    detail: str = json.loads(response["Body"])["detail"]
    return response["StatusCode"], detail


async def test_wrong_secret_is_not_found(tusd: AsyncClient) -> None:
    r = await tusd.post(HOOKS, json=hook_event("pre-create"), headers={"X-Hook-Secret": "wrong"})
    assert r.status_code == 404


async def test_missing_secret_is_not_found(make_client: Callable[..., AsyncClient]) -> None:
    r = await make_client(origin=None).post(HOOKS, json=hook_event("pre-create"))
    assert r.status_code == 404


async def test_secret_in_the_query_string_is_not_enough(
    make_client: Callable[..., AsyncClient],
) -> None:
    """A query string ends up in access logs, so the API doesn't take it."""
    r = await make_client(origin=None).post(
        f"{HOOKS}?secret={HOOK_SECRET}", json=hook_event("pre-create")
    )
    assert r.status_code == 404


async def test_pre_create_creates_uploading_media(
    db: AsyncSession, settings: Settings, tusd: AsyncClient
) -> None:
    rescuer, cat, cookie = await _rescuer_with_cat(db, settings)

    r = await tusd.post(HOOKS, json=hook_event("pre-create", cookie=cookie, metadata=_meta(cat)))

    assert r.status_code == 200
    [media] = await _all_media(db)
    assert r.json() == {"ChangeFileInfo": {"ID": media.upload_id}}
    assert media.upload_id is not None
    assert len(media.upload_id) == 32
    assert media.cat_id == cat.id
    assert media.kind == MediaKind.PHOTO
    assert media.status == MediaStatus.UPLOADING
    assert media.uploaded_by == rescuer.id
    assert media.position == 0


async def test_positions_follow_existing_media(
    db: AsyncSession, settings: Settings, tusd: AsyncClient
) -> None:
    _, cat, cookie = await _rescuer_with_cat(db, settings)
    await add_media(db, cat, position=4)

    await tusd.post(HOOKS, json=hook_event("pre-create", cookie=cookie, metadata=_meta(cat)))

    assert [m.position for m in await _all_media(db)] == [4, 5]


async def test_admin_may_upload_to_any_cat(
    db: AsyncSession, settings: Settings, tusd: AsyncClient
) -> None:
    rescuer = await make_user(db, "rescuer@example.com", Role.RESCUER)
    admin = await make_user(db, "admin@example.com", Role.ADMIN)
    cat = await make_cat(db, rescuer)
    cookie = await session_cookie(db, admin, settings)

    r = await tusd.post(HOOKS, json=hook_event("pre-create", cookie=cookie, metadata=_meta(cat)))

    assert "ChangeFileInfo" in r.json()


async def test_video_is_accepted(db: AsyncSession, settings: Settings, tusd: AsyncClient) -> None:
    _, cat, cookie = await _rescuer_with_cat(db, settings)

    await tusd.post(
        HOOKS,
        json=hook_event(
            "pre-create", cookie=cookie, metadata=_meta(cat, "video/quicktime"), size=150 * MB
        ),
    )

    [media] = await _all_media(db)
    assert media.kind == MediaKind.VIDEO


async def test_not_logged_in_is_rejected(
    db: AsyncSession, settings: Settings, tusd: AsyncClient
) -> None:
    _, cat, _ = await _rescuer_with_cat(db, settings)

    r = await tusd.post(HOOKS, json=hook_event("pre-create", metadata=_meta(cat)))

    assert _rejection(r)[0] == 401
    assert await _all_media(db) == []


async def test_foreign_browser_origin_is_rejected(
    db: AsyncSession, settings: Settings, tusd: AsyncClient
) -> None:
    _, cat, cookie = await _rescuer_with_cat(db, settings)

    r = await tusd.post(
        HOOKS,
        json=hook_event(
            "pre-create", cookie=cookie, origin="https://evil.example", metadata=_meta(cat)
        ),
    )

    assert _rejection(r)[0] == 403


async def test_other_rescuers_cat_is_not_found(
    db: AsyncSession, settings: Settings, tusd: AsyncClient
) -> None:
    owner = await make_user(db, "owner@example.com", Role.RESCUER)
    cat = await make_cat(db, owner)
    _, _, cookie = await _rescuer_with_cat(db, settings)

    r = await tusd.post(HOOKS, json=hook_event("pre-create", cookie=cookie, metadata=_meta(cat)))

    assert _rejection(r)[0] == 404


@pytest.mark.parametrize("cat_id", ["", "not-a-uuid", "6b1f0d5e-9a1c-4c1e-8f43-0d2a4b0f0c11"])
async def test_missing_or_unknown_cat_is_not_found(
    db: AsyncSession, settings: Settings, tusd: AsyncClient, cat_id: str
) -> None:
    _, _, cookie = await _rescuer_with_cat(db, settings)
    metadata = {"cat_id": cat_id, "filetype": "image/jpeg"}

    r = await tusd.post(HOOKS, json=hook_event("pre-create", cookie=cookie, metadata=metadata))

    assert _rejection(r)[0] == 404


async def test_archived_cat_is_not_found(
    db: AsyncSession, settings: Settings, tusd: AsyncClient
) -> None:
    rescuer = await make_user(db, "rescuer@example.com", Role.RESCUER)
    cat = await make_cat(db, rescuer, archived_at=datetime(2026, 1, 1, tzinfo=UTC))
    cookie = await session_cookie(db, rescuer, settings)

    r = await tusd.post(HOOKS, json=hook_event("pre-create", cookie=cookie, metadata=_meta(cat)))

    assert _rejection(r)[0] == 404


@pytest.mark.parametrize("filetype", ["image/gif", "application/pdf", ""])
async def test_unsupported_file_type_is_rejected(
    db: AsyncSession, settings: Settings, tusd: AsyncClient, filetype: str
) -> None:
    _, cat, cookie = await _rescuer_with_cat(db, settings)

    r = await tusd.post(
        HOOKS, json=hook_event("pre-create", cookie=cookie, metadata=_meta(cat, filetype))
    )

    assert _rejection(r)[0] == 415


async def test_unknown_size_is_rejected(
    db: AsyncSession, settings: Settings, tusd: AsyncClient
) -> None:
    _, cat, cookie = await _rescuer_with_cat(db, settings)

    r = await tusd.post(
        HOOKS,
        json=hook_event("pre-create", cookie=cookie, metadata=_meta(cat), size=None, deferred=True),
    )

    assert _rejection(r)[0] == 411


async def test_too_large_photo_is_rejected(
    db: AsyncSession, settings: Settings, tusd: AsyncClient
) -> None:
    _, cat, cookie = await _rescuer_with_cat(db, settings)

    r = await tusd.post(
        HOOKS,
        json=hook_event("pre-create", cookie=cookie, metadata=_meta(cat), size=25 * MB + 1),
    )

    assert _rejection(r) == (413, "The file is larger than 25 MB")


async def test_video_size_limit_is_a_setting(
    db: AsyncSession, settings: Settings, tusd: AsyncClient
) -> None:
    _, cat, cookie = await _rescuer_with_cat(db, settings)
    await set_setting(db, "max_video_upload_mb", 10)

    r = await tusd.post(
        HOOKS,
        json=hook_event(
            "pre-create", cookie=cookie, metadata=_meta(cat, "video/mp4"), size=10 * MB + 1
        ),
    )

    assert _rejection(r) == (413, "The file is larger than 10 MB")


async def test_uploads_in_progress_count_towards_the_limit(
    db: AsyncSession, settings: Settings, tusd: AsyncClient
) -> None:
    _, cat, cookie = await _rescuer_with_cat(db, settings)
    await set_setting(db, "max_photos_per_cat", 2)
    await add_media(db, cat, status=MediaStatus.UPLOADING)
    await add_media(db, cat, status=MediaStatus.PROCESSING)

    r = await tusd.post(HOOKS, json=hook_event("pre-create", cookie=cookie, metadata=_meta(cat)))

    assert _rejection(r)[0] == 409


async def test_failed_media_does_not_count(
    db: AsyncSession, settings: Settings, tusd: AsyncClient
) -> None:
    _, cat, cookie = await _rescuer_with_cat(db, settings)
    await set_setting(db, "max_photos_per_cat", 2)
    await add_media(db, cat, status=MediaStatus.READY)
    await add_media(db, cat, status=MediaStatus.FAILED)

    r = await tusd.post(HOOKS, json=hook_event("pre-create", cookie=cookie, metadata=_meta(cat)))

    assert "ChangeFileInfo" in r.json()


async def test_photo_and_video_limits_are_separate(
    db: AsyncSession, settings: Settings, tusd: AsyncClient
) -> None:
    _, cat, cookie = await _rescuer_with_cat(db, settings)
    await set_setting(db, "max_videos_per_cat", 0)

    video = await tusd.post(
        HOOKS, json=hook_event("pre-create", cookie=cookie, metadata=_meta(cat, "video/mp4"))
    )
    photo = await tusd.post(
        HOOKS, json=hook_event("pre-create", cookie=cookie, metadata=_meta(cat))
    )

    assert _rejection(video)[0] == 409
    assert "ChangeFileInfo" in photo.json()


async def test_uploads_are_rate_limited(
    db: AsyncSession, settings: Settings, tusd: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(hooks, "UPLOADS_PER_HOUR", 1)
    _, cat, cookie = await _rescuer_with_cat(db, settings)
    event = hook_event("pre-create", cookie=cookie, metadata=_meta(cat))

    first = await tusd.post(HOOKS, json=event)
    second = await tusd.post(HOOKS, json=event)

    assert "ChangeFileInfo" in first.json()
    assert _rejection(second)[0] == 429


async def test_post_finish_queues_processing(db: AsyncSession, tusd: AsyncClient) -> None:
    cat = await make_cat(db, None)
    media = await add_media(db, cat, status=MediaStatus.UPLOADING, upload_id="c" * 32)

    r = await tusd.post(
        HOOKS, json=hook_event("post-finish", upload_id="c" * 32, size=1000, offset=1000)
    )

    assert r.status_code == 200
    assert r.json() == {}
    [refreshed] = await _all_media(db)
    assert refreshed.status == MediaStatus.PROCESSING
    [job] = await _jobs(db)
    assert job.type == "process_media"
    assert job.payload == {"media_id": str(media.id)}


async def test_post_finish_twice_queues_one_job_and_records_one_change(
    db: AsyncSession, tusd: AsyncClient
) -> None:
    rescuer = await make_user(db, "anna@example.com", Role.RESCUER)
    cat = await make_cat(db, rescuer)
    media = await add_media(
        db, cat, status=MediaStatus.UPLOADING, upload_id="c" * 32, uploaded_by=rescuer.id
    )
    event = hook_event("post-finish", upload_id="c" * 32, size=1000, offset=1000)

    await tusd.post(HOOKS, json=event)
    await tusd.post(HOOKS, json=event)

    assert len(await _jobs(db)) == 1
    entry = (await db.execute(select(AuditLog))).scalar_one()
    assert (entry.action, entry.entity_id, entry.actor_id) == (
        "add_media",
        str(cat.id),
        rescuer.id,
    )
    assert entry.changes == {"media": [None, {"id": str(media.id), "kind": "photo"}]}


async def test_post_finish_ignores_incomplete_and_unknown_uploads(
    db: AsyncSession, tusd: AsyncClient
) -> None:
    cat = await make_cat(db, None)
    await add_media(db, cat, status=MediaStatus.UPLOADING, upload_id="c" * 32)

    await tusd.post(HOOKS, json=hook_event("post-finish", upload_id="c" * 32, offset=10))
    await tusd.post(HOOKS, json=hook_event("post-finish", upload_id="d" * 32, offset=1000))

    [media] = await _all_media(db)
    assert media.status == MediaStatus.UPLOADING
    assert await _jobs(db) == []


async def test_post_terminate_removes_the_unfinished_upload(
    db: AsyncSession, tusd: AsyncClient
) -> None:
    cat = await make_cat(db, None)
    await add_media(db, cat, status=MediaStatus.UPLOADING, upload_id="c" * 32)
    await add_media(db, cat, status=MediaStatus.PROCESSING, upload_id="d" * 32)

    await tusd.post(HOOKS, json=hook_event("post-terminate", upload_id="c" * 32))
    await tusd.post(HOOKS, json=hook_event("post-terminate", upload_id="d" * 32))

    assert [m.upload_id for m in await _all_media(db)] == ["d" * 32]


async def test_other_events_are_accepted_and_ignored(tusd: AsyncClient) -> None:
    r = await tusd.post(HOOKS, json=hook_event("post-receive", upload_id="c" * 32))
    assert r.status_code == 200
    assert r.json() == {}
