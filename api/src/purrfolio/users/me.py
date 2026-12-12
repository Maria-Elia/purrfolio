"""The logged-in user's own account: profile, data export and deletion."""

from fastapi import APIRouter, Response
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.audit import record_audit
from purrfolio.auth.sessions import SESSION_COOKIE
from purrfolio.deps import CurrentUser, Db
from purrfolio.errors import InvalidInput, not_found
from purrfolio.models.user import User
from purrfolio.policy import STAFF, Action, can
from purrfolio.settings_store import get_value
from purrfolio.timeutil import utcnow
from purrfolio.users.my_data import my_data
from purrfolio.users.retention import adopter_expiry
from purrfolio.users.schemas import MeOut, ProfileIn, UserOut

router = APIRouter(prefix="/api/me", tags=["account"])


async def _me_out(db: AsyncSession, user: User) -> MeOut:
    retention: int = await get_value(db, "adopter_retention_days")
    return MeOut(
        **UserOut.model_validate(user).model_dump(),
        expires_at=adopter_expiry(user, retention),
    )


@router.get("")
async def get_me(db: Db, user: CurrentUser) -> MeOut:
    return await _me_out(db, user)


@router.patch("")
async def update_me(body: ProfileIn, db: Db, user: CurrentUser) -> MeOut:
    updates = body.model_dump(exclude_unset=True)
    if any(value is None for value in updates.values()):
        raise InvalidInput("Fields can't be set to null")
    if "notify_mode" in updates and user.role not in STAFF:
        raise InvalidInput("Only admins have notification settings")
    changed = sorted(key for key, value in updates.items() if getattr(user, key) != value)
    for key in changed:
        setattr(user, key, updates[key])
    # The language is a display preference; switching it is not worth a history line.
    audited = [key for key in changed if key != "language"]
    if audited:
        await record_audit(
            db,
            actor=user,
            entity="user",
            entity_id=user.id,
            action="update_profile",
            changes={"fields": audited},  # no values: names must not outlive the account
        )
    await db.commit()
    return await _me_out(db, user)


@router.get("/export")
async def export_my_data(db: Db, user: CurrentUser) -> JSONResponse:
    return JSONResponse(
        await my_data(db, user, now=utcnow()),
        headers={
            "Content-Disposition": 'attachment; filename="purrfolio-data.json"',
            "Cache-Control": "no-store",
        },
    )


@router.delete("", status_code=204)
async def delete_me(response: Response, db: Db, user: CurrentUser) -> None:
    """Adopters and rescuers delete their account. Threads they asked go with it;
    their cats stay without a rescuer (admins reassign them), and their answers in
    other threads stay without an author."""
    if not can(user, Action.DELETE_OWN_ACCOUNT):
        raise not_found()
    await record_audit(
        db,
        actor=None,  # the actor is gone after this transaction
        entity="user",
        entity_id=user.id,
        action="self_delete",
        changes={"role": [user.role.value, None]},
    )
    await db.delete(user)  # sessions, threads and their messages follow by foreign key
    await db.commit()
    response.delete_cookie(SESSION_COOKIE, path="/")
