from collections.abc import Callable

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.mail.sender import Email
from purrfolio.models.audit import AuditLog
from purrfolio.models.cat import Cat
from purrfolio.models.thread import Message, Thread
from purrfolio.models.user import Role, User
from tests.helpers import (
    logged_in,
    make_public_cat,
    make_thread,
    make_user,
    write_message,
)

Clients = Callable[..., AsyncClient]


async def _scene(db: AsyncSession) -> tuple[User, User, Cat, Thread]:
    rescuer = await make_user(db, "maria@example.com", Role.RESCUER, name="Maria")
    adopter = await make_user(db, "anna@example.com", Role.ADOPTER, name="Anna")
    other = await make_user(db, "ben@example.com", Role.ADOPTER, name="Ben")
    cat = await make_public_cat(db, rescuer)
    thread = await make_thread(db, cat, adopter)
    await write_message(db, thread, adopter, "Is she good with dogs?")
    await write_message(db, thread, rescuer, "Yes, she loves dogs.")
    other_thread = await make_thread(db, cat, other)
    await write_message(db, other_thread, other, "Ben's own question")
    return rescuer, adopter, cat, thread


async def test_adopters_download_their_data(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    _, adopter, _, _ = await _scene(db)
    client = await logged_in(make_client, outbox, adopter)

    r = await client.get("/api/me/export")

    assert r.status_code == 200
    assert r.headers["content-disposition"] == 'attachment; filename="purrfolio-data.json"'
    data = r.json()
    assert data["account"]["email"] == "anna@example.com"
    assert data["account"]["expires_at"] is not None
    assert [m["body"] for m in data["threads"][0]["messages"]] == [
        "Is she good with dogs?",
        "Yes, she loves dogs.",
    ]
    assert data["cats"] == []
    assert "ben@example.com" not in r.text
    assert "Ben's own question" not in r.text


async def test_rescuers_download_their_cats_messages_and_audit_entries(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    rescuer, _, cat, _ = await _scene(db)
    db.add(AuditLog(actor_id=rescuer.id, entity="cat", entity_id=str(cat.id), action="update"))
    await db.commit()
    client = await logged_in(make_client, outbox, rescuer)

    data = (await client.get("/api/me/export")).json()

    assert [c["name"] for c in data["cats"]] == ["Luna"]
    assert data["threads"] == []
    assert [(m["cat_name"], m["body"]) for m in data["messages_in_other_threads"]] == [
        ("Luna", "Yes, she loves dogs.")
    ]
    assert [(a["entity"], a["action"]) for a in data["audit_entries"]] == [("cat", "update")]
    assert data["account"]["expires_at"] is None
    # Adopters' contact details are not the rescuer's own data.
    assert "anna@example.com" not in str(data)


async def test_export_needs_a_login(client: AsyncClient) -> None:
    assert (await client.get("/api/me/export")).status_code == 401


async def test_adopters_delete_their_account_and_threads(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    _, adopter, _, thread = await _scene(db)
    client = await logged_in(make_client, outbox, adopter)
    adopter_id, thread_id = adopter.id, thread.id

    r = await client.delete("/api/me")

    assert r.status_code == 204
    assert "purrfolio_session" in r.headers["set-cookie"]
    db.expire_all()
    assert await db.get(User, adopter_id) is None
    assert await db.get(Thread, thread_id) is None
    assert (await client.get("/api/auth/me")).status_code == 401
    audit = (
        await db.execute(select(AuditLog).where(AuditLog.action == "self_delete"))
    ).scalar_one()
    assert audit.entity_id == str(adopter_id)
    assert audit.actor_id is None


async def test_rescuers_delete_their_account_and_their_cats_stay(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    rescuer, _, cat, thread = await _scene(db)
    client = await logged_in(make_client, outbox, rescuer)
    cat_id, thread_id = cat.id, thread.id

    assert (await client.delete("/api/me")).status_code == 204

    db.expire_all()
    kept_cat = await db.get(Cat, cat_id)
    assert kept_cat is not None and kept_cat.rescuer_id is None  # admins reassign it
    answers = (
        (await db.execute(select(Message).where(Message.thread_id == thread_id))).scalars().all()
    )
    assert len(answers) == 2
    assert {m.author_id is None for m in answers} == {False, True}


async def test_admins_and_the_operator_cannot_delete_themselves(
    db: AsyncSession, make_client: Clients, outbox: list[Email]
) -> None:
    for email, role in (("admin@example.com", Role.ADMIN), ("op@example.com", Role.OPERATOR)):
        user = await make_user(db, email, role)
        client = await logged_in(make_client, outbox, user)

        assert (await client.delete("/api/me")).status_code == 404
        assert (await client.get("/api/auth/me")).status_code == 200
