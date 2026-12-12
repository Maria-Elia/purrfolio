from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.audit import record_audit
from purrfolio.models.user import Role, User


def normalize_email(email: str) -> str:
    return email.strip().lower()


async def get_user_by_email(db: AsyncSession, email: str) -> User | None:
    result = await db.execute(select(User).where(User.email == normalize_email(email)))
    return result.scalar_one_or_none()


async def ensure_operator(db: AsyncSession, email: str) -> User:
    """Make OPERATOR_EMAIL the single operator. .env is the source of truth:
    any other operator is demoted to admin."""
    email = normalize_email(email)
    user = await get_user_by_email(db, email)

    if user is None:
        user = User(email=email, role=Role.OPERATOR, language="de", active=True)
        db.add(user)
        await db.flush()
        await record_audit(
            db, actor=None, entity="user", entity_id=user.id, action="bootstrap_operator"
        )
    elif user.role != Role.OPERATOR or not user.active:
        changes = {"role": [user.role.value, Role.OPERATOR.value], "active": [user.active, True]}
        user.role = Role.OPERATOR
        user.active = True
        user.deactivated_at = None
        await record_audit(
            db,
            actor=None,
            entity="user",
            entity_id=user.id,
            action="promote_operator",
            changes=changes,
        )

    demoted = await db.execute(
        update(User)
        .where(User.role == Role.OPERATOR, User.id != user.id)
        .values(role=Role.ADMIN)
        .returning(User.id)
    )
    for demoted_id in demoted.scalars():
        await record_audit(
            db,
            actor=None,
            entity="user",
            entity_id=demoted_id,
            action="demote_operator",
            changes={"role": [Role.OPERATOR.value, Role.ADMIN.value]},
        )

    await db.commit()
    return user
