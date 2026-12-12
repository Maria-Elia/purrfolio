from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.mail.sender import Email
from purrfolio.models.audit import AuditLog
from purrfolio.models.user import Role, User
from purrfolio.users.retention import adopter_expiry
from tests.helpers import logged_in, make_user, set_setting

Clients = Callable[..., AsyncClient]


async def _fresh(db: AsyncSession, user: User) -> User:
    found = await db.get(User, user.id, populate_existing=True)
    assert found is not None
    return found


def test_adopter_expiry_is_last_activity_plus_retention_unless_pinned() -> None:
    created = datetime(2026, 1, 1, tzinfo=UTC)
    active = datetime(2026, 2, 1, tzinfo=UTC)
    pinned = datetime(2026, 2, 10, tzinfo=UTC)
    adopter = User(role=Role.ADOPTER, created_at=created, last_active_at=None)

    assert adopter_expiry(adopter, 90) == created + timedelta(days=90)
    adopter.last_active_at = active
    assert adopter_expiry(adopter, 90) == active + timedelta(days=90)
    adopter.expiry_pinned_at = pinned
    assert adopter_expiry(adopter, 90) == pinned
    assert adopter_expiry(User(role=Role.RESCUER, created_at=created), 90) is None


async def test_me_shows_when_an_adopter_account_will_be_deleted(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    adopter = await make_user(db, "anna@example.com", Role.ADOPTER, name="Anna")
    client = await logged_in(make_client, outbox, adopter)

    me = (await client.get("/api/me")).json()

    last_active = (await _fresh(db, adopter)).last_active_at
    assert last_active is not None
    assert datetime.fromisoformat(me["expires_at"]) == last_active + timedelta(days=90)
    assert me["name"] == "Anna"
    assert me["role"] == "adopter"


async def test_the_retention_period_is_an_operator_setting(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    adopter = await make_user(db, "anna@example.com", Role.ADOPTER)
    await set_setting(db, "adopter_retention_days", 30)
    client = await logged_in(make_client, outbox, adopter)

    me = (await client.get("/api/me")).json()

    last_active = (await _fresh(db, adopter)).last_active_at
    assert last_active is not None
    assert datetime.fromisoformat(me["expires_at"]) == last_active + timedelta(days=30)


async def test_other_roles_do_not_expire(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    rescuer = await make_user(db, "maria@example.com", Role.RESCUER)
    client = await logged_in(make_client, outbox, rescuer)

    me = (await client.get("/api/me")).json()

    assert me["expires_at"] is None
    assert me["notify_mode"] == "all"


async def test_users_update_their_name_and_language(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    adopter = await make_user(db, "anna@example.com", Role.ADOPTER, name="A")
    client = await logged_in(make_client, outbox, adopter)

    r = await client.patch("/api/me", json={"name": "  Anna Schmidt ", "language": "en"})

    assert r.status_code == 200
    assert r.json()["name"] == "Anna Schmidt"
    assert r.json()["language"] == "en"
    audit = (
        await db.execute(select(AuditLog).where(AuditLog.action == "update_profile"))
    ).scalar_one()
    # Field names only: a name in the audit log would outlive a deleted account.
    # The language is left out: it is a display preference.
    assert audit.changes == {"fields": ["name"]}
    assert audit.actor_id == adopter.id


async def test_switching_the_language_alone_leaves_no_history(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    adopter = await make_user(db, "anna@example.com", Role.ADOPTER, name="A")
    client = await logged_in(make_client, outbox, adopter)

    r = await client.patch("/api/me", json={"language": "en"})

    assert r.status_code == 200
    assert r.json()["language"] == "en"
    audits = await db.execute(select(AuditLog).where(AuditLog.action == "update_profile"))
    assert audits.scalars().all() == []


async def test_only_admins_choose_their_thread_emails(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    adopter = await make_user(db, "anna@example.com", Role.ADOPTER)
    admin = await make_user(db, "admin@example.com", Role.ADMIN)
    anna = await logged_in(make_client, outbox, adopter)
    eleni = await logged_in(make_client, outbox, admin)

    refused = await anna.patch("/api/me", json={"notify_mode": "off"})
    accepted = await eleni.patch("/api/me", json={"notify_mode": "unanswered"})

    assert refused.status_code == 422
    assert accepted.json()["notify_mode"] == "unanswered"


@pytest.mark.parametrize(
    "body",
    [{"name": None}, {"name": "  "}, {"name": "x" * 101}, {"language": "fr"}, {"role": "admin"}],
)
async def test_profile_input_is_validated(
    db: AsyncSession, make_client: Clients, outbox: list[Email], body: dict[str, object]
) -> None:
    adopter = await make_user(db, "anna@example.com", Role.ADOPTER)
    client = await logged_in(make_client, outbox, adopter)

    assert (await client.patch("/api/me", json=body)).status_code == 422


async def test_me_needs_a_login(client: AsyncClient) -> None:
    assert (await client.get("/api/me")).status_code == 401
    assert (await client.patch("/api/me", json={"name": "X"})).status_code == 401
