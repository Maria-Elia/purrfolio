import os
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.config import Settings
from purrfolio.jobs import JobType
from purrfolio.mail.sender import MemoryEmailSender
from purrfolio.media.files import new_key
from purrfolio.models.auth import AuthSession, LoginCode
from purrfolio.models.media import Media, MediaKind, MediaStatus
from purrfolio.models.rate_limit import RateLimit
from purrfolio.models.user import Role, User
from purrfolio.timeutil import utcnow
from purrfolio.worker.handlers import make_handlers
from purrfolio.worker.nightly import run_nightly
from tests.helpers import (
    add_media,
    make_cat,
    make_thread,
    make_user,
    set_setting,
    write_message,
)


async def _media(db: AsyncSession) -> list[Media]:
    result = await db.execute(select(Media).execution_options(populate_existing=True))
    return list(result.scalars())


async def test_archived_cats_lose_their_videos_after_the_grace_period(
    db: AsyncSession, settings: Settings
) -> None:
    now = utcnow()
    long_ago = await make_cat(db, None, archived_at=now - timedelta(days=31))
    recently = await make_cat(db, None, archived_at=now - timedelta(days=29))
    active = await make_cat(db, None)
    for cat in (long_ago, recently, active):
        await add_media(db, cat, kind=MediaKind.VIDEO, file_key=new_key())
        await add_media(db, cat, kind=MediaKind.PHOTO, file_key=new_key())

    await run_nightly(db, settings=settings, now=now)

    assert {(m.cat_id, m.kind) for m in await _media(db)} == {
        (long_ago.id, MediaKind.PHOTO),  # photos stay forever
        (recently.id, MediaKind.VIDEO),
        (recently.id, MediaKind.PHOTO),
        (active.id, MediaKind.VIDEO),
        (active.id, MediaKind.PHOTO),
    }


async def test_grace_period_is_a_setting(db: AsyncSession, settings: Settings) -> None:
    now = utcnow()
    await set_setting(db, "archive_video_grace_days", 0)
    cat = await make_cat(db, None, archived_at=now - timedelta(hours=1))
    await add_media(db, cat, kind=MediaKind.VIDEO, file_key=new_key())

    await run_nightly(db, settings=settings, now=now)

    assert await _media(db) == []


async def test_abandoned_uploads_are_removed(db: AsyncSession, settings: Settings) -> None:
    now = utcnow()
    cat = await make_cat(db, None)
    await add_media(db, cat, status=MediaStatus.UPLOADING, created_at=now - timedelta(hours=25))
    fresh = await add_media(
        db, cat, status=MediaStatus.UPLOADING, created_at=now - timedelta(hours=1)
    )
    slow = await add_media(
        db, cat, status=MediaStatus.PROCESSING, created_at=now - timedelta(hours=25)
    )

    await run_nightly(db, settings=settings, now=now)

    assert {m.id for m in await _media(db)} == {fresh.id, slow.id}


async def test_expired_logins_and_old_rate_limits_are_removed(
    db: AsyncSession, settings: Settings
) -> None:
    now = utcnow()
    user = await make_user(db, "rescuer@example.com", Role.RESCUER)
    db.add_all(
        [
            AuthSession(
                user_id=user.id, token_hash="a" * 64, expires_at=now - timedelta(minutes=1),
                last_used_at=now - timedelta(days=90),
            ),
            AuthSession(
                user_id=user.id, token_hash="b" * 64, expires_at=now + timedelta(days=1),
                last_used_at=now,
            ),
            LoginCode(email=user.email, code_hash="c" * 64, expires_at=now - timedelta(minutes=1)),
            LoginCode(email=user.email, code_hash="d" * 64, expires_at=now + timedelta(minutes=5)),
            RateLimit(key="code:ip:1.2.3.4", window_start=now - timedelta(days=3), count=1),
            RateLimit(key="code:ip:1.2.3.4", window_start=now - timedelta(hours=1), count=1),
        ]
    )  # fmt: skip
    await db.commit()

    await run_nightly(db, settings=settings, now=now)

    sessions = (await db.execute(select(AuthSession.token_hash))).scalars().all()
    codes = (await db.execute(select(LoginCode.code_hash))).scalars().all()
    windows = (await db.execute(select(RateLimit.window_start))).scalars().all()
    assert sessions == ["b" * 64]
    assert codes == ["d" * 64]
    assert windows == [now - timedelta(hours=1)]


async def test_garbage_collector_removes_old_unreferenced_files(
    db: AsyncSession, settings: Settings
) -> None:
    now = utcnow()
    cat = await make_cat(db, None)
    kept = await add_media(db, cat, file_key=new_key())
    uploading = await add_media(db, cat, status=MediaStatus.UPLOADING, upload_id=new_key())
    assert kept.file_key is not None
    assert uploading.upload_id is not None
    files = {
        "served": settings.media_dir / f"{kept.file_key}-full.webp",
        "orphan": settings.media_dir / f"{new_key()}-thumb.webp",
        "new_orphan": settings.media_dir / f"{new_key()}.mp4",  # may belong to a running job
        "not_ours": settings.media_dir / "README.txt",
        "live_upload": settings.upload_dir / uploading.upload_id,
        "live_upload_info": settings.upload_dir / f"{uploading.upload_id}.info",
        "dead_upload": settings.upload_dir / new_key(),
    }
    two_days_ago = (now - timedelta(days=2)).timestamp()
    for name, path in files.items():
        path.write_bytes(b"x")
        if name != "new_orphan":
            os.utime(path, (two_days_ago, two_days_ago))

    await run_nightly(db, settings=settings, now=now)

    assert {name for name, path in files.items() if path.exists()} == {
        "served",
        "new_orphan",
        "not_ours",
        "live_upload",
        "live_upload_info",
    }


async def test_files_of_deleted_media_are_collected(db: AsyncSession, settings: Settings) -> None:
    now = utcnow()
    cat = await make_cat(db, None)
    media = await add_media(db, cat, file_key=new_key())
    path = settings.media_dir / f"{media.file_key}-full.webp"
    path.write_bytes(b"x")
    two_days_ago = (now - timedelta(days=2)).timestamp()
    os.utime(path, (two_days_ago, two_days_ago))
    await db.delete(cat)  # media rows go with the cat
    await db.commit()

    await run_nightly(db, settings=settings, now=now)

    assert not path.exists()


def test_nightly_job_is_registered(settings: Settings) -> None:
    assert JobType.NIGHTLY.value in make_handlers(settings, MemoryEmailSender())


async def test_people_without_access_are_deleted_after_30_days(
    db: AsyncSession, settings: Settings
) -> None:
    now = utcnow()
    for email, role, days in (
        ("long@example.com", Role.RESCUER, 31),
        ("admin@example.com", Role.ADMIN, 31),
        ("recent@example.com", Role.RESCUER, 29),
        ("adopter@example.com", Role.ADOPTER, 31),
    ):
        user = await make_user(db, email, role, active=False)
        user.deactivated_at = now - timedelta(days=days)
    active = await make_user(db, "active@example.com", Role.RESCUER)
    await db.commit()
    gone = (await db.execute(select(User).where(User.email == "long@example.com"))).scalar_one()
    cat = await make_cat(db, gone, name="Luna")
    photo = await add_media(db, cat, file_key=new_key(), uploaded_by=gone.id)
    adopter = await make_user(db, "kim@example.com", Role.ADOPTER)
    thread = await make_thread(db, cat, adopter)
    answer = await write_message(db, thread, gone, "Yes!")

    await run_nightly(db, settings=settings, now=now)

    left = set((await db.execute(select(User.email))).scalars())
    assert left == {
        "recent@example.com",
        "adopter@example.com",
        active.email,
        "kim@example.com",
    }
    for row in (cat, photo, answer):
        await db.refresh(row)
    assert (cat.name, cat.rescuer_id) == ("Luna", None)
    assert photo.uploaded_by is None
    assert (answer.body, answer.author_id) == ("Yes!", None)
