"""The only place access rules live. Every route asks `can()`; deny by default."""

from enum import StrEnum

from purrfolio.models.user import Role, User


class Action(StrEnum):
    INVITE_RESCUER = "invite_rescuer"
    INVITE_ADMIN = "invite_admin"
    DEACTIVATE_USER = "deactivate_user"
    VIEW_AUDIT_LOG = "view_audit_log"
    VIEW_SETTINGS = "view_settings"
    EDIT_ORG_SETTINGS = "edit_org_settings"
    EDIT_OPERATOR_SETTINGS = "edit_operator_settings"


STAFF = frozenset({Role.OPERATOR, Role.ADMIN})


def can(user: User | None, action: Action, resource: object | None = None) -> bool:
    if user is None or not user.active:
        return False

    match action:
        case (
            Action.INVITE_RESCUER
            | Action.VIEW_AUDIT_LOG
            | Action.VIEW_SETTINGS
            | Action.EDIT_ORG_SETTINGS
        ):
            return user.role in STAFF
        case Action.INVITE_ADMIN | Action.EDIT_OPERATOR_SETTINGS:
            return user.role == Role.OPERATOR
        case Action.DEACTIVATE_USER:
            return isinstance(resource, User) and _can_deactivate(user, resource)
    return False


def _can_deactivate(actor: User, target: User) -> bool:
    if target.id == actor.id or target.role == Role.OPERATOR:
        return False
    if actor.role == Role.OPERATOR:
        return True
    if actor.role == Role.ADMIN:
        return target.role in {Role.RESCUER, Role.ADOPTER}
    return False
