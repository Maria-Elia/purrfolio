from fastapi import FastAPI
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.models.audit import AuditLog
from purrfolio.models.user import Role, User
from purrfolio.users.service import ensure_operator, get_user_by_email


async def _count(db: AsyncSession, model: type[User] | type[AuditLog]) -> int:
    return (await db.execute(select(func.count()).select_from(model))).scalar_one()


async def test_creates_operator_once(db: AsyncSession) -> None:
    await ensure_operator(db, "  Operator@Example.com ")
    await ensure_operator(db, "operator@example.com")

    user = await get_user_by_email(db, "operator@example.com")
    assert user is not None
    assert user.role == Role.OPERATOR
    assert await _count(db, User) == 1
    assert await _count(db, AuditLog) == 1  # second call changed nothing, logged nothing


async def test_promotes_existing_user_and_demotes_previous_operator(db: AsyncSession) -> None:
    db.add(User(email="old@example.com", role=Role.OPERATOR, language="de", active=True))
    db.add(User(email="new@example.com", role=Role.ADOPTER, language="en", active=False))
    await db.commit()

    await ensure_operator(db, "new@example.com")

    new = await get_user_by_email(db, "new@example.com")
    old = await get_user_by_email(db, "old@example.com")
    assert new is not None and old is not None
    assert new.role == Role.OPERATOR and new.active is True
    assert old.role == Role.ADMIN
    operators = await db.execute(select(User).where(User.role == Role.OPERATOR))
    assert len(operators.scalars().all()) == 1


async def test_app_startup_bootstraps_operator(app: FastAPI, db: AsyncSession) -> None:
    async with app.router.lifespan_context(app):
        pass
    user = await get_user_by_email(db, "operator@example.com")
    assert user is not None and user.role == Role.OPERATOR
