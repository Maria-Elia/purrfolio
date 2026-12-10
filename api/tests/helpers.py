import re
from datetime import date
from typing import Any

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.mail.sender import Email
from purrfolio.models.cat import Cat, DatePrecision, Sex
from purrfolio.models.media import Media, MediaKind, MediaStatus
from purrfolio.models.setting import Setting
from purrfolio.models.user import Role, User

CODE_RE = re.compile(r"\b(\d{6})\b")
HOOK_SECRET = "test-hook-secret-that-is-long-enough-12345"

# The publish minimum, apart from the photo (see make_public_cat).
PUBLISHABLE: dict[str, Any] = {
    "name": "Luna",
    "sex": Sex.FEMALE,
    "birth_date": date(2026, 3, 1),
    "birth_date_precision": DatePrecision.MONTH,
}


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


async def make_cat(db: AsyncSession, rescuer: User | None, **fields: Any) -> Cat:
    cat = Cat(rescuer_id=rescuer.id if rescuer else None, **fields)
    db.add(cat)
    await db.commit()
    return cat


async def add_media(
    db: AsyncSession,
    cat: Cat,
    *,
    kind: MediaKind = MediaKind.PHOTO,
    status: MediaStatus = MediaStatus.READY,
    **fields: Any,
) -> Media:
    media = Media(cat_id=cat.id, kind=kind, status=status, **fields)
    db.add(media)
    await db.commit()
    return media


async def make_public_cat(db: AsyncSession, rescuer: User | None, **fields: Any) -> Cat:
    """A cat that meets the publish minimum, with one ready photo. `fields` override."""
    cat = await make_cat(db, rescuer, **{**PUBLISHABLE, **fields})
    await add_media(db, cat)
    return cat


async def set_setting(db: AsyncSession, key: str, value: Any) -> None:
    db.add(Setting(key=key, value=value))
    await db.commit()
