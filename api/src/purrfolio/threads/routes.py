"""Question threads: adopters ask, the cat's rescuer and the admins answer."""

import uuid
from datetime import datetime, timedelta

from fastapi import APIRouter, HTTPException

from purrfolio.cats.visibility import is_public
from purrfolio.deps import CurrentUser, Db
from purrfolio.errors import InvalidInput, not_found
from purrfolio.models.cat import Cat
from purrfolio.models.thread import Thread
from purrfolio.models.user import User
from purrfolio.policy import Action, can
from purrfolio.ratelimit import hit
from purrfolio.threads.access import participants
from purrfolio.threads.notify import notify_new_message
from purrfolio.threads.schemas import MessageIn, ThreadDetailOut, ThreadOut
from purrfolio.threads.service import (
    add_message,
    lock_thread,
    mark_read,
    open_thread,
    own_thread,
    thread_detail,
    thread_list,
)
from purrfolio.timeutil import utcnow

router = APIRouter(prefix="/api", tags=["threads"])

MESSAGES_PER_HOUR = 30
RATE_WINDOW = timedelta(hours=1)
TOO_MANY = "Too many messages. Please try again later."


async def _count_message(db: Db, actor: User, now: datetime) -> None:
    """Spam protection. Runs before anything is written, because a refusal commits."""
    ok = await hit(
        db, f"message:user:{actor.id}", limit=MESSAGES_PER_HOUR, window=RATE_WINDOW, now=now
    )
    if not ok:
        await db.commit()
        raise HTTPException(status_code=429, detail=TOO_MANY)


@router.post("/cats/{cat_id}/questions", status_code=201)
async def ask_question(
    cat_id: uuid.UUID, body: MessageIn, db: Db, actor: CurrentUser
) -> ThreadDetailOut:
    """Ask about a cat: opens the adopter's thread about it, or continues it.
    A new thread needs a public cat; an existing one continues regardless."""
    if not can(actor, Action.ASK_QUESTION) or await db.get(Cat, cat_id) is None:
        raise not_found()
    if not actor.name:
        raise InvalidInput("Please add your name before asking a question")
    now = utcnow()
    thread = await own_thread(db, cat_id, actor.id)
    if thread is None and not await is_public(db, cat_id):
        raise not_found()
    await _count_message(db, actor, now)
    new_thread = False
    if thread is None:
        thread, new_thread = await open_thread(db, cat_id, actor.id, now=now)
    await add_message(db, thread, actor, body.body, now=now)
    await mark_read(db, thread, actor, now=now)
    await notify_new_message(db, thread, actor, new_thread=new_thread, now=now)
    await db.commit()
    return await thread_detail(db, thread, actor)


@router.get("/threads")
async def list_threads(
    db: Db,
    actor: CurrentUser,
    cat_id: uuid.UUID | None = None,
    waiting: bool | None = None,
) -> list[ThreadOut]:
    return await thread_list(db, actor, cat_id=cat_id, waiting=waiting)


async def _thread_for(
    db: Db, thread_id: uuid.UUID, actor: User, action: Action, *, lock: bool = False
) -> Thread:
    thread = await lock_thread(db, thread_id) if lock else await db.get(Thread, thread_id)
    if thread is None or not can(actor, action, await participants(db, thread)):
        raise not_found()
    return thread


@router.get("/threads/{thread_id}")
async def read_thread(thread_id: uuid.UUID, db: Db, actor: CurrentUser) -> ThreadDetailOut:
    thread = await _thread_for(db, thread_id, actor, Action.VIEW_THREAD)
    await mark_read(db, thread, actor, now=utcnow())
    await db.commit()
    return await thread_detail(db, thread, actor)


@router.post("/threads/{thread_id}/messages", status_code=201)
async def post_message(
    thread_id: uuid.UUID, body: MessageIn, db: Db, actor: CurrentUser
) -> ThreadDetailOut:
    thread = await _thread_for(db, thread_id, actor, Action.REPLY_THREAD, lock=True)
    now = utcnow()
    await _count_message(db, actor, now)
    await add_message(db, thread, actor, body.body, now=now)
    await mark_read(db, thread, actor, now=now)
    await notify_new_message(db, thread, actor, new_thread=False, now=now)
    await db.commit()
    return await thread_detail(db, thread, actor)
