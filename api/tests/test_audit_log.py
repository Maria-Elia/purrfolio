from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.mail.sender import Email
from purrfolio.models.user import Role
from tests.helpers import login_as, make_user


async def test_staff_can_read_audit_log(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await make_user(db, "admin@example.com", Role.ADMIN)
    await login_as(client, outbox, "admin@example.com")
    await client.post(
        "/api/users/invite", json={"email": "anna@example.com", "name": "Anna", "role": "rescuer"}
    )

    r = await client.get("/api/audit-log", params={"entity": "user"})

    assert r.status_code == 200
    assert [entry["action"] for entry in r.json()] == ["invite"]


async def test_rescuer_cannot_read_audit_log(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await make_user(db, "anna@example.com", Role.RESCUER)
    await login_as(client, outbox, "anna@example.com")
    assert (await client.get("/api/audit-log")).status_code == 404
