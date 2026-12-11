from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from purrfolio.config import Settings
from purrfolio.db import make_sessionmaker
from purrfolio.jobs import JobType, enqueue, ensure_hourly, next_hour
from purrfolio.mail.sender import MemoryEmailSender
from purrfolio.models.job import Job
from purrfolio.models.user import NotifyMode, Role, User
from purrfolio.threads.service import add_message
from purrfolio.timeutil import utcnow
from purrfolio.worker.handlers import make_handlers
from purrfolio.worker.hourly import remind_unanswered
from purrfolio.worker.runner import run_once
from tests.helpers import make_public_cat, make_thread, make_user, set_setting

HOUR = timedelta(hours=1)


async def _people(db: AsyncSession) -> tuple[User, User, list[User]]:
    """The rescuer, the adopter, and the admins who want reminders."""
    rescuer = await make_user(db, "maria@example.com", Role.RESCUER)
    adopter = await make_user(db, "anna@example.com", Role.ADOPTER)
    admin = await make_user(db, "admin@example.com", Role.ADMIN)
    quiet = await make_user(db, "quiet@example.com", Role.ADMIN)
    off = await make_user(db, "off@example.com", Role.ADMIN)
    await make_user(db, "former@example.com", Role.ADMIN, active=False)
    quiet.notify_mode = NotifyMode.UNANSWERED
    off.notify_mode = NotifyMode.OFF
    await db.commit()
    return rescuer, adopter, [admin, quiet]


async def _reminders(db: AsyncSession) -> list[dict[str, Any]]:
    jobs = await db.execute(select(Job).where(Job.type == JobType.SEND_EMAIL.value))
    return sorted((j.payload for j in jobs.scalars()), key=lambda p: str(p["user_id"]))


async def test_threads_waiting_too_long_are_reminded_once(db: AsyncSession) -> None:
    rescuer, adopter, wanting = await _people(db)
    now = utcnow()
    late = await make_thread(
        db, await make_public_cat(db, rescuer), adopter, waiting_since=now - 49 * HOUR
    )
    await make_thread(
        db, await make_public_cat(db, rescuer), adopter, waiting_since=now - 47 * HOUR
    )
    await make_thread(db, await make_public_cat(db, rescuer), adopter)  # answered

    assert await remind_unanswered(db, now=now) == 1
    await db.commit()

    reminders = await _reminders(db)
    assert sorted(p["user_id"] for p in reminders) == sorted(str(a.id) for a in wanting)
    assert all(p["template"] == "unanswered" for p in reminders)
    assert all(p["thread_ids"] == [str(late.id)] and p["hours"] == 48 for p in reminders)
    await db.refresh(late)
    assert late.reminded_at == now

    assert await remind_unanswered(db, now=now) == 0  # the same run again: nothing new
    await db.commit()
    assert len(await _reminders(db)) == 2


async def test_the_threshold_is_an_org_setting(db: AsyncSession) -> None:
    rescuer, adopter, _ = await _people(db)
    await set_setting(db, "unanswered_thread_hours", 1)
    now = utcnow()
    await make_thread(db, await make_public_cat(db, rescuer), adopter, waiting_since=now - 2 * HOUR)

    assert await remind_unanswered(db, now=now) == 1
    await db.commit()

    assert {p["hours"] for p in await _reminders(db)} == {1}


async def test_a_new_wait_after_an_answer_is_reminded_again(db: AsyncSession) -> None:
    rescuer, adopter, _ = await _people(db)
    now = utcnow()
    thread = await make_thread(
        db,
        await make_public_cat(db, rescuer),
        adopter,
        waiting_since=now - 100 * HOUR,
        reminded_at=now - 52 * HOUR,
    )

    await add_message(db, thread, rescuer, "Sorry for the wait!", now=now - 51 * HOUR)
    assert thread.waiting_since is None and thread.reminded_at is None
    await add_message(db, thread, adopter, "No problem. Can I visit?", now=now - 50 * HOUR)
    await db.commit()

    assert await remind_unanswered(db, now=now) == 1


async def test_threads_are_marked_even_when_no_admin_wants_reminders(
    db: AsyncSession,
) -> None:
    rescuer = await make_user(db, "maria@example.com", Role.RESCUER)
    adopter = await make_user(db, "anna@example.com", Role.ADOPTER)
    now = utcnow()
    thread = await make_thread(
        db, await make_public_cat(db, rescuer), adopter, waiting_since=now - 49 * HOUR
    )

    assert await remind_unanswered(db, now=now) == 1
    await db.commit()

    assert await _reminders(db) == []
    await db.refresh(thread)
    assert thread.reminded_at == now


def test_next_hour_is_the_next_full_hour() -> None:
    assert next_hour(datetime(2026, 12, 10, 14, 30, tzinfo=UTC)) == datetime(
        2026, 12, 10, 15, 0, tzinfo=UTC
    )
    assert next_hour(datetime(2026, 12, 10, 23, 0, tzinfo=UTC)) == datetime(
        2026, 12, 11, 0, 0, tzinfo=UTC
    )


async def test_the_hourly_job_is_queued_once(db: AsyncSession) -> None:
    now = datetime(2026, 12, 10, 14, 30, tzinfo=UTC)

    await ensure_hourly(db, now=now)
    await ensure_hourly(db, now=now)
    await db.commit()

    jobs = (await db.execute(select(Job).where(Job.type == JobType.HOURLY.value))).scalars().all()
    assert [job.run_at for job in jobs] == [datetime(2026, 12, 10, 15, 0, tzinfo=UTC)]


async def test_the_worker_runs_the_hourly_job_and_sends_the_reminders(
    db: AsyncSession, engine: AsyncEngine, settings: Settings
) -> None:
    rescuer, adopter, _ = await _people(db)
    now = utcnow()
    await make_thread(
        db, await make_public_cat(db, rescuer), adopter, waiting_since=now - 49 * HOUR
    )
    await enqueue(db, JobType.HOURLY)
    await db.commit()
    mailer = MemoryEmailSender()

    while await run_once(make_sessionmaker(engine), make_handlers(settings, mailer)):
        pass

    assert sorted(m.to for m in mailer.outbox) == ["admin@example.com", "quiet@example.com"]
    assert {m.subject for m in mailer.outbox} == {"Unbeantwortete Fragen in Purrfolio"}
