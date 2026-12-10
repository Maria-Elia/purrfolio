from collections.abc import Callable

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.mail.sender import Email
from purrfolio.models.audit import AuditLog
from purrfolio.models.user import Role
from purrfolio.users.service import get_user_by_email
from tests.helpers import login_as, make_user

INVITE = {"email": "Anna@Example.com", "name": "Anna", "role": "rescuer", "language": "en"}


async def test_admin_invites_rescuer(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await make_user(db, "admin@example.com", Role.ADMIN)
    await login_as(client, outbox, "admin@example.com")

    r = await client.post("/api/users/invite", json=INVITE)

    assert r.status_code == 201
    assert r.json()["role"] == "rescuer"
    assert r.json()["email"] == "anna@example.com"
    invite_mail = outbox[-1]
    assert invite_mail.to == "anna@example.com"
    assert "http://testserver" in invite_mail.body
    audit = (await db.execute(select(AuditLog).where(AuditLog.action == "invite"))).scalar_one()
    assert audit.entity == "user"


async def test_admin_cannot_invite_admin_but_operator_can(
    client: AsyncClient,
    outbox: list[Email],
    db: AsyncSession,
    make_client: Callable[..., AsyncClient],
) -> None:
    await make_user(db, "admin@example.com", Role.ADMIN)
    await make_user(db, "op@example.com", Role.OPERATOR)
    await login_as(client, outbox, "admin@example.com")
    as_admin = await client.post("/api/users/invite", json={**INVITE, "role": "admin"})
    assert as_admin.status_code == 404

    operator = make_client()
    await login_as(operator, outbox, "op@example.com")
    as_operator = await operator.post("/api/users/invite", json={**INVITE, "role": "admin"})
    assert as_operator.status_code == 201


async def test_rescuer_and_anonymous_cannot_invite(
    client: AsyncClient,
    outbox: list[Email],
    db: AsyncSession,
    make_client: Callable[..., AsyncClient],
) -> None:
    assert (await make_client().post("/api/users/invite", json=INVITE)).status_code == 401
    await make_user(db, "rescuer@example.com", Role.RESCUER)
    await login_as(client, outbox, "rescuer@example.com")
    assert (await client.post("/api/users/invite", json=INVITE)).status_code == 404


async def test_inviting_existing_adopter_promotes_them(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await make_user(db, "admin@example.com", Role.ADMIN)
    await make_user(db, "anna@example.com", Role.ADOPTER)
    await login_as(client, outbox, "admin@example.com")

    r = await client.post("/api/users/invite", json=INVITE)

    assert r.status_code == 201
    db.expire_all()
    anna = await get_user_by_email(db, "anna@example.com")
    assert anna is not None and anna.role == Role.RESCUER


async def test_inviting_existing_rescuer_conflicts(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await make_user(db, "admin@example.com", Role.ADMIN)
    await make_user(db, "anna@example.com", Role.RESCUER)
    await login_as(client, outbox, "admin@example.com")
    assert (await client.post("/api/users/invite", json=INVITE)).status_code == 409


async def test_deactivating_rescuer_logs_them_out(
    client: AsyncClient,
    outbox: list[Email],
    db: AsyncSession,
    make_client: Callable[..., AsyncClient],
) -> None:
    await make_user(db, "admin@example.com", Role.ADMIN)
    rescuer = await make_user(db, "anna@example.com", Role.RESCUER)
    rescuer_client = make_client()
    await login_as(rescuer_client, outbox, "anna@example.com")
    await login_as(client, outbox, "admin@example.com")

    r = await client.post(f"/api/users/{rescuer.id}/deactivate")

    assert r.status_code == 204
    assert (await rescuer_client.get("/api/auth/me")).status_code == 401


async def test_admin_cannot_deactivate_other_admin(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await make_user(db, "admin@example.com", Role.ADMIN)
    other = await make_user(db, "other@example.com", Role.ADMIN)
    await login_as(client, outbox, "admin@example.com")
    assert (await client.post(f"/api/users/{other.id}/deactivate")).status_code == 404


async def test_deactivating_unknown_user_is_404(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await make_user(db, "admin@example.com", Role.ADMIN)
    await login_as(client, outbox, "admin@example.com")
    r = await client.post("/api/users/00000000-0000-0000-0000-000000000000/deactivate")
    assert r.status_code == 404
