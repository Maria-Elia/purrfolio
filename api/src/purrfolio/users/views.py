from collections.abc import Sequence
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.models.cat import Cat
from purrfolio.models.user import User
from purrfolio.policy import TEAM
from purrfolio.settings_store import get_value
from purrfolio.users.retention import adopter_expiry
from purrfolio.users.schemas import UserAdminOut

# Rescuers and admins without access are deleted after this time. Until then it can be undone.
REMOVED_KEEP = timedelta(days=30)


async def admin_outs(db: AsyncSession, users: Sequence[User]) -> list[UserAdminOut]:
    retention: int = await get_value(db, "adopter_retention_days")
    rows = await db.execute(
        select(Cat.rescuer_id, func.count())
        .where(Cat.rescuer_id.in_([user.id for user in users]), Cat.archived_at.is_(None))
        .group_by(Cat.rescuer_id)
    )
    cats = {rescuer_id: count for rescuer_id, count in rows}
    return [
        UserAdminOut(
            id=user.id,
            email=user.email,
            name=user.name,
            role=user.role,
            language=user.language,
            active=user.active,
            created_at=user.created_at,
            last_active_at=user.last_active_at,
            expires_at=adopter_expiry(user, retention),
            expiry_pinned=user.expiry_pinned_at is not None,
            deletes_at=(
                user.deactivated_at + REMOVED_KEEP
                if user.deactivated_at and user.role in TEAM
                else None
            ),
            cat_count=cats.get(user.id, 0),
        )
        for user in users
    ]


async def admin_out(db: AsyncSession, user: User) -> UserAdminOut:
    return (await admin_outs(db, [user]))[0]
