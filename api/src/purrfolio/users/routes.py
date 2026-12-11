import logging
import uuid
from datetime import UTC, datetime, time, timedelta
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from sqlalchemy import select

from purrfolio.audit import record_audit
from purrfolio.auth.sessions import revoke_user_sessions
from purrfolio.deps import AppSettings, CurrentUser, Db, Mailer
from purrfolio.errors import InvalidInput, not_found
from purrfolio.mail.sender import Email
from purrfolio.mail.templates import INVITE, render
from purrfolio.models.user import Role, User
from purrfolio.policy import Action, can
from purrfolio.settings_store import get_value
from purrfolio.timeutil import today
from purrfolio.users.retention import adopter_expiry
from purrfolio.users.schemas import ExpiryIn, UserAdminOut, UserOut
from purrfolio.users.service import get_user_by_email, normalize_email

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/users", tags=["users"])

MAX_USERS = 1000
MAX_PIN_AHEAD = timedelta(days=730)


class InviteIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: EmailStr
    name: str = Field(min_length=1, max_length=100)
    role: Literal["rescuer", "admin"]
    language: Literal["de", "en"] = "de"


@router.post("/invite", status_code=201)
async def invite(
    body: InviteIn, db: Db, actor: CurrentUser, settings: AppSettings, mailer: Mailer
) -> UserOut:
    role = Role(body.role)
    if not can(actor, Action.INVITE_ADMIN if role == Role.ADMIN else Action.INVITE_RESCUER):
        raise not_found()

    email = normalize_email(body.email)
    user = await get_user_by_email(db, email)
    if user is None:
        user = User(email=email, name=body.name, role=role, language=body.language, active=True)
        db.add(user)
        await db.flush()
        await record_audit(
            db,
            actor=actor,
            entity="user",
            entity_id=user.id,
            action="invite",
            changes={"role": [None, role.value]},
        )
    elif user.role == Role.ADOPTER:
        await record_audit(
            db,
            actor=actor,
            entity="user",
            entity_id=user.id,
            action="promote",
            changes={"role": [Role.ADOPTER.value, role.value]},
        )
        user.role = role
        user.name = user.name or body.name
        user.active = True
    else:
        raise HTTPException(status_code=409, detail="User already exists")
    await db.commit()

    subject, text = render(INVITE, user.language, name=user.name or "", app_url=settings.app_url)
    try:
        await mailer.send(Email(to=user.email, subject=subject, body=text))
    except Exception:
        logger.exception("Sending the invitation email failed")
    return UserOut.model_validate(user)


@router.post("/{user_id}/deactivate", status_code=204)
async def deactivate(user_id: uuid.UUID, db: Db, actor: CurrentUser) -> None:
    target = await db.get(User, user_id)
    if target is None or not can(actor, Action.DEACTIVATE_USER, target):
        raise not_found()
    if target.active:
        target.active = False
        await revoke_user_sessions(db, target.id)
        await record_audit(
            db,
            actor=actor,
            entity="user",
            entity_id=target.id,
            action="deactivate",
            changes={"active": [True, False]},
        )
    await db.commit()


def _admin_out(user: User, retention_days: int) -> UserAdminOut:
    return UserAdminOut(
        id=user.id,
        email=user.email,
        name=user.name,
        role=user.role,
        language=user.language,
        active=user.active,
        created_at=user.created_at,
        last_active_at=user.last_active_at,
        expires_at=adopter_expiry(user, retention_days),
        expiry_pinned=user.expiry_pinned_at is not None,
    )


@router.get("")
async def list_users(db: Db, actor: CurrentUser, role: Role | None = None) -> list[UserAdminOut]:
    if not can(actor, Action.LIST_USERS):
        raise not_found()
    retention: int = await get_value(db, "adopter_retention_days")
    query = select(User).order_by(User.role, User.name, User.email).limit(MAX_USERS)
    if role is not None:
        query = query.where(User.role == role)
    users = (await db.execute(query)).scalars().all()
    return [_admin_out(user, retention) for user in users]


@router.put("/{user_id}/expiry")
async def pin_expiry(
    user_id: uuid.UUID, body: ExpiryIn, db: Db, actor: CurrentUser
) -> UserAdminOut:
    """Extend the expiry for a serious adopter, or shorten it for spam (a past date
    deletes the account in the next nightly run). A pin is not moved by activity."""
    target = await db.get(User, user_id)
    if target is None or not can(actor, Action.PIN_ADOPTER_EXPIRY, target):
        raise not_found()
    if body.expires_on is not None and body.expires_on > today() + MAX_PIN_AHEAD:
        raise InvalidInput("The date can be at most two years ahead")
    pinned = (
        None if body.expires_on is None else datetime.combine(body.expires_on, time.min, tzinfo=UTC)
    )
    old = target.expiry_pinned_at
    target.expiry_pinned_at = pinned
    await record_audit(
        db,
        actor=actor,
        entity="user",
        entity_id=target.id,
        action="pin_expiry",
        changes={
            "expiry_pinned_at": [
                old.isoformat() if old else None,
                pinned.isoformat() if pinned else None,
            ]
        },
    )
    await db.commit()
    retention: int = await get_value(db, "adopter_retention_days")
    return _admin_out(target, retention)
