import re

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.mail.sender import Email
from purrfolio.models.auth import LoginCode
from purrfolio.models.user import Role
from tests.helpers import make_user

GENERIC = {"detail": "If this address can receive email, a code is on its way."}
CODE_RE = re.compile(r"\b(\d{6})\b")


async def test_unknown_email_gets_code_and_generic_answer(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    response = await client.post(
        "/api/auth/request-code", json={"email": "New@Example.com", "language": "en"}
    )

    assert response.status_code == 202
    assert response.json() == GENERIC
    assert len(outbox) == 1
    assert outbox[0].to == "new@example.com"
    assert "valid for 10 minutes" in outbox[0].body
    match = CODE_RE.search(outbox[0].body)
    assert match is not None
    stored = (await db.execute(select(LoginCode))).scalar_one()
    assert stored.code_hash != match.group(1)
    assert len(stored.code_hash) == 64


async def test_known_email_gets_same_answer_in_the_pages_language(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await make_user(db, "rescuer@example.com", Role.RESCUER)  # language "de"
    response = await client.post(
        "/api/auth/request-code", json={"email": "rescuer@example.com", "language": "en"}
    )
    assert response.status_code == 202
    assert response.json() == GENERIC
    assert "valid for 10 minutes" in outbox[0].body  # the page, not the account (German)


async def test_new_code_invalidates_previous(client: AsyncClient, db: AsyncSession) -> None:
    for _ in range(2):
        await client.post("/api/auth/request-code", json={"email": "a@example.com"})
    codes = (await db.execute(select(LoginCode).order_by(LoginCode.created_at))).scalars().all()
    assert len(codes) == 2
    assert codes[0].used_at is not None
    assert codes[1].used_at is None


async def test_rate_limited_after_three_requests_per_email(client: AsyncClient) -> None:
    statuses = [
        (await client.post("/api/auth/request-code", json={"email": "a@example.com"})).status_code
        for _ in range(4)
    ]
    assert statuses == [202, 202, 202, 429]


async def test_deactivated_user_gets_no_email(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await make_user(db, "gone@example.com", Role.RESCUER, active=False)
    response = await client.post("/api/auth/request-code", json={"email": "gone@example.com"})
    assert response.status_code == 202
    assert response.json() == GENERIC
    assert outbox == []


async def test_rejects_invalid_input(client: AsyncClient) -> None:
    bad_email = await client.post("/api/auth/request-code", json={"email": "not-an-email"})
    extra_field = await client.post(
        "/api/auth/request-code", json={"email": "a@example.com", "role": "admin"}
    )
    assert bad_email.status_code == 422
    assert extra_field.status_code == 422
