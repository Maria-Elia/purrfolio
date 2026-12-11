"""The logged-in user's own account: profile now, data export and deletion in Task 9."""

from fastapi import APIRouter
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.audit import record_audit
from purrfolio.deps import CurrentUser, Db
from purrfolio.errors import InvalidInput
from purrfolio.models.user import User
from purrfolio.policy import STAFF
from purrfolio.settings_store import get_value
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
    if changed:
        await record_audit(
            db,
            actor=user,
            entity="user",
            entity_id=user.id,
            action="update_profile",
            changes={"fields": changed},  # no values: names must not outlive the account
        )
    await db.commit()
    return await _me_out(db, user)
