"""Who may use the app and as what: taking and giving access, roles, handing over cats."""

import uuid
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.audit import record_audit
from purrfolio.auth.sessions import revoke_user_sessions
from purrfolio.deps import CurrentUser, Db
from purrfolio.errors import InvalidInput, not_found
from purrfolio.models.cat import Cat
from purrfolio.models.user import Role, User
from purrfolio.policy import CAT_KEEPERS, Action, can
from purrfolio.timeutil import utcnow
from purrfolio.users.schemas import UserAdminOut
from purrfolio.users.views import admin_out

router = APIRouter(prefix="/api/users", tags=["users"])


class RoleIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: Literal["rescuer", "admin"]


class HandOverIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    rescuer_id: uuid.UUID


class HandOverOut(BaseModel):
    cats: int


async def keeper_or_error(db: AsyncSession, user_id: uuid.UUID) -> User:
    """Somebody who can look after cats."""
    user = await db.get(User, user_id)
    if user is None or not user.active or user.role not in CAT_KEEPERS:
        raise InvalidInput("Choose an active rescuer or admin")
    return user


async def _user_for(db: AsyncSession, user_id: uuid.UUID, actor: User, action: Action) -> User:
    target = await db.get(User, user_id)
    if target is None or not can(actor, action, target):
        raise not_found()
    return target


async def _set_active(db: AsyncSession, target: User, actor: User, *, active: bool) -> None:
    if target.active != active:
        target.active = active
        target.deactivated_at = None if active else utcnow()
        await record_audit(
            db,
            actor=actor,
            entity="user",
            entity_id=target.id,
            action="reactivate" if active else "deactivate",
            changes={"active": [not active, active]},
        )


@router.post("/{user_id}/deactivate", status_code=204)
async def deactivate(user_id: uuid.UUID, db: Db, actor: CurrentUser) -> None:
    target = await _user_for(db, user_id, actor, Action.DEACTIVATE_USER)
    await _set_active(db, target, actor, active=False)
    await revoke_user_sessions(db, target.id)
    await db.commit()


@router.post("/{user_id}/reactivate", status_code=204)
async def reactivate(user_id: uuid.UUID, db: Db, actor: CurrentUser) -> None:
    target = await _user_for(db, user_id, actor, Action.REACTIVATE_USER)
    await _set_active(db, target, actor, active=True)
    await db.commit()


@router.put("/{user_id}/role")
async def change_role(user_id: uuid.UUID, body: RoleIn, db: Db, actor: CurrentUser) -> UserAdminOut:
    """Takes effect at once: the role is read with every request."""
    target = await _user_for(db, user_id, actor, Action.CHANGE_ROLE)
    role = Role(body.role)
    if target.role != role:
        await record_audit(
            db,
            actor=actor,
            entity="user",
            entity_id=target.id,
            action="change_role",
            changes={"role": [target.role.value, role.value]},
        )
        target.role = role
    await db.commit()
    return await admin_out(db, target)


@router.post("/{user_id}/hand-over")
async def hand_over(
    user_id: uuid.UUID, body: HandOverIn, db: Db, actor: CurrentUser
) -> HandOverOut:
    """Gives all of somebody's cats to somebody else, for example before they leave."""
    if not can(actor, Action.REASSIGN_CAT) or await db.get(User, user_id) is None:
        raise not_found()
    if body.rescuer_id == user_id:
        raise InvalidInput("Choose somebody else")
    target = await keeper_or_error(db, body.rescuer_id)
    cats = (
        await db.execute(
            select(Cat)
            .where(Cat.rescuer_id == user_id, Cat.archived_at.is_(None))
            .order_by(Cat.id)
            .with_for_update(of=Cat)
        )
    ).scalars()
    count = 0
    for cat in cats.all():
        cat.rescuer_id = target.id
        await record_audit(
            db,
            actor=actor,
            entity="cat",
            entity_id=cat.id,
            action="reassign",
            changes={"rescuer_id": [str(user_id), str(target.id)]},
        )
        count += 1
    await db.commit()
    return HandOverOut(cats=count)
