import logging
import uuid
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, EmailStr, Field

from purrfolio.audit import record_audit
from purrfolio.auth.sessions import revoke_user_sessions
from purrfolio.deps import AppSettings, CurrentUser, Db, Mailer
from purrfolio.errors import not_found
from purrfolio.mail.sender import Email
from purrfolio.mail.templates import INVITE, render
from purrfolio.models.user import Role, User
from purrfolio.policy import Action, can
from purrfolio.users.schemas import UserOut
from purrfolio.users.service import get_user_by_email, normalize_email

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/users", tags=["users"])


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
