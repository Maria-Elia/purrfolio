import uuid

import pytest

from purrfolio.models.user import Role, User
from purrfolio.policy import Action, can


def u(role: Role, *, active: bool = True) -> User:
    return User(id=uuid.uuid4(), email=f"{uuid.uuid4()}@example.com", role=role, active=active)


ROLES = [Role.OPERATOR, Role.ADMIN, Role.RESCUER, Role.ADOPTER]

# action -> roles that are allowed
GLOBAL_RULES: dict[Action, set[Role]] = {
    Action.INVITE_RESCUER: {Role.OPERATOR, Role.ADMIN},
    Action.INVITE_ADMIN: {Role.OPERATOR},
    Action.VIEW_AUDIT_LOG: {Role.OPERATOR, Role.ADMIN},
    Action.VIEW_SETTINGS: {Role.OPERATOR, Role.ADMIN},
    Action.EDIT_ORG_SETTINGS: {Role.OPERATOR, Role.ADMIN},
    Action.EDIT_OPERATOR_SETTINGS: {Role.OPERATOR},
}


@pytest.mark.parametrize("action", list(GLOBAL_RULES))
@pytest.mark.parametrize("role", ROLES)
def test_global_action_matrix(role: Role, action: Action) -> None:
    assert can(u(role), action) is (role in GLOBAL_RULES[action])


@pytest.mark.parametrize("action", list(GLOBAL_RULES))
def test_anonymous_and_inactive_can_do_nothing(action: Action) -> None:
    assert can(None, action) is False
    assert can(u(Role.OPERATOR, active=False), action) is False


# (actor, target) -> allowed
DEACTIVATE_RULES = {
    (Role.OPERATOR, Role.ADMIN): True,
    (Role.OPERATOR, Role.RESCUER): True,
    (Role.OPERATOR, Role.ADOPTER): True,
    (Role.ADMIN, Role.ADMIN): False,
    (Role.ADMIN, Role.RESCUER): True,
    (Role.ADMIN, Role.ADOPTER): True,
    (Role.RESCUER, Role.RESCUER): False,
    (Role.RESCUER, Role.ADOPTER): False,
    (Role.ADOPTER, Role.ADOPTER): False,
}


@pytest.mark.parametrize(("actor", "target"), list(DEACTIVATE_RULES))
def test_deactivate_matrix(actor: Role, target: Role) -> None:
    assert can(u(actor), Action.DEACTIVATE_USER, u(target)) is DEACTIVATE_RULES[(actor, target)]


@pytest.mark.parametrize(("actor", "target"), list(DEACTIVATE_RULES))
def test_access_is_given_back_by_those_who_can_take_it(actor: Role, target: Role) -> None:
    removed = u(target, active=False)
    assert can(u(actor), Action.REACTIVATE_USER, removed) is DEACTIVATE_RULES[(actor, target)]


@pytest.mark.parametrize("actor", ROLES)
@pytest.mark.parametrize("target", ROLES)
def test_change_role_matrix(actor: Role, target: Role) -> None:
    allowed = actor == Role.OPERATOR and target in {Role.RESCUER, Role.ADMIN}
    assert can(u(actor), Action.CHANGE_ROLE, u(target)) is allowed


def test_nobody_changes_their_own_role() -> None:
    for role in ROLES:
        actor = u(role)
        assert can(actor, Action.CHANGE_ROLE, actor) is False
    assert can(u(Role.OPERATOR), Action.CHANGE_ROLE, None) is False


@pytest.mark.parametrize("role", ROLES)
def test_nobody_deactivates_the_operator_or_themselves(role: Role) -> None:
    actor = u(role)
    assert can(actor, Action.DEACTIVATE_USER, u(Role.OPERATOR)) is False
    assert can(actor, Action.DEACTIVATE_USER, actor) is False


def test_deactivate_needs_a_user_resource() -> None:
    assert can(u(Role.OPERATOR), Action.DEACTIVATE_USER, None) is False
    assert can(u(Role.OPERATOR), Action.DEACTIVATE_USER, "not a user") is False
