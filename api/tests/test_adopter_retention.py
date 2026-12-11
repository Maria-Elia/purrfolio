from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.config import Settings
from purrfolio.jobs import JobType
from purrfolio.models.job import Job, JobStatus
from purrfolio.models.thread import Message, Thread
from purrfolio.models.user import Role, User
from purrfolio.timeutil import utcnow
from purrfolio.worker.nightly import run_nightly
from tests.helpers import make_cat, make_thread, make_user, set_setting, write_message

DAY = timedelta(days=1)


async def _user(db: AsyncSession, email: str, role: Role = Role.ADOPTER, **fields: Any) -> User:
    user = await make_user(db, email, role)
    for key, value in fields.items():
        setattr(user, key, value)
    await db.commit()
    return user


async def _emails(db: AsyncSession) -> set[str]:
    return set((await db.execute(select(User.email))).scalars())


async def _reminders(db: AsyncSession) -> list[dict[str, Any]]:
    jobs = await db.execute(select(Job).where(Job.type == JobType.SEND_EMAIL.value))
    return [job.payload for job in jobs.scalars()]


async def _count(db: AsyncSession, model: type[Thread] | type[Message]) -> int:
    return (await db.execute(select(func.count()).select_from(model))).scalar_one()


async def test_inactive_adopters_are_deleted_with_their_threads(
    db: AsyncSession, settings: Settings
) -> None:
    now = utcnow()
    gone = await _user(db, "gone@example.com", last_active_at=now - 91 * DAY)
    await _user(db, "recent@example.com", last_active_at=now - 89 * DAY)
    await _user(db, "maria@example.com", Role.RESCUER, last_active_at=now - 400 * DAY)
    thread = await make_thread(db, await make_cat(db, None), gone)
    await write_message(db, thread, gone)

    await run_nightly(db, settings=settings, now=now)

    assert await _emails(db) == {"recent@example.com", "maria@example.com"}
    assert await _count(db, Thread) == 0
    assert await _count(db, Message) == 0


async def test_without_activity_the_signup_counts(db: AsyncSession, settings: Settings) -> None:
    now = utcnow()
    await _user(db, "silent@example.com", created_at=now - 91 * DAY, last_active_at=None)

    await run_nightly(db, settings=settings, now=now)

    assert await _emails(db) == set()


async def test_the_retention_period_is_a_setting(db: AsyncSession, settings: Settings) -> None:
    now = utcnow()
    await set_setting(db, "adopter_retention_days", 30)
    await _user(db, "anna@example.com", last_active_at=now - 31 * DAY)

    await run_nightly(db, settings=settings, now=now)

    assert await _emails(db) == set()


async def test_a_pinned_expiry_wins_over_activity(db: AsyncSession, settings: Settings) -> None:
    now = utcnow()
    await _user(db, "spam@example.com", last_active_at=now, expiry_pinned_at=now - DAY)
    await _user(
        db, "serious@example.com", last_active_at=now - 200 * DAY, expiry_pinned_at=now + DAY
    )

    await run_nightly(db, settings=settings, now=now)

    assert await _emails(db) == {"serious@example.com"}


async def test_adopters_are_reminded_seven_days_before_once(
    db: AsyncSession, settings: Settings
) -> None:
    now = utcnow()
    soon = await _user(db, "soon@example.com", last_active_at=now - 84 * DAY)
    await _user(db, "later@example.com", last_active_at=now - 82 * DAY)

    await run_nightly(db, settings=settings, now=now)

    expected_day = (now - 84 * DAY + 90 * DAY).date().isoformat()
    assert await _reminders(db) == [
        {"template": "deletion_reminder", "user_id": str(soon.id), "deletes_on": expected_day}
    ]
    await db.refresh(soon)
    assert soon.expiry_reminded_at == now

    await run_nightly(db, settings=settings, now=now + DAY)
    to_soon = [p for p in await _reminders(db) if p["user_id"] == str(soon.id)]
    assert len(to_soon) == 1  # "later" is due now, "soon" is not reminded twice


async def test_a_later_expiry_gets_its_own_reminder(db: AsyncSession, settings: Settings) -> None:
    now = utcnow()
    # Reminded 20 days ago about an earlier expiry; came back since, and now the new
    # expiry is 6 days away.
    await _user(
        db,
        "returned@example.com",
        last_active_at=now - 84 * DAY,
        expiry_reminded_at=now - 20 * DAY,
    )
    # Already reminded about this expiry, two hours ago.
    await _user(
        db,
        "reminded@example.com",
        last_active_at=now - 84 * DAY,
        expiry_reminded_at=now - timedelta(hours=2),
    )

    await run_nightly(db, settings=settings, now=now)

    reminded = {p["user_id"] for p in await _reminders(db)}
    returned = (
        await db.execute(select(User.id).where(User.email == "returned@example.com"))
    ).scalar_one()
    assert reminded == {str(returned)}


async def test_deactivated_adopters_get_no_reminder_but_are_deleted(
    db: AsyncSession, settings: Settings
) -> None:
    now = utcnow()
    await _user(db, "blocked@example.com", active=False, last_active_at=now - 84 * DAY)
    await _user(db, "blocked-old@example.com", active=False, last_active_at=now - 91 * DAY)

    await run_nightly(db, settings=settings, now=now)

    assert await _reminders(db) == []
    assert await _emails(db) == {"blocked@example.com"}


async def test_failed_jobs_are_kept_for_30_days(db: AsyncSession, settings: Settings) -> None:
    now = utcnow()
    old: datetime = now - 31 * DAY
    db.add_all(
        [
            Job(type="send_email", status=JobStatus.FAILED, created_at=old, last_error="old"),
            Job(
                type="send_email",
                status=JobStatus.FAILED,
                created_at=now - 29 * DAY,
                last_error="recent",
            ),
            Job(type="send_email", created_at=old, run_at=now + 365 * DAY, last_error="queued"),
        ]
    )
    await db.commit()

    await run_nightly(db, settings=settings, now=now)

    left = (await db.execute(select(Job.last_error).where(Job.last_error.is_not(None)))).scalars()
    assert set(left) == {"recent", "queued"}
