"""The hourly job: remind admins about questions that wait too long for an answer."""

import logging
from datetime import datetime, timedelta

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.jobs import JobType, enqueue
from purrfolio.models.thread import Thread
from purrfolio.models.user import NotifyMode, User
from purrfolio.policy import STAFF
from purrfolio.settings_store import get_value

log = logging.getLogger("purrfolio.worker")


async def remind_unanswered(db: AsyncSession, *, now: datetime) -> int:
    """Mark the threads that have been waiting longer than unanswered_thread_hours and
    were not reminded about in this wait, and queue one summary email per admin who
    wants reminders. Returns the number of threads. The caller commits."""
    hours: int = await get_value(db, "unanswered_thread_hours")
    overdue = (
        (
            await db.execute(
                update(Thread)
                .where(
                    Thread.waiting_since <= now - timedelta(hours=hours),
                    Thread.reminded_at.is_(None),
                )
                .values(reminded_at=now)
                .returning(Thread.id)
                .execution_options(synchronize_session=False)
            )
        )
        .scalars()
        .all()
    )
    if not overdue:
        return 0
    thread_ids = sorted(str(thread_id) for thread_id in overdue)
    admins = await db.execute(
        select(User.id).where(
            User.role.in_(STAFF),
            User.active.is_(True),
            User.notify_mode.in_([NotifyMode.ALL, NotifyMode.UNANSWERED]),
        )
    )
    for admin_id in admins.scalars():
        await enqueue(
            db,
            JobType.SEND_EMAIL,
            {
                "template": "unanswered",
                "user_id": str(admin_id),
                "thread_ids": thread_ids,
                "hours": hours,
            },
            notify=False,  # due now: the runner takes it right after this job
        )
    return len(overdue)


async def run_hourly(db: AsyncSession, *, now: datetime) -> None:
    threads = await remind_unanswered(db, now=now)
    if threads:
        log.info("Hourly: reminded admins about %d unanswered threads", threads)
