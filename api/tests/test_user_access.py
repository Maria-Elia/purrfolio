import uuid
from collections.abc import Callable
from datetime import timedelta

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.mail.sender import Email
from purrfolio.models.audit import AuditLog
from purrfolio.models.cat import Cat
from purrfolio.models.user import Role, User
from purrfolio.timeutil import utcnow
from tests.helpers import logged_in, login_as, make_cat, make_user

Clients = Callable[..., AsyncClient]


async def _reload(db: AsyncSession, user: User) -> User:
    await db.refresh(user)
    return user


async def _audit(db: AsyncSession, action: str) -> list[AuditLog]:
    result = await db.execute(select(AuditLog).where(AuditLog.action == action))
    return list(result.scalars())


async def test_access_is_taken_and_given_back(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    admin = await make_user(db, "admin@example.com", Role.ADMIN)
    anna = await make_user(db, "anna@example.com", Role.RESCUER)
    eleni = await logged_in(make_client, outbox, admin)
    old_session = await logged_in(make_client, outbox, anna)

    assert (await eleni.post(f"/api/users/{anna.id}/deactivate")).status_code == 204

    assert (await _reload(db, anna)).deactivated_at is not None
    listed = next(
        u for u in (await eleni.get("/api/users")).json() if u["email"] == "anna@example.com"
    )
    assert listed["active"] is False
    assert listed["deletes_at"] is not None

    assert (await eleni.post(f"/api/users/{anna.id}/reactivate")).status_code == 204

    assert (await _reload(db, anna)).active is True
    assert anna.deactivated_at is None
    assert (await old_session.get("/api/me")).status_code == 401
    again = make_client()
    await login_as(again, outbox, anna.email)
    assert (await again.get("/api/me")).status_code == 200
    [entry] = await _audit(db, "reactivate")
    assert entry.changes == {"active": [False, True]}


async def test_giving_access_twice_is_recorded_once(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    admin = await make_user(db, "admin@example.com", Role.ADMIN)
    anna = await make_user(db, "anna@example.com", Role.RESCUER, active=False)
    eleni = await logged_in(make_client, outbox, admin)
    for _ in range(2):
        assert (await eleni.post(f"/api/users/{anna.id}/reactivate")).status_code == 204
    assert len(await _audit(db, "reactivate")) == 1


async def test_inviting_gives_a_removed_adopter_access(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    admin = await make_user(db, "admin@example.com", Role.ADMIN)
    anna = await make_user(db, "anna@example.com", Role.ADOPTER)
    eleni = await logged_in(make_client, outbox, admin)
    await eleni.post(f"/api/users/{anna.id}/deactivate")

    body = {"email": anna.email, "name": "Anna", "role": "rescuer"}
    assert (await eleni.post("/api/users/invite", json=body)).status_code == 201

    assert (await _reload(db, anna)).active is True
    assert anna.deactivated_at is None


async def test_admins_cant_touch_other_admins(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    admin = await make_user(db, "admin@example.com", Role.ADMIN)
    other = await make_user(db, "other@example.com", Role.ADMIN, active=False)
    eleni = await logged_in(make_client, outbox, admin)
    assert (await eleni.post(f"/api/users/{other.id}/reactivate")).status_code == 404
    role = await eleni.put(f"/api/users/{other.id}/role", json={"role": "rescuer"})
    assert role.status_code == 404


@pytest.mark.parametrize("role", [Role.RESCUER, Role.ADOPTER])
async def test_others_find_nothing_here(
    role: Role, db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    target = await make_user(db, "anna@example.com", Role.RESCUER)
    body = {"rescuer_id": str(target.id)}
    visitor = make_client()
    someone = await logged_in(make_client, outbox, await make_user(db, "x@example.com", role))
    for client, status in ((visitor, 401), (someone, 404)):
        url = f"/api/users/{target.id}"
        assert (await client.post(f"{url}/reactivate")).status_code == status
        assert (await client.put(f"{url}/role", json={"role": "admin"})).status_code == status
        assert (await client.post(f"{url}/hand-over", json=body)).status_code == status


async def test_the_operator_changes_roles(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    operator = await make_user(db, "op@example.com", Role.OPERATOR)
    anna = await make_user(db, "anna@example.com", Role.RESCUER)
    adopter = await make_user(db, "kim@example.com", Role.ADOPTER)
    client = await logged_in(make_client, outbox, operator)
    annas = await logged_in(make_client, outbox, anna)
    assert (await annas.get("/api/users")).status_code == 404

    r = await client.put(f"/api/users/{anna.id}/role", json={"role": "admin"})

    assert r.status_code == 200
    assert r.json()["role"] == "admin"
    assert (await annas.get("/api/users")).status_code == 200  # at once, same session
    [entry] = await _audit(db, "change_role")
    assert entry.changes == {"role": ["rescuer", "admin"]}

    for target in (operator, adopter):
        r = await client.put(f"/api/users/{target.id}/role", json={"role": "admin"})
        assert r.status_code == 404
    r = await client.put(f"/api/users/{anna.id}/role", json={"role": "operator"})
    assert r.status_code == 422


async def test_cats_are_handed_over(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    admin = await make_user(db, "admin@example.com", Role.ADMIN)
    anna = await make_user(db, "anna@example.com", Role.RESCUER)
    nikos = await make_user(db, "nikos@example.com", Role.RESCUER)
    active = [await make_cat(db, anna, name=name) for name in ("Luna", "Maya")]
    archived = await make_cat(db, anna, name="Aris", archived_at=utcnow())
    eleni = await logged_in(make_client, outbox, admin)

    r = await eleni.post(f"/api/users/{anna.id}/hand-over", json={"rescuer_id": str(nikos.id)})

    assert r.status_code == 200
    assert r.json() == {"cats": 2}
    for cat in (*active, archived):
        await db.refresh(cat)
    assert {cat.rescuer_id for cat in active} == {nikos.id}
    assert archived.rescuer_id == anna.id
    entries = await _audit(db, "reassign")
    assert {entry.entity_id for entry in entries} == {str(cat.id) for cat in active}
    assert entries[0].changes == {"rescuer_id": [str(anna.id), str(nikos.id)]}
    counts = {u["email"]: u["cat_count"] for u in (await eleni.get("/api/users")).json()}
    assert counts == {"admin@example.com": 0, "anna@example.com": 0, "nikos@example.com": 2}


async def test_cats_go_only_to_people_who_can_look_after_them(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    admin = await make_user(db, "admin@example.com", Role.ADMIN)
    anna = await make_user(db, "anna@example.com", Role.RESCUER)
    adopter = await make_user(db, "kim@example.com", Role.ADOPTER)
    removed = await make_user(db, "nikos@example.com", Role.RESCUER, active=False)
    cat = await make_cat(db, anna)
    eleni = await logged_in(make_client, outbox, admin)
    url = f"/api/users/{anna.id}/hand-over"

    for new in (adopter.id, removed.id, anna.id, uuid.uuid4()):
        r = await eleni.post(url, json={"rescuer_id": str(new)})
        assert r.status_code == 422, new
    unknown = await eleni.post(
        f"/api/users/{uuid.uuid4()}/hand-over", json={"rescuer_id": str(anna.id)}
    )
    assert unknown.status_code == 404
    stored = (await db.execute(select(Cat.rescuer_id).where(Cat.id == cat.id))).scalar_one()
    assert stored == anna.id


async def test_an_invitation_says_whether_the_mail_went_out(
    app: FastAPI,
    db: AsyncSession,
    make_client: Clients,
    outbox: list[Email],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    admin = await make_user(db, "admin@example.com", Role.ADMIN)
    eleni = await logged_in(make_client, outbox, admin)
    body = {"email": "anna@example.com", "name": "Anna", "role": "rescuer"}
    assert (await eleni.post("/api/users/invite", json=body)).json()["mail_sent"] is True

    async def fail(_: Email) -> None:
        raise OSError("no mail server")

    monkeypatch.setattr(app.state.email_sender, "send", fail)
    r = await eleni.post("/api/users/invite", json={**body, "email": "nikos@example.com"})

    assert r.status_code == 201
    assert r.json()["mail_sent"] is False


async def test_only_the_team_gets_a_date_of_deletion(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    admin = await make_user(db, "admin@example.com", Role.ADMIN)
    adopter = await make_user(db, "kim@example.com", Role.ADOPTER)
    eleni = await logged_in(make_client, outbox, admin)
    await eleni.post(f"/api/users/{adopter.id}/deactivate")
    people = (await eleni.get("/api/users")).json()
    assert [person["deletes_at"] for person in people] == [None, None]
    since = (await _reload(db, adopter)).deactivated_at
    assert since is not None and since > utcnow() - timedelta(minutes=1)
