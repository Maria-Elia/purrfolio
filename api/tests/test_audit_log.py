import uuid
from collections.abc import Callable
from datetime import UTC, datetime

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.mail.sender import Email
from purrfolio.models.audit import AuditLog
from purrfolio.models.user import Role
from tests.helpers import logged_in, login_as, make_cat, make_user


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


Clients = Callable[..., AsyncClient]


async def test_history_has_names_not_ids(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    admin = await make_user(db, "admin@example.com", Role.ADMIN, name="Eleni")
    anna = await make_user(db, "anna@example.com", Role.RESCUER, name="Anna")
    nikos = await make_user(db, "nikos@example.com", Role.RESCUER, name="Nikos")
    cat = await make_cat(db, anna, name="Luna")
    client = await logged_in(make_client, outbox, admin)
    await client.post(f"/api/cats/{cat.id}/reassign", json={"rescuer_id": str(nikos.id)})
    await client.post(f"/api/users/{anna.id}/deactivate")

    removed, moved = (await client.get("/api/audit-log")).json()

    assert (removed["actor_name"], removed["entity_name"]) == ("Eleni", "Anna")
    assert (moved["actor_name"], moved["entity_name"]) == ("Eleni", "Luna")
    assert removed["entity_exists"] is moved["entity_exists"] is True
    assert moved["changes"] == {"rescuer_id": ["Anna", "Nikos"]}

    await db.delete(anna)
    await db.commit()
    removed, moved = (await client.get("/api/audit-log")).json()
    assert removed["entity_name"] is None
    assert (removed["entity_exists"], moved["entity_exists"]) == (False, True)
    assert moved["changes"] == {"rescuer_id": [None, "Nikos"]}


async def test_history_comes_in_pages(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    admin = await make_user(db, "admin@example.com", Role.ADMIN)
    same_time = datetime(2026, 12, 1, tzinfo=UTC)
    cat_id = uuid.uuid4()
    entries = [
        AuditLog(entity="cat", entity_id=str(cat_id), action="update", created_at=same_time)
        for _ in range(6)
    ]
    db.add_all(entries)
    await db.commit()
    expected = sorted((str(entry.id) for entry in entries), reverse=True)
    client = await logged_in(make_client, outbox, admin)

    found: list[str] = []
    for _ in range(3):
        before = {"before": found[-1]} if found else {}
        r = await client.get("/api/audit-log", params={"limit": 2, "entity": "cat", **before})
        found += [entry["id"] for entry in r.json()]

    assert found == expected
    last = await client.get("/api/audit-log", params={"before": found[-1]})
    assert last.json() == []
    unknown = await client.get("/api/audit-log", params={"before": str(uuid.uuid4())})
    assert unknown.status_code == 404
    assert (await client.get("/api/audit-log", params={"limit": 101})).status_code == 422
