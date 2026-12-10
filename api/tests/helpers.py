import re

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.mail.sender import Email
from purrfolio.models.user import Role, User

CODE_RE = re.compile(r"\b(\d{6})\b")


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


async def login_as(client: AsyncClient, outbox: list[Email], email: str) -> None:
    response = await client.post("/api/auth/request-code", json={"email": email})
    assert response.status_code == 202, response.text
    message = next(m for m in reversed(outbox) if m.to == email)
    match = CODE_RE.search(message.body)
    assert match is not None
    response = await client.post(
        "/api/auth/verify-code", json={"email": email, "code": match.group(1)}
    )
    assert response.status_code == 200, response.text
