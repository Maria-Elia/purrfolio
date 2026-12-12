"""The only place access rules live. Every route asks `can()`; deny by default."""

import uuid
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


@dataclass(frozen=True)
class ThreadParticipants:
    """Resource for thread actions: who takes part in a thread. The cat's rescuer
    needs the database, so the route loads it (threads.access.participants())."""

    adopter_id: uuid.UUID
    rescuer_id: uuid.UUID | None


class Action(StrEnum):
    INVITE_RESCUER = "invite_rescuer"
    INVITE_ADMIN = "invite_admin"
    DEACTIVATE_USER = "deactivate_user"
    REACTIVATE_USER = "reactivate_user"
    CHANGE_ROLE = "change_role"
    LIST_USERS = "list_users"
    PIN_ADOPTER_EXPIRY = "pin_adopter_expiry"
    DELETE_OWN_ACCOUNT = "delete_own_account"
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
    ASK_QUESTION = "ask_question"
    VIEW_THREAD = "view_thread"
    REPLY_THREAD = "reply_thread"


STAFF = frozenset({Role.OPERATOR, Role.ADMIN})
CAT_KEEPERS = frozenset({Role.OPERATOR, Role.ADMIN, Role.RESCUER})
# Who is invited and can lose access again.
TEAM = frozenset({Role.ADMIN, Role.RESCUER})
# The operator comes from .env and admins are deactivated by the operator.
SELF_DELETING = frozenset({Role.RESCUER, Role.ADOPTER})


def can(user: User | None, action: Action, resource: object | None = None) -> bool:
    if user is None or not user.active:
        return False

    match action:
        case (
            Action.INVITE_RESCUER
            | Action.LIST_USERS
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
        case Action.DEACTIVATE_USER | Action.REACTIVATE_USER:
            return isinstance(resource, User) and _can_deactivate(user, resource)
        case Action.CHANGE_ROLE:
            return (
                isinstance(resource, User) and user.role == Role.OPERATOR and resource.role in TEAM
            )
        case Action.PIN_ADOPTER_EXPIRY:
            return (
                isinstance(resource, User) and user.role in STAFF and resource.role == Role.ADOPTER
            )
        case Action.DELETE_OWN_ACCOUNT:
            return user.role in SELF_DELETING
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
        case Action.ASK_QUESTION:
            return user.role == Role.ADOPTER
        case Action.VIEW_THREAD | Action.REPLY_THREAD:
            return isinstance(resource, ThreadParticipants) and _takes_part(user, resource)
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


def _takes_part(user: User, thread: ThreadParticipants) -> bool:
    """Spec: participants are the adopter, the cat's rescuer and all admins."""
    if user.role in STAFF:
        return True
    if user.role == Role.RESCUER:
        return thread.rescuer_id == user.id
    if user.role == Role.ADOPTER:
        return thread.adopter_id == user.id
    return False
