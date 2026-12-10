"""Writing to threads and reading them for a viewer."""

import uuid
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.models.cat import Cat
from purrfolio.models.thread import Message, Thread
from purrfolio.models.user import Role, User
from purrfolio.policy import STAFF
from purrfolio.threads.access import visible_threads
from purrfolio.threads.schemas import (
    AdopterOut,
    AuthorOut,
    AuthorRole,
    MessageOut,
    ThreadDetailOut,
    ThreadOut,
)

MAX_THREADS = 200


async def own_thread(db: AsyncSession, cat_id: uuid.UUID, adopter_id: uuid.UUID) -> Thread | None:
    """The adopter's thread about the cat, locked until commit."""
    result = await db.execute(
        select(Thread)
        .where(Thread.cat_id == cat_id, Thread.adopter_id == adopter_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


async def open_thread(
    db: AsyncSession, cat_id: uuid.UUID, adopter_id: uuid.UUID, *, now: datetime
) -> tuple[Thread, bool]:
    """The adopter's thread about the cat, created if missing, locked until commit.
    Returns (thread, created). Two first questions at once can't create two threads:
    the unique constraint lets one insert win, and both continue with that thread."""
    inserted = await db.execute(
        insert(Thread)
        .values(
            id=uuid.uuid4(),
            cat_id=cat_id,
            adopter_id=adopter_id,
            created_at=now,
            last_message_at=now,
        )
        .on_conflict_do_nothing(constraint="threads_cat_id_adopter_id_key")
        .returning(Thread.id)
    )
    created = inserted.scalar_one_or_none() is not None
    thread = (
        await db.execute(
            select(Thread)
            .where(Thread.cat_id == cat_id, Thread.adopter_id == adopter_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    ).scalar_one()
    return thread, created


async def lock_thread(db: AsyncSession, thread_id: uuid.UUID) -> Thread | None:
    """Load a thread locked until commit, so concurrent messages update its waiting
    state one after another."""
    result = await db.execute(
        select(Thread)
        .where(Thread.id == thread_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


async def add_message(
    db: AsyncSession, thread: Thread, author: User, body: str, *, now: datetime
) -> Message:
    """Add a message and update the thread's waiting state. The thread must be locked
    (own_thread, open_thread, lock_thread). The caller commits."""
    message = Message(thread_id=thread.id, author_id=author.id, body=body, created_at=now)
    db.add(message)
    thread.last_message_at = now
    if author.id == thread.adopter_id:
        thread.waiting_since = thread.waiting_since or now
    else:
        thread.waiting_since = None
        thread.reminded_at = None
    await db.flush()
    return message


def _author_role(role: Role) -> AuthorRole:
    if role in STAFF:
        return "team"
    return "rescuer" if role == Role.RESCUER else "adopter"


def _thread_out(thread: Thread, cat_name: str | None, adopter: User, viewer: User) -> ThreadOut:
    return ThreadOut(
        id=thread.id,
        cat_id=thread.cat_id,
        cat_name=cat_name,
        adopter=None
        if viewer.id == thread.adopter_id
        else AdopterOut(id=adopter.id, name=adopter.name, email=adopter.email),
        created_at=thread.created_at,
        last_message_at=thread.last_message_at,
        waiting_since=thread.waiting_since,
    )


async def thread_detail(db: AsyncSession, thread: Thread, viewer: User) -> ThreadDetailOut:
    """The thread with all messages, as `viewer` may see it. Access was checked."""
    cat_name = (await db.execute(select(Cat.name).where(Cat.id == thread.cat_id))).scalar_one()
    # Always there: the foreign key deletes threads with their adopter.
    adopter = (await db.execute(select(User).where(User.id == thread.adopter_id))).scalar_one()
    rows = await db.execute(
        select(Message, User)
        .outerjoin(User, User.id == Message.author_id)
        .where(Message.thread_id == thread.id)
        .order_by(Message.created_at, Message.id)
    )
    messages = [
        MessageOut(
            id=message.id,
            author=AuthorOut(
                name=author.name if author else None,
                role=_author_role(author.role) if author else None,
            ),
            mine=author is not None and author.id == viewer.id,
            body=message.body,
            created_at=message.created_at,
        )
        for message, author in rows
    ]
    summary = _thread_out(thread, cat_name, adopter, viewer)
    return ThreadDetailOut(**summary.model_dump(), messages=messages)


async def thread_list(
    db: AsyncSession,
    viewer: User,
    *,
    cat_id: uuid.UUID | None = None,
    waiting: bool | None = None,
) -> list[ThreadOut]:
    """Threads `viewer` may see, most recent first."""
    query = (
        select(Thread, Cat.name, User)
        .join(Cat, Cat.id == Thread.cat_id)
        .join(User, User.id == Thread.adopter_id)
        .where(visible_threads(viewer))
        .order_by(Thread.last_message_at.desc())
        .limit(MAX_THREADS)
    )
    if cat_id is not None:
        query = query.where(Thread.cat_id == cat_id)
    if waiting is not None:
        query = query.where(
            Thread.waiting_since.is_not(None) if waiting else Thread.waiting_since.is_(None)
        )
    rows = await db.execute(query)
    return [_thread_out(thread, cat_name, adopter, viewer) for thread, cat_name, adopter in rows]
