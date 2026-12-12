import uuid
from collections.abc import Callable
from datetime import timedelta
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.mail.sender import Email
from purrfolio.models.audit import AuditLog
from purrfolio.models.user import Role, User
from purrfolio.timeutil import today, utcnow
from tests.helpers import PUBLISHABLE, login_as, make_cat, make_user


async def _login(
    client: AsyncClient, outbox: list[Email], db: AsyncSession, email: str, role: Role
) -> User:
    user = await make_user(db, email, role)
    await login_as(client, outbox, email)
    return user


async def test_rescuer_quick_creates_a_draft(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    anna = await _login(client, outbox, db, "anna@example.com", Role.RESCUER)

    r = await client.post("/api/cats", json={"description": "Found near the harbour."})

    assert r.status_code == 201
    body = r.json()
    assert body["rescuer_id"] == str(anna.id)
    assert body["description_lang"] == "de"  # the rescuer's language
    assert body["status"] == "available"
    assert body["is_public"] is False
    assert "photo" in body["missing"]
    assert "description" not in body["missing"]
    assert 0 < body["completeness"] < 100
    audit = (await db.execute(select(AuditLog).where(AuditLog.entity == "cat"))).scalar_one()
    assert audit.action == "create"
    assert audit.changes == {
        "description": [None, "Found near the harbour."],
        "description_lang": [None, "de"],
    }


async def test_adopters_and_anonymous_cannot_create(
    client: AsyncClient,
    outbox: list[Email],
    db: AsyncSession,
    make_client: Callable[..., AsyncClient],
) -> None:
    assert (await make_client().post("/api/cats", json={})).status_code == 401
    await _login(client, outbox, db, "julia@example.com", Role.ADOPTER)
    assert (await client.post("/api/cats", json={})).status_code == 404


async def test_rescuer_edits_own_cat_and_the_change_is_audited(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    anna = await _login(client, outbox, db, "anna@example.com", Role.RESCUER)
    cat = await make_cat(db, anna)

    r = await client.patch(f"/api/cats/{cat.id}", json={"name": "Luna", "sex": "female"})

    assert r.status_code == 200
    assert r.json()["name"] == "Luna"
    audit = (await db.execute(select(AuditLog).where(AuditLog.action == "update"))).scalar_one()
    assert audit.changes == {"name": [None, "Luna"], "sex": [None, "female"]}


async def test_rescuer_sees_but_cannot_edit_another_rescuers_cat(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    maria = await make_user(db, "maria@example.com", Role.RESCUER)
    cat = await make_cat(db, maria, name="Milo")
    await _login(client, outbox, db, "anna@example.com", Role.RESCUER)

    assert (await client.get(f"/api/cats/{cat.id}")).status_code == 200
    assert (await client.patch(f"/api/cats/{cat.id}", json={"name": "Max"})).status_code == 404


async def test_admin_edits_any_cat(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    anna = await make_user(db, "anna@example.com", Role.RESCUER)
    cat = await make_cat(db, anna)
    await _login(client, outbox, db, "admin@example.com", Role.ADMIN)

    r = await client.patch(f"/api/cats/{cat.id}", json={"region": "Chania"})

    assert r.status_code == 200
    assert r.json()["region"] == "Chania"


async def test_adopter_cannot_see_internal_cats(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    cat = await make_cat(db, None)
    await _login(client, outbox, db, "julia@example.com", Role.ADOPTER)
    assert (await client.get("/api/cats")).status_code == 404
    assert (await client.get(f"/api/cats/{cat.id}")).status_code == 404


async def test_unknown_cat_is_404(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await _login(client, outbox, db, "anna@example.com", Role.RESCUER)
    missing = uuid.uuid4()
    assert (await client.get(f"/api/cats/{missing}")).status_code == 404
    assert (await client.patch(f"/api/cats/{missing}", json={"name": "X"})).status_code == 404


@pytest.mark.parametrize(
    "payload",
    [
        {"status": "adopted"},
        {"status": "available_from"},
        {"region": "Atlantis"},
        {"birth_date": "2999-01-01"},
        {"energy": 6},
        {"sex": "male-ish"},
        {"name": "   "},
        {"description": "x" * 2001},
        {"owner": "me"},
    ],
    ids=[
        "adopted-directly",
        "available-from-without-date",
        "unknown-region",
        "future-birth-date",
        "energy-out-of-range",
        "unknown-sex-value",
        "blank-name",
        "description-too-long",
        "unknown-field",
    ],
)
async def test_invalid_changes_are_rejected(
    client: AsyncClient, outbox: list[Email], db: AsyncSession, payload: dict[str, Any]
) -> None:
    anna = await _login(client, outbox, db, "anna@example.com", Role.RESCUER)
    cat = await make_cat(db, anna)
    r = await client.patch(f"/api/cats/{cat.id}", json=payload)
    assert r.status_code == 422, r.text


async def test_available_from_keeps_its_date_and_other_statuses_clear_it(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    anna = await _login(client, outbox, db, "anna@example.com", Role.RESCUER)
    cat = await make_cat(db, anna)

    r = await client.patch(
        f"/api/cats/{cat.id}",
        json={"status": "available_from", "available_from": "2027-02-01"},
    )
    assert r.json()["available_from"] == "2027-02-01"

    r = await client.patch(f"/api/cats/{cat.id}", json={"status": "reserved"})
    assert r.json()["status"] == "reserved"
    assert r.json()["available_from"] is None


async def test_month_precision_birth_date_is_normalised(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    anna = await _login(client, outbox, db, "anna@example.com", Role.RESCUER)
    cat = await make_cat(db, anna)
    r = await client.patch(
        f"/api/cats/{cat.id}",
        json={"birth_date": "2026-03-17", "birth_date_precision": "month"},
    )
    assert r.json()["birth_date"] == "2026-03-01"


async def test_list_shows_active_cats_and_filters(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    anna = await _login(client, outbox, db, "anna@example.com", Role.RESCUER)
    maria = await make_user(db, "maria@example.com", Role.RESCUER)
    await make_cat(db, anna, name="Luna")
    await make_cat(db, maria, name="Milo")
    await make_cat(db, maria, name="Old", archived_at=utcnow())

    async def names(**params: str) -> set[str]:
        r = await client.get("/api/cats", params=params)
        assert r.status_code == 200
        return {c["name"] for c in r.json()}

    assert await names() == {"Luna", "Milo"}
    assert await names(mine="true") == {"Luna"}
    assert await names(archived="true") == {"Old"}


async def test_vaccinations_are_added_and_removed(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    anna = await _login(client, outbox, db, "anna@example.com", Role.RESCUER)
    cat = await make_cat(db, anna)

    r = await client.post(
        f"/api/cats/{cat.id}/vaccinations", json={"vaccine": "Rabies", "given_on": "2026-11-02"}
    )
    assert r.status_code == 201
    vaccination_id = r.json()["id"]

    detail = (await client.get(f"/api/cats/{cat.id}")).json()
    assert detail["vaccinations"] == [
        {"id": vaccination_id, "vaccine": "Rabies", "given_on": "2026-11-02"}
    ]
    assert "vaccinations" not in detail["missing"]

    r = await client.delete(f"/api/cats/{cat.id}/vaccinations/{vaccination_id}")
    assert r.status_code == 204
    assert (await client.get(f"/api/cats/{cat.id}")).json()["vaccinations"] == []


async def test_other_rescuer_cannot_add_vaccinations(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    maria = await make_user(db, "maria@example.com", Role.RESCUER)
    cat = await make_cat(db, maria)
    await _login(client, outbox, db, "anna@example.com", Role.RESCUER)
    r = await client.post(
        f"/api/cats/{cat.id}/vaccinations", json={"vaccine": "Rabies", "given_on": "2026-11-02"}
    )
    assert r.status_code == 404


async def test_future_vaccination_is_rejected(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    anna = await _login(client, outbox, db, "anna@example.com", Role.RESCUER)
    cat = await make_cat(db, anna)
    tomorrow = (today() + timedelta(days=1)).isoformat()
    r = await client.post(
        f"/api/cats/{cat.id}/vaccinations", json={"vaccine": "RCP", "given_on": tomorrow}
    )
    assert r.status_code == 422


async def test_unknown_vaccine_type_is_rejected(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    anna = await _login(client, outbox, db, "anna@example.com", Role.RESCUER)
    cat = await make_cat(db, anna)
    r = await client.post(
        f"/api/cats/{cat.id}/vaccinations", json={"vaccine": "Mystery", "given_on": "2026-11-02"}
    )
    assert r.status_code == 422


async def test_rescuer_chooses_and_removes_a_drawing(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    anna = await _login(client, outbox, db, "anna@example.com", Role.RESCUER)
    cat = await make_cat(db, anna, **PUBLISHABLE)

    r = await client.patch(f"/api/cats/{cat.id}", json={"drawing": "calico"})
    assert r.status_code == 200
    body = r.json()
    assert (body["drawing"], body["is_public"]) == ("calico", True)
    assert "photo" in body["missing"]  # a real photo is still wanted

    r = await client.patch(f"/api/cats/{cat.id}", json={"drawing": None})
    assert (r.json()["drawing"], r.json()["is_public"]) == (None, False)

    r = await client.patch(f"/api/cats/{cat.id}", json={"drawing": "dog"})
    assert r.status_code == 422


async def test_rescuers_see_who_looks_after_a_cat(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    nikos = await make_user(db, "nikos@example.com", Role.RESCUER, name="Nikos")
    await make_cat(db, nikos, name="Luna")
    await make_cat(db, None, name="Maya")
    await _login(client, outbox, db, "anna@example.com", Role.RESCUER)

    cats = (await client.get("/api/cats")).json()

    assert {cat["name"]: cat["rescuer_name"] for cat in cats} == {"Luna": "Nikos", "Maya": None}
