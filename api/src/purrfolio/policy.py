"""The only place access rules live. Every route asks `can()`; deny by default."""

from dataclasses import dataclass
from enum import StrEnum

from purrfolio.models.cat import Cat
from purrfolio.models.user import Role, User


@dataclass(frozen=True)
class CatDeletion:
    """Resource for DELETE_CAT. Whether a cat is public needs the database,
    so the route works it out and the policy stays free of SQL."""

    cat: Cat
    is_public: bool


class Action(StrEnum):
    INVITE_RESCUER = "invite_rescuer"
    INVITE_ADMIN = "invite_admin"
    DEACTIVATE_USER = "deactivate_user"
    VIEW_AUDIT_LOG = "view_audit_log"
    VIEW_SETTINGS = "view_settings"
    EDIT_ORG_SETTINGS = "edit_org_settings"
    EDIT_OPERATOR_SETTINGS = "edit_operator_settings"
    CREATE_CAT = "create_cat"
    VIEW_CATS_INTERNAL = "view_cats_internal"
    EDIT_CAT = "edit_cat"
    ARCHIVE_CAT = "archive_cat"
    RESTORE_CAT = "restore_cat"
    DELETE_CAT = "delete_cat"
    PUBLISH_CAT = "publish_cat"
    REASSIGN_CAT = "reassign_cat"
    VIEW_ADOPTION_DETAILS = "view_adoption_details"
    EXPORT_CATS = "export_cats"


STAFF = frozenset({Role.OPERATOR, Role.ADMIN})
CAT_KEEPERS = frozenset({Role.OPERATOR, Role.ADMIN, Role.RESCUER})


def can(user: User | None, action: Action, resource: object | None = None) -> bool:
    if user is None or not user.active:
        return False

    match action:
        case (
            Action.INVITE_RESCUER
            | Action.VIEW_AUDIT_LOG
            | Action.VIEW_SETTINGS
            | Action.EDIT_ORG_SETTINGS
            | Action.PUBLISH_CAT
            | Action.REASSIGN_CAT
            | Action.EXPORT_CATS
        ):
            return user.role in STAFF
        case Action.INVITE_ADMIN | Action.EDIT_OPERATOR_SETTINGS:
            return user.role == Role.OPERATOR
        case Action.DEACTIVATE_USER:
            return isinstance(resource, User) and _can_deactivate(user, resource)
        case Action.CREATE_CAT | Action.VIEW_CATS_INTERNAL:
            return user.role in CAT_KEEPERS
        case Action.EDIT_CAT | Action.ARCHIVE_CAT:
            return (
                isinstance(resource, Cat)
                and resource.archived_at is None
                and _staff_or_own_rescuer(user, resource)
            )
        case Action.RESTORE_CAT:
            return (
                isinstance(resource, Cat)
                and resource.archived_at is not None
                and user.role in STAFF
            )
        case Action.VIEW_ADOPTION_DETAILS:
            return isinstance(resource, Cat) and _staff_or_own_rescuer(user, resource)
        case Action.DELETE_CAT:
            return isinstance(resource, CatDeletion) and _can_delete(user, resource)
    return False


def _can_delete(user: User, deletion: CatDeletion) -> bool:
    """Deleting is for mistakes and duplicates. Adopted/deceased cats are archived,
    never deleted; a rescuer may delete only drafts."""
    if deletion.cat.archived_at is not None:
        return False
    if user.role in STAFF:
        return True
    return (
        user.role == Role.RESCUER and deletion.cat.rescuer_id == user.id and not deletion.is_public
    )


def _can_deactivate(actor: User, target: User) -> bool:
    if target.id == actor.id or target.role == Role.OPERATOR:
        return False
    if actor.role == Role.OPERATOR:
        return True
    if actor.role == Role.ADMIN:
        return target.role in {Role.RESCUER, Role.ADOPTER}
    return False


def _staff_or_own_rescuer(user: User, cat: Cat) -> bool:
    if user.role in STAFF:
        return True
    return user.role == Role.RESCUER and cat.rescuer_id == user.id
