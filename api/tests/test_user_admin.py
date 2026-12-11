from collections.abc import Callable
from datetime import UTC, datetime, timedelta

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.mail.sender import Email
from purrfolio.models.audit import AuditLog
from purrfolio.models.user import Role
from purrfolio.timeutil import today
from tests.helpers import logged_in, make_user

Clients = Callable[..., AsyncClient]


async def test_admins_list_users_with_their_expiry(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    admin = await make_user(db, "admin@example.com", Role.ADMIN)
    await make_user(db, "maria@example.com", Role.RESCUER)
    await make_user(db, "anna@example.com", Role.ADOPTER)
    client = await logged_in(make_client, outbox, admin)

    everyone = (await client.get("/api/users")).json()
    adopters = (await client.get("/api/users?role=adopter")).json()

    assert [u["email"] for u in everyone] == [
        "admin@example.com",
        "maria@example.com",
        "anna@example.com",
    ]
    assert [u["email"] for u in adopters] == ["anna@example.com"]
    assert adopters[0]["expires_at"] is not None
    assert adopters[0]["expiry_pinned"] is False
    assert everyone[0]["expires_at"] is None


async def test_only_admins_list_users(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    rescuer = await make_user(db, "maria@example.com", Role.RESCUER)
    adopter = await make_user(db, "anna@example.com", Role.ADOPTER)

    for user in (rescuer, adopter):
        client = await logged_in(make_client, outbox, user)
        assert (await client.get("/api/users")).status_code == 404


async def test_admins_pin_and_unpin_an_adopters_expiry(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    admin = await make_user(db, "admin@example.com", Role.ADMIN)
    adopter = await make_user(db, "anna@example.com", Role.ADOPTER)
    client = await logged_in(make_client, outbox, admin)
    url = f"/api/users/{adopter.id}/expiry"
    day = today() + timedelta(days=200)

    pinned = await client.put(url, json={"expires_on": day.isoformat()})

    assert pinned.status_code == 200
    assert datetime.fromisoformat(pinned.json()["expires_at"]) == datetime(
        day.year, day.month, day.day, tzinfo=UTC
    )
    assert pinned.json()["expiry_pinned"] is True
    audit = (await db.execute(select(AuditLog).where(AuditLog.action == "pin_expiry"))).scalar_one()
    assert audit.changes["expiry_pinned_at"][0] is None

    unpinned = await client.put(url, json={"expires_on": None})

    assert unpinned.json()["expiry_pinned"] is False
    assert unpinned.json()["expires_at"] != pinned.json()["expires_at"]


async def test_a_pinned_expiry_ignores_activity(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    admin = await make_user(db, "admin@example.com", Role.ADMIN)
    adopter = await make_user(db, "anna@example.com", Role.ADOPTER)
    eleni = await logged_in(make_client, outbox, admin)
    day = today() + timedelta(days=3)
    await eleni.put(f"/api/users/{adopter.id}/expiry", json={"expires_on": day.isoformat()})

    anna = await logged_in(make_client, outbox, adopter)  # logging in is activity
    me = (await anna.get("/api/me")).json()

    assert datetime.fromisoformat(me["expires_at"]).date() == day


async def test_expiry_is_pinned_only_for_adopters_by_admins(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    admin = await make_user(db, "admin@example.com", Role.ADMIN)
    rescuer = await make_user(db, "maria@example.com", Role.RESCUER)
    adopter = await make_user(db, "anna@example.com", Role.ADOPTER)
    eleni = await logged_in(make_client, outbox, admin)
    maria = await logged_in(make_client, outbox, rescuer)
    body = {"expires_on": today().isoformat()}

    assert (await eleni.put(f"/api/users/{rescuer.id}/expiry", json=body)).status_code == 404
    assert (await maria.put(f"/api/users/{adopter.id}/expiry", json=body)).status_code == 404


async def test_expiry_is_at_most_two_years_ahead(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    admin = await make_user(db, "admin@example.com", Role.ADMIN)
    adopter = await make_user(db, "anna@example.com", Role.ADOPTER)
    client = await logged_in(make_client, outbox, admin)
    too_far = today() + timedelta(days=731)

    r = await client.put(
        f"/api/users/{adopter.id}/expiry", json={"expires_on": too_far.isoformat()}
    )

    assert r.status_code == 422
