import uuid
from collections.abc import Callable
from datetime import datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from purrfolio.config import Settings
from purrfolio.db import make_sessionmaker
from purrfolio.jobs import JobType, enqueue
from purrfolio.mail.sender import MemoryEmailSender
from purrfolio.media.files import output_names
from purrfolio.models.job import Job, JobStatus
from purrfolio.models.media import Media, MediaKind, MediaStatus
from purrfolio.timeutil import utcnow
from purrfolio.worker import handlers as handlers_module
from purrfolio.worker.handlers import make_handlers
from purrfolio.worker.runner import JobHandler, run_once
from tests.helpers import add_media, make_cat, write_jpeg, write_video


@pytest.fixture
def sessionmaker(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return make_sessionmaker(engine)


@pytest.fixture
def handlers(settings: Settings) -> dict[str, JobHandler]:
    return make_handlers(settings, MemoryEmailSender())


def at(moment: datetime) -> Callable[[], datetime]:
    return lambda: moment


async def _queued_upload(
    db: AsyncSession,
    settings: Settings,
    write: Callable[[Path], object],
    kind: MediaKind = MediaKind.PHOTO,
) -> Media:
    """A finished upload, as tusd and the post-finish hook leave it."""
    cat = await make_cat(db, None)
    upload_id = uuid.uuid4().hex
    media = await add_media(db, cat, kind=kind, status=MediaStatus.PROCESSING, upload_id=upload_id)
    write(settings.upload_dir / upload_id)
    (settings.upload_dir / f"{upload_id}.info").write_text("{}")
    await enqueue(db, JobType.PROCESS_MEDIA, {"media_id": str(media.id)})
    await db.commit()
    return media


async def _media(db: AsyncSession, media_id: uuid.UUID) -> Media:
    media = await db.get(Media, media_id, populate_existing=True)
    assert media is not None
    return media


async def _only_job(db: AsyncSession) -> Job:
    result = await db.execute(select(Job).execution_options(populate_existing=True))
    return result.scalar_one()


def _names(folder: Path) -> list[str]:
    return sorted(p.name for p in folder.iterdir())


async def test_nothing_to_do(
    sessionmaker: async_sessionmaker[AsyncSession], handlers: dict[str, JobHandler]
) -> None:
    assert await run_once(sessionmaker, handlers) is False


async def test_photo_job_makes_the_media_ready(
    db: AsyncSession,
    settings: Settings,
    sessionmaker: async_sessionmaker[AsyncSession],
    handlers: dict[str, JobHandler],
) -> None:
    queued = await _queued_upload(db, settings, write_jpeg)

    assert await run_once(sessionmaker, handlers) is True

    media = await _media(db, queued.id)
    assert media.status == MediaStatus.READY
    assert media.file_key is not None
    assert len(media.file_key) == 32
    assert media.duration_seconds is None
    assert _names(settings.media_dir) == sorted(output_names(MediaKind.PHOTO, media.file_key))
    assert _names(settings.upload_dir) == []  # the original is gone
    assert await db.scalar(select(func.count()).select_from(Job)) == 0


async def test_video_job_makes_the_media_ready(
    db: AsyncSession,
    settings: Settings,
    sessionmaker: async_sessionmaker[AsyncSession],
    handlers: dict[str, JobHandler],
) -> None:
    queued = await _queued_upload(
        db,
        settings,
        lambda path: write_video(path, seconds=2, size="320x240"),
        kind=MediaKind.VIDEO,
    )

    await run_once(sessionmaker, handlers)

    media = await _media(db, queued.id)
    assert media.status == MediaStatus.READY
    assert media.file_key is not None
    assert media.duration_seconds is not None
    assert 1.5 < media.duration_seconds < 2.5
    assert _names(settings.media_dir) == sorted(output_names(MediaKind.VIDEO, media.file_key))
    assert _names(settings.upload_dir) == []


async def test_invalid_file_fails_at_once(
    db: AsyncSession,
    settings: Settings,
    sessionmaker: async_sessionmaker[AsyncSession],
    handlers: dict[str, JobHandler],
) -> None:
    queued = await _queued_upload(db, settings, lambda path: path.write_bytes(b"not a photo"))

    await run_once(sessionmaker, handlers)

    assert (await _media(db, queued.id)).status == MediaStatus.FAILED
    job = await _only_job(db)
    assert job.status == JobStatus.FAILED
    assert job.attempts == 1
    assert job.last_error is not None
    assert "can't be read" in job.last_error
    assert _names(settings.upload_dir) == []
    assert _names(settings.media_dir) == []


async def test_server_errors_are_retried_then_give_up(
    db: AsyncSession,
    settings: Settings,
    sessionmaker: async_sessionmaker[AsyncSession],
    handlers: dict[str, JobHandler],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def broken(*args: object, **kwargs: object) -> list[Path]:
        raise RuntimeError("disk on fire")

    monkeypatch.setattr(handlers_module, "process_photo", broken)
    queued = await _queued_upload(db, settings, write_jpeg)
    now = utcnow()

    for minutes in (1, 5, 30):
        assert await run_once(sessionmaker, handlers, now=at(now)) is True
        job = await _only_job(db)
        assert job.status == JobStatus.QUEUED
        assert job.run_at == now + timedelta(minutes=minutes)
        assert (await _media(db, queued.id)).status == MediaStatus.PROCESSING
        assert await run_once(sessionmaker, handlers, now=at(now)) is False  # not due yet
        now = job.run_at

    await run_once(sessionmaker, handlers, now=at(now))

    job = await _only_job(db)
    assert job.status == JobStatus.FAILED
    assert job.attempts == 4
    assert (await _media(db, queued.id)).status == MediaStatus.FAILED
    assert _names(settings.upload_dir) == []


async def test_deleted_media_is_skipped(
    db: AsyncSession,
    settings: Settings,
    sessionmaker: async_sessionmaker[AsyncSession],
    handlers: dict[str, JobHandler],
) -> None:
    queued = await _queued_upload(db, settings, write_jpeg)
    await db.delete(queued)
    await db.commit()

    assert await run_once(sessionmaker, handlers) is True

    assert await db.scalar(select(func.count()).select_from(Job)) == 0
    assert _names(settings.media_dir) == []  # the upload is left to the garbage collector


async def test_unknown_job_type_fails(
    db: AsyncSession,
    sessionmaker: async_sessionmaker[AsyncSession],
    handlers: dict[str, JobHandler],
) -> None:
    db.add(Job(type="mystery", run_at=utcnow()))
    await db.commit()

    await run_once(sessionmaker, handlers)

    job = await _only_job(db)
    assert job.status == JobStatus.FAILED
    assert job.last_error is not None
    assert "mystery" in job.last_error
