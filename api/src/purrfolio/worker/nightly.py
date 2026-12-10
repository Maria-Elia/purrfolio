"""The nightly job: retention rules, then the file garbage collector.

Rows are the truth. A file is kept while a media row references it; everything else
older than a day is deleted. So deleting media, cats or archived cats' videos only ever
deletes rows, and the files follow the next night. Every step is idempotent: a failed
night is simply retried."""

import asyncio
import logging
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.config import Settings
from purrfolio.media.files import key_of_file, upload_of_file
from purrfolio.models.auth import AuthSession, LoginCode
from purrfolio.models.cat import Cat
from purrfolio.models.media import Media, MediaKind, MediaStatus
from purrfolio.models.rate_limit import RateLimit
from purrfolio.settings_store import get_value

log = logging.getLogger("purrfolio.worker")

ABANDONED_UPLOAD = timedelta(hours=24)
GARBAGE_AGE = timedelta(hours=24)
RATE_LIMIT_KEEP = timedelta(days=2)


async def _delete_archived_videos(db: AsyncSession, *, now: datetime) -> int:
    """Videos of cats archived longer than archive_video_grace_days. Photos stay forever."""
    grace_days: int = await get_value(db, "archive_video_grace_days")
    archived_long_ago = select(Cat.id).where(Cat.archived_at < now - timedelta(days=grace_days))
    result = await db.execute(
        delete(Media)
        .where(Media.kind == MediaKind.VIDEO, Media.cat_id.in_(archived_long_ago))
        .returning(Media.id)
        .execution_options(synchronize_session=False)
    )
    return len(result.all())


async def _delete_abandoned_uploads(db: AsyncSession, *, now: datetime) -> int:
    """Uploads started but never finished. tusd doesn't expire them itself."""
    result = await db.execute(
        delete(Media)
        .where(
            Media.status == MediaStatus.UPLOADING,
            Media.created_at < now - ABANDONED_UPLOAD,
        )
        .returning(Media.id)
        .execution_options(synchronize_session=False)
    )
    return len(result.all())


async def _delete_expired_logins(db: AsyncSession, *, now: datetime) -> None:
    await db.execute(delete(AuthSession).where(AuthSession.expires_at < now))
    await db.execute(delete(LoginCode).where(LoginCode.expires_at < now))
    await db.execute(delete(RateLimit).where(RateLimit.window_start < now - RATE_LIMIT_KEEP))


def collect_garbage(
    folder: Path,
    live: set[str],
    file_id: Callable[[str], str | None],
    *,
    older_than: datetime,
) -> int:
    """Delete files in `folder` last changed before `older_than` whose id is not in `live`.
    Files whose name isn't one of ours are never touched. Returns the number deleted."""
    removed = 0
    for path in folder.iterdir():
        name_id = file_id(path.name)
        if name_id is None or name_id in live or not path.is_file():
            continue
        if datetime.fromtimestamp(path.stat().st_mtime, tz=UTC) >= older_than:
            continue  # may belong to a job that is running right now
        path.unlink(missing_ok=True)
        removed += 1
    return removed


async def run_nightly(db: AsyncSession, *, settings: Settings, now: datetime) -> None:
    videos = await _delete_archived_videos(db, now=now)
    uploads = await _delete_abandoned_uploads(db, now=now)
    await _delete_expired_logins(db, now=now)
    await db.commit()  # rows first: the files of deleted rows are garbage below

    keys = {key for key in (await db.execute(select(Media.file_key))).scalars() if key is not None}
    live_uploads = {
        upload_id
        for upload_id in (
            await db.execute(
                select(Media.upload_id).where(
                    Media.status.in_([MediaStatus.UPLOADING, MediaStatus.PROCESSING])
                )
            )
        ).scalars()
        if upload_id is not None
    }
    cutoff = now - GARBAGE_AGE
    media_files = await asyncio.to_thread(
        collect_garbage, settings.media_dir, keys, key_of_file, older_than=cutoff
    )
    upload_files = await asyncio.to_thread(
        collect_garbage, settings.upload_dir, live_uploads, upload_of_file, older_than=cutoff
    )
    log.info(
        "Nightly: %d archived videos, %d abandoned uploads, %d media files, %d upload files",
        videos,
        uploads,
        media_files,
        upload_files,
    )
