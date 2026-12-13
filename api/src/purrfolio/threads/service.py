"""Writing to threads and reading them for a viewer."""

import uuid
from datetime import datetime

from sqlalchemy import ScalarSelect, and_, exists, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from purrfolio.media.files import media_url
from purrfolio.models.cat import Cat, Drawing
from purrfolio.models.media import Media, MediaKind, MediaStatus
from purrfolio.models.thread import Message, Thread, ThreadRead
from purrfolio.models.user import Role, User
from purrfolio.policy import STAFF
from purrfolio.threads.access import visible_threads
from purrfolio.threads.schemas import (
    AdopterOut,
    AuthorOut,
    AuthorRole,
    LastMessageOut,
    MessageOut,
    ThreadDetailOut,
    ThreadOut,
)

MAX_THREADS = 200
# How much of the newest message the list shows.
PREVIEW_LENGTH = 160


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


def _preview(body: str) -> str:
    text = " ".join(body.split())
    if len(text) <= PREVIEW_LENGTH:
        return text
    return text[: PREVIEW_LENGTH - 1].rstrip() + "\u2026"


def _author_out(author: User | None) -> AuthorOut:
    return AuthorOut(
        name=author.name if author else None,
        role=_author_role(author.role) if author else None,
    )


def _first_photo_key(cat_id: object) -> ScalarSelect[str | None]:
    """The file key of the cat's first ready photo, as a correlated subquery."""
    return (
        select(Media.file_key)
        .where(
            Media.cat_id == cat_id,
            Media.kind == MediaKind.PHOTO,
            Media.status == MediaStatus.READY,
            Media.file_key.is_not(None),
        )
        .order_by(Media.position, Media.created_at)
        .limit(1)
        .scalar_subquery()
    )


def _thread_out(
    thread: Thread,
    *,
    cat_name: str | None,
    photo_key: str | None,
    drawing: Drawing | None,
    adopter: User,
    last: Message | None,
    last_author: User | None,
    unread: bool,
    viewer: User,
) -> ThreadOut:
    return ThreadOut(
        id=thread.id,
        cat_id=thread.cat_id,
        cat_name=cat_name,
        cat_thumb_url=media_url(f"{photo_key}-thumb.webp") if photo_key else None,
        cat_drawing=None if photo_key else drawing,
        adopter=None
        if viewer.id == thread.adopter_id
        else AdopterOut(id=adopter.id, name=adopter.name, email=adopter.email),
        created_at=thread.created_at,
        last_message_at=thread.last_message_at,
        waiting_since=thread.waiting_since,
        last_message=LastMessageOut(
            author=_author_out(last_author),
            mine=last_author is not None and last_author.id == viewer.id,
            body=_preview(last.body),
        )
        if last
        else None,
        unread=unread,
    )


async def mark_read(db: AsyncSession, thread: Thread, reader: User, *, now: datetime) -> None:
    """Everything in the thread up to `now` is read by `reader`. The caller commits."""
    stmt = insert(ThreadRead).values(thread_id=thread.id, user_id=reader.id, read_at=now)
    await db.execute(
        stmt.on_conflict_do_update(
            index_elements=[ThreadRead.thread_id, ThreadRead.user_id],
            set_={"read_at": func.greatest(ThreadRead.read_at, stmt.excluded.read_at)},
        )
    )


async def thread_detail(db: AsyncSession, thread: Thread, viewer: User) -> ThreadDetailOut:
    """The thread with all messages, as `viewer` may see it. Access was checked."""
    cat_name, drawing, photo_key = (
        await db.execute(
            select(Cat.name, Cat.drawing, _first_photo_key(Cat.id)).where(Cat.id == thread.cat_id)
        )
    ).one()
    # Always there: the foreign key deletes threads with their adopter.
    adopter = (await db.execute(select(User).where(User.id == thread.adopter_id))).scalar_one()
    rows = await db.execute(
        select(Message, User)
        .outerjoin(User, User.id == Message.author_id)
        .where(Message.thread_id == thread.id)
        .order_by(Message.created_at, Message.id)
    )
    pairs = [(message, author) for message, author in rows]
    messages = [
        MessageOut(
            id=message.id,
            author=_author_out(author),
            mine=author is not None and author.id == viewer.id,
            body=message.body,
            created_at=message.created_at,
        )
        for message, author in pairs
    ]
    last, last_author = pairs[-1] if pairs else (None, None)
    # The viewer has the whole thread in front of them (the routes mark it read).
    summary = _thread_out(
        thread,
        cat_name=cat_name,
        photo_key=photo_key,
        drawing=drawing,
        adopter=adopter,
        last=last,
        last_author=last_author,
        unread=False,
        viewer=viewer,
    )
    return ThreadDetailOut(**summary.model_dump(), messages=messages)


async def thread_list(
    db: AsyncSession,
    viewer: User,
    *,
    cat_id: uuid.UUID | None = None,
    waiting: bool | None = None,
) -> list[ThreadOut]:
    """Threads `viewer` may see, most recent first, each with its newest message."""
    last = aliased(Message)
    last_author = aliased(User)
    read = aliased(ThreadRead)
    newest_id = (
        select(Message.id)
        .where(Message.thread_id == Thread.id)
        .order_by(Message.created_at.desc(), Message.id.desc())
        .limit(1)
        .scalar_subquery()
    )
    unread = exists().where(
        Message.thread_id == Thread.id,
        Message.author_id.is_distinct_from(viewer.id),
        or_(read.read_at.is_(None), Message.created_at > read.read_at),
    )
    query = (
        select(
            Thread,
            Cat.name,
            Cat.drawing,
            _first_photo_key(Cat.id),
            User,
            last,
            last_author,
            unread,
        )
        .join(Cat, Cat.id == Thread.cat_id)
        .join(User, User.id == Thread.adopter_id)
        .outerjoin(last, last.id == newest_id)
        .outerjoin(last_author, last_author.id == last.author_id)
        .outerjoin(read, and_(read.thread_id == Thread.id, read.user_id == viewer.id))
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
    return [
        _thread_out(
            thread,
            cat_name=cat_name,
            photo_key=photo_key,
            drawing=drawing,
            adopter=adopter,
            last=message,
            last_author=author,
            unread=is_unread,
            viewer=viewer,
        )
        for thread, cat_name, drawing, photo_key, adopter, message, author, is_unread in rows
    ]
