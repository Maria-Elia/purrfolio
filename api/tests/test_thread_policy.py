import uuid

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.models.cat import Cat
from purrfolio.models.thread import Thread
from purrfolio.models.user import Role, User
from purrfolio.policy import Action, ThreadParticipants, can
from purrfolio.threads.access import participants, visible_threads
from tests.helpers import make_cat, make_thread, make_user

OP, ADMIN, RESCUER, ADOPTER = Role.OPERATOR, Role.ADMIN, Role.RESCUER, Role.ADOPTER
ROLES = [OP, ADMIN, RESCUER, ADOPTER]
THREAD_ACTIONS = [Action.VIEW_THREAD, Action.REPLY_THREAD]


def user(role: Role, *, active: bool = True) -> User:
    return User(id=uuid.uuid4(), email=f"{uuid.uuid4()}@example.com", role=role, active=active)


def thread_of(*, adopter: User | None = None, rescuer: User | None = None) -> ThreadParticipants:
    return ThreadParticipants(
        adopter_id=adopter.id if adopter else uuid.uuid4(),
        rescuer_id=rescuer.id if rescuer else uuid.uuid4(),
    )


GLOBAL_RULES: dict[Action, set[Role]] = {
    Action.ASK_QUESTION: {ADOPTER},
    Action.LIST_USERS: {OP, ADMIN},
    Action.DELETE_OWN_ACCOUNT: {RESCUER, ADOPTER},
}


@pytest.mark.parametrize("action", list(GLOBAL_RULES))
@pytest.mark.parametrize("role", ROLES)
def test_global_thread_and_account_actions(role: Role, action: Action) -> None:
    assert can(user(role), action) is (role in GLOBAL_RULES[action])


@pytest.mark.parametrize("action", THREAD_ACTIONS)
@pytest.mark.parametrize("role", [OP, ADMIN])
def test_staff_take_part_in_every_thread(role: Role, action: Action) -> None:
    assert can(user(role), action, thread_of())


@pytest.mark.parametrize("action", THREAD_ACTIONS)
def test_rescuer_takes_part_only_in_threads_about_own_cats(action: Action) -> None:
    rescuer = user(RESCUER)

    assert can(rescuer, action, thread_of(rescuer=rescuer))
    assert not can(rescuer, action, thread_of())
    assert not can(rescuer, action, ThreadParticipants(adopter_id=uuid.uuid4(), rescuer_id=None))


@pytest.mark.parametrize("action", THREAD_ACTIONS)
def test_adopter_takes_part_only_in_own_threads(action: Action) -> None:
    adopter = user(ADOPTER)

    assert can(adopter, action, thread_of(adopter=adopter))
    assert not can(adopter, action, thread_of())


@pytest.mark.parametrize("action", THREAD_ACTIONS)
def test_thread_actions_need_an_active_user_and_a_thread(action: Action) -> None:
    adopter = user(ADOPTER, active=False)

    assert not can(adopter, action, thread_of(adopter=adopter))
    assert not can(user(ADMIN), action, None)
    assert not can(user(ADMIN), action, "not a thread")
    assert not can(None, action, thread_of())


@pytest.mark.parametrize("role", ROLES)
def test_staff_pin_the_expiry_of_adopters_only(role: Role) -> None:
    for actor_role in ROLES:
        allowed = actor_role in {OP, ADMIN} and role == ADOPTER
        assert can(user(actor_role), Action.PIN_ADOPTER_EXPIRY, user(role)) is allowed
    assert not can(user(ADMIN), Action.PIN_ADOPTER_EXPIRY, None)


async def test_visible_threads_agrees_with_the_policy(db: AsyncSession) -> None:
    viewers = [
        await make_user(db, f"{role}{n}@example.com", role) for role in ROLES for n in (1, 2)
    ]
    viewers.append(await make_user(db, "former@example.com", ADMIN, active=False))
    rescuers = [v for v in viewers if v.role == RESCUER]
    adopters = [v for v in viewers if v.role == ADOPTER]
    threads: list[Thread] = []
    for rescuer in [*rescuers, None]:
        cat = await make_cat(db, rescuer)
        for adopter in adopters:
            threads.append(await make_thread(db, cat, adopter))

    for viewer in viewers:
        rows = await db.execute(
            select(Thread.id).join(Cat, Cat.id == Thread.cat_id).where(visible_threads(viewer))
        )
        expected = {
            t.id for t in threads if can(viewer, Action.VIEW_THREAD, await participants(db, t))
        }
        assert set(rows.scalars()) == expected, viewer.email
        assert bool(expected) is viewer.active, viewer.email
