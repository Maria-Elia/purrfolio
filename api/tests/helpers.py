from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.models.user import Role, User


async def make_user(
    db: AsyncSession,
    email: str,
    role: Role,
    *,
    name: str = "Test User",
    active: bool = True,
) -> User:
    user = User(email=email, name=name, role=role, language="de", active=active)
    db.add(user)
    await db.commit()
    return user
