import pytest
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.models.cat import Cat
from purrfolio.models.thread import MAX_MESSAGE_LENGTH, Message, Thread
from purrfolio.models.user import NotifyMode, Role
from tests.helpers import make_cat, make_thread, make_user, write_message


async def _count(db: AsyncSession, model: type[Thread] | type[Message]) -> int:
    return len((await db.execute(select(model))).scalars().all())


async def test_new_users_get_all_notifications_and_no_expiry(db: AsyncSession) -> None:
    admin = await make_user(db, "admin@example.com", Role.ADMIN)

    assert admin.notify_mode == NotifyMode.ALL
    assert admin.expiry_pinned_at is None
    assert admin.expiry_reminded_at is None


async def test_new_thread_is_not_waiting(db: AsyncSession) -> None:
    adopter = await make_user(db, "anna@example.com", Role.ADOPTER)
    thread = await make_thread(db, await make_cat(db, None), adopter)

    assert thread.created_at is not None
    assert thread.last_message_at is not None
    assert thread.waiting_since is None
    assert thread.reminded_at is None


async def test_one_thread_per_adopter_and_cat(db: AsyncSession) -> None:
    adopter = await make_user(db, "anna@example.com", Role.ADOPTER)
    cat = await make_cat(db, None)
    await make_thread(db, cat, adopter)

    db.add(Thread(cat_id=cat.id, adopter_id=adopter.id))
    with pytest.raises(IntegrityError):
        await db.commit()


async def test_deleting_a_cat_deletes_its_threads_and_messages(db: AsyncSession) -> None:
    adopter = await make_user(db, "anna@example.com", Role.ADOPTER)
    cat = await make_cat(db, None)
    thread = await make_thread(db, cat, adopter)
    await write_message(db, thread, adopter)

    await db.execute(delete(Cat).where(Cat.id == cat.id))
    await db.commit()

    assert await _count(db, Thread) == 0
    assert await _count(db, Message) == 0


async def test_deleting_an_adopter_deletes_their_threads(db: AsyncSession) -> None:
    adopter = await make_user(db, "anna@example.com", Role.ADOPTER)
    rescuer = await make_user(db, "rescuer@example.com", Role.RESCUER)
    thread = await make_thread(db, await make_cat(db, rescuer), adopter)
    await write_message(db, thread, adopter)
    await write_message(db, thread, rescuer, "Yes, she loves dogs.")

    await db.delete(adopter)
    await db.commit()

    assert await _count(db, Thread) == 0
    assert await _count(db, Message) == 0


async def test_deleting_an_author_keeps_their_messages(db: AsyncSession) -> None:
    adopter = await make_user(db, "anna@example.com", Role.ADOPTER)
    rescuer = await make_user(db, "rescuer@example.com", Role.RESCUER)
    thread = await make_thread(db, await make_cat(db, rescuer), adopter)
    message = await write_message(db, thread, rescuer, "Yes, she loves dogs.")

    await db.delete(rescuer)
    await db.commit()
    await db.refresh(message)

    assert message.author_id is None
    assert message.body == "Yes, she loves dogs."


@pytest.mark.parametrize("body", ["", "x" * (MAX_MESSAGE_LENGTH + 1)])
async def test_the_database_checks_the_message_length(db: AsyncSession, body: str) -> None:
    adopter = await make_user(db, "anna@example.com", Role.ADOPTER)
    thread = await make_thread(db, await make_cat(db, None), adopter)

    db.add(Message(thread_id=thread.id, author_id=adopter.id, body=body))
    with pytest.raises(IntegrityError):
        await db.commit()
