"""The emails a new message causes, queued in the message's own transaction.

A recipient has at most one waiting email job per thread (dedupe key), and the job
waits NOTIFY_DELAY before it runs. So a burst of messages sends one email, which
links to the thread instead of quoting it."""

import uuid
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.jobs import JobType, enqueue
from purrfolio.models.cat import Cat
from purrfolio.models.thread import Thread
from purrfolio.models.user import NotifyMode, User
from purrfolio.policy import STAFF

NOTIFY_DELAY = timedelta(minutes=2)


async def _queue(
    db: AsyncSession,
    template: str,
    recipient_id: uuid.UUID,
    thread_id: uuid.UUID,
    now: datetime,
) -> None:
    await enqueue(
        db,
        JobType.SEND_EMAIL,
        {"template": template, "user_id": str(recipient_id), "thread_id": str(thread_id)},
        run_at=now + NOTIFY_DELAY,
        dedupe_key=f"email:{recipient_id}:{thread_id}",
        notify=False,  # not due yet: the worker's regular poll picks it up
    )


async def notify_new_message(
    db: AsyncSession, thread: Thread, author: User, *, new_thread: bool, now: datetime
) -> None:
    """Spec: the adopter's messages go to the cat's rescuer, everyone else's go to the
    adopter. A new thread also goes to every admin who wants all thread emails.
    The caller commits."""
    if author.id != thread.adopter_id:
        await _queue(db, "new_message", thread.adopter_id, thread.id, now)
        return
    rescuer_id = (
        await db.execute(select(Cat.rescuer_id).where(Cat.id == thread.cat_id))
    ).scalar_one()
    if rescuer_id is not None:
        await _queue(db, "new_message", rescuer_id, thread.id, now)
    if new_thread:
        admins = await db.execute(
            select(User.id).where(
                User.role.in_(STAFF),
                User.active.is_(True),
                User.notify_mode == NotifyMode.ALL,
            )
        )
        for admin_id in admins.scalars():
            # An admin who is also the cat's rescuer already has a job: the dedupe
            # key (same recipient, same thread) keeps it at one email.
            await _queue(db, "new_thread", admin_id, thread.id, now)
