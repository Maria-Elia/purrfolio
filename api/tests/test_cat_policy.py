import uuid
from datetime import UTC, datetime

import pytest

from purrfolio.models.cat import Cat
from purrfolio.models.user import Role, User
from purrfolio.policy import Action, CatDeletion, can

OP, ADMIN, RESCUER, ADOPTER = Role.OPERATOR, Role.ADMIN, Role.RESCUER, Role.ADOPTER
ROLES = [OP, ADMIN, RESCUER, ADOPTER]


def user(role: Role, *, active: bool = True) -> User:
    return User(id=uuid.uuid4(), email=f"{uuid.uuid4()}@example.com", role=role, active=active)


def cat(owner: User | None = None, *, archived: bool = False) -> Cat:
    return Cat(
        id=uuid.uuid4(),
        rescuer_id=owner.id if owner else None,
        archived_at=datetime(2026, 12, 1, tzinfo=UTC) if archived else None,
    )


GLOBAL_RULES: dict[Action, set[Role]] = {
    Action.CREATE_CAT: {OP, ADMIN, RESCUER},
    Action.VIEW_CATS_INTERNAL: {OP, ADMIN, RESCUER},
    Action.PUBLISH_CAT: {OP, ADMIN},
    Action.REASSIGN_CAT: {OP, ADMIN},
    Action.EXPORT_CATS: {OP, ADMIN},
}


@pytest.mark.parametrize("action", list(GLOBAL_RULES))
@pytest.mark.parametrize("role", ROLES)
def test_global_cat_actions(role: Role, action: Action) -> None:
    assert can(user(role), action) is (role in GLOBAL_RULES[action])


# (role, owns the cat, cat archived) -> allowed
EDIT_RULES = {
    (OP, False, False): True,
    (OP, False, True): False,
    (ADMIN, False, False): True,
    (ADMIN, False, True): False,
    (RESCUER, True, False): True,
    (RESCUER, True, True): False,
    (RESCUER, False, False): False,
    (ADOPTER, False, False): False,
}


@pytest.mark.parametrize("action", [Action.EDIT_CAT, Action.ARCHIVE_CAT])
@pytest.mark.parametrize(("role", "owns", "archived"), list(EDIT_RULES))
def test_edit_and_archive_matrix(role: Role, owns: bool, archived: bool, action: Action) -> None:
    actor = user(role)
    target = cat(actor if owns else user(RESCUER), archived=archived)
    assert can(actor, action, target) is EDIT_RULES[(role, owns, archived)]


# (role, cat archived) -> allowed; the actor always owns the cat here
RESTORE_RULES = {
    (OP, True): True,
    (OP, False): False,
    (ADMIN, True): True,
    (ADMIN, False): False,
    (RESCUER, True): False,
    (ADOPTER, True): False,
}


@pytest.mark.parametrize(("role", "archived"), list(RESTORE_RULES))
def test_restore_matrix(role: Role, archived: bool) -> None:
    actor = user(role)
    assert (
        can(actor, Action.RESTORE_CAT, cat(actor, archived=archived))
        is RESTORE_RULES[(role, archived)]
    )


# (role, owns the cat) -> allowed
ADOPTION_DETAIL_RULES = {
    (OP, False): True,
    (ADMIN, False): True,
    (RESCUER, True): True,
    (RESCUER, False): False,
    (ADOPTER, False): False,
}


@pytest.mark.parametrize(("role", "owns"), list(ADOPTION_DETAIL_RULES))
def test_adoption_details_matrix(role: Role, owns: bool) -> None:
    actor = user(role)
    target = cat(actor if owns else user(RESCUER), archived=True)
    assert can(actor, Action.VIEW_ADOPTION_DETAILS, target) is ADOPTION_DETAIL_RULES[(role, owns)]


# (role, owns the cat, cat archived, cat public) -> allowed
DELETE_RULES = {
    (OP, False, False, True): True,
    (OP, False, True, False): False,
    (ADMIN, False, False, True): True,
    (ADMIN, False, True, False): False,
    (RESCUER, True, False, False): True,
    (RESCUER, True, False, True): False,
    (RESCUER, True, True, False): False,
    (RESCUER, False, False, False): False,
    (ADOPTER, False, False, False): False,
}


@pytest.mark.parametrize(("role", "owns", "archived", "public"), list(DELETE_RULES))
def test_delete_matrix(role: Role, owns: bool, archived: bool, public: bool) -> None:
    actor = user(role)
    target = cat(actor if owns else user(RESCUER), archived=archived)
    allowed = can(actor, Action.DELETE_CAT, CatDeletion(cat=target, is_public=public))
    assert allowed is DELETE_RULES[(role, owns, archived, public)]


def test_delete_needs_the_public_state() -> None:
    # A bare Cat isn't enough: without knowing if it's public, deny.
    assert can(user(OP), Action.DELETE_CAT, cat()) is False


@pytest.mark.parametrize(
    "action",
    [
        Action.EDIT_CAT,
        Action.ARCHIVE_CAT,
        Action.RESTORE_CAT,
        Action.VIEW_ADOPTION_DETAILS,
        Action.DELETE_CAT,
    ],
)
def test_cat_actions_need_a_cat_resource(action: Action) -> None:
    assert can(user(OP), action, None) is False
    assert can(user(OP), action, user(RESCUER)) is False


def test_inactive_users_can_do_nothing_with_cats() -> None:
    admin = user(ADMIN, active=False)
    assert can(admin, Action.CREATE_CAT) is False
    assert can(admin, Action.EDIT_CAT, cat()) is False
