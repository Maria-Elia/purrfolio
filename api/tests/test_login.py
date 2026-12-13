import re
from datetime import timedelta

from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.mail.sender import Email
from purrfolio.models.auth import AuthSession, LoginCode
from purrfolio.models.user import Role, User
from purrfolio.timeutil import utcnow
from tests.helpers import login_as, make_user

CODE_RE = re.compile(r"\b(\d{6})\b")


async def _request_code(client: AsyncClient, outbox: list[Email], email: str) -> str:
    await client.post("/api/auth/request-code", json={"email": email})
    match = CODE_RE.search(outbox[-1].body)
    assert match is not None
    return match.group(1)


async def test_unknown_email_becomes_adopter_with_session_cookie(
    client: AsyncClient, outbox: list[Email]
) -> None:
    code = await _request_code(client, outbox, "julia@example.com")
    response = await client.post(
        "/api/auth/verify-code",
        json={"email": "julia@example.com", "code": code, "language": "en"},
    )

    assert response.status_code == 200
    assert response.json()["role"] == "adopter"
    assert response.json()["language"] == "en"
    cookie = response.headers["set-cookie"]
    assert cookie.startswith("purrfolio_session=")
    assert "HttpOnly" in cookie
    assert "samesite=lax" in cookie.lower()

    me = await client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["email"] == "julia@example.com"


async def test_invited_rescuer_keeps_role(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await make_user(db, "anna@example.com", Role.RESCUER)
    await login_as(client, outbox, "anna@example.com")
    assert (await client.get("/api/auth/me")).json()["role"] == "rescuer"


async def test_login_takes_over_the_pages_language(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await make_user(db, "anna@example.com", Role.RESCUER)  # language "de"
    await client.post(
        "/api/auth/request-code", json={"email": "anna@example.com", "language": "en"}
    )
    match = CODE_RE.search(outbox[-1].body)
    assert match is not None
    response = await client.post(
        "/api/auth/verify-code",
        json={"email": "anna@example.com", "code": match.group(1), "language": "en"},
    )

    assert response.status_code == 200
    assert response.json()["language"] == "en"
    user = (await db.execute(select(User).where(User.email == "anna@example.com"))).scalar_one()
    await db.refresh(user)
    assert user.language == "en"


async def test_wrong_code_counts_attempts_and_locks_after_five(
    client: AsyncClient, outbox: list[Email]
) -> None:
    code = await _request_code(client, outbox, "a@example.com")
    wrong = "000000" if code != "000000" else "111111"
    for _ in range(5):
        r = await client.post(
            "/api/auth/verify-code", json={"email": "a@example.com", "code": wrong}
        )
        assert r.status_code == 400
        assert r.json() == {"detail": "Invalid or expired code"}

    r = await client.post("/api/auth/verify-code", json={"email": "a@example.com", "code": code})
    assert r.status_code == 400


async def test_code_is_single_use(client: AsyncClient, outbox: list[Email]) -> None:
    code = await _request_code(client, outbox, "a@example.com")
    body = {"email": "a@example.com", "code": code}
    first = await client.post("/api/auth/verify-code", json=body)
    second = await client.post("/api/auth/verify-code", json=body)
    assert first.status_code == 200
    assert second.status_code == 400


async def test_expired_code_fails(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    code = await _request_code(client, outbox, "a@example.com")
    await db.execute(update(LoginCode).values(expires_at=utcnow() - timedelta(minutes=1)))
    await db.commit()
    r = await client.post("/api/auth/verify-code", json={"email": "a@example.com", "code": code})
    assert r.status_code == 400


async def test_deactivated_user_cannot_log_in(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    user = await make_user(db, "anna@example.com", Role.RESCUER)
    code = await _request_code(client, outbox, "anna@example.com")
    user.active = False
    await db.commit()
    r = await client.post("/api/auth/verify-code", json={"email": "anna@example.com", "code": code})
    assert r.status_code == 400


async def test_me_requires_login(client: AsyncClient) -> None:
    assert (await client.get("/api/auth/me")).status_code == 401


async def test_logout_revokes_session(client: AsyncClient, outbox: list[Email]) -> None:
    await login_as(client, outbox, "a@example.com")
    assert (await client.post("/api/auth/logout")).status_code == 204
    assert (await client.get("/api/auth/me")).status_code == 401


async def test_session_slides_forward_when_used(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await login_as(client, outbox, "a@example.com")
    now = utcnow()
    await db.execute(
        update(AuthSession).values(
            last_used_at=now - timedelta(hours=2), expires_at=now + timedelta(days=1)
        )
    )
    await db.commit()

    assert (await client.get("/api/auth/me")).status_code == 200

    db.expire_all()
    session_row = (await db.execute(select(AuthSession))).scalar_one()
    assert session_row.expires_at > now + timedelta(days=89)


async def test_expired_session_is_rejected(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await login_as(client, outbox, "a@example.com")
    await db.execute(update(AuthSession).values(expires_at=utcnow() - timedelta(seconds=1)))
    await db.commit()
    assert (await client.get("/api/auth/me")).status_code == 401


async def test_deactivated_user_with_session_is_rejected(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await login_as(client, outbox, "a@example.com")
    await db.execute(update(User).values(active=False))
    await db.commit()
    assert (await client.get("/api/auth/me")).status_code == 401


async def test_code_must_be_six_digits(client: AsyncClient) -> None:
    r = await client.post(
        "/api/auth/verify-code", json={"email": "a@example.com", "code": "12ab56"}
    )
    assert r.status_code == 422
