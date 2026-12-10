"""Which threads a user may see, as SQL: the twin of can(user, VIEW_THREAD, ...).
tests/test_thread_policy.py checks that both always agree."""

from sqlalchemy import ColumnElement, false, select, true
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.models.cat import Cat
from purrfolio.models.thread import Thread
from purrfolio.models.user import Role, User
from purrfolio.policy import STAFF, ThreadParticipants


def visible_threads(user: User) -> ColumnElement[bool]:
    """Filter for a query over Thread joined with Cat on Thread.cat_id."""
    if not user.active:
        return false()
    if user.role in STAFF:
        return true()
    if user.role == Role.RESCUER:
        return Cat.rescuer_id == user.id
    if user.role == Role.ADOPTER:
        return Thread.adopter_id == user.id
    return false()


async def participants(db: AsyncSession, thread: Thread) -> ThreadParticipants:
    rescuer_id = (
        await db.execute(select(Cat.rescuer_id).where(Cat.id == thread.cat_id))
    ).scalar_one()
    return ThreadParticipants(adopter_id=thread.adopter_id, rescuer_id=rescuer_id)
