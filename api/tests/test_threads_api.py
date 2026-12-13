import uuid
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.mail.sender import Email
from purrfolio.models.cat import Cat, Drawing
from purrfolio.models.media import MediaStatus
from purrfolio.models.thread import MAX_MESSAGE_LENGTH, Thread
from purrfolio.models.user import Role, User
from purrfolio.threads import routes as thread_routes
from purrfolio.threads import service as thread_service
from purrfolio.timeutil import utcnow
from tests.helpers import (
    add_media,
    logged_in,
    login_as,
    make_cat,
    make_public_cat,
    make_thread,
    make_user,
    write_message,
)

Clients = Callable[..., AsyncClient]


@dataclass
class Scene:
    rescuer: User
    other_rescuer: User
    admin: User
    adopter: User
    other_adopter: User
    cat: Cat


@pytest.fixture
async def scene(db: AsyncSession) -> Scene:
    rescuer = await make_user(db, "maria@example.com", Role.RESCUER, name="Maria")
    return Scene(
        rescuer=rescuer,
        other_rescuer=await make_user(db, "nikos@example.com", Role.RESCUER, name="Nikos"),
        admin=await make_user(db, "admin@example.com", Role.ADMIN, name="Eleni"),
        adopter=await make_user(db, "anna@example.com", Role.ADOPTER, name="Anna"),
        other_adopter=await make_user(db, "ben@example.com", Role.ADOPTER, name="Ben"),
        cat=await make_public_cat(db, rescuer),
    )


async def _ask(
    client: AsyncClient, cat: Cat, body: str = "Is she good with dogs?"
) -> dict[str, Any]:
    r = await client.post(f"/api/cats/{cat.id}/questions", json={"body": body})
    assert r.status_code == 201, r.text
    result: dict[str, Any] = r.json()
    return result


async def _thread(db: AsyncSession, thread_id: str) -> Thread:
    thread = await db.get(Thread, uuid.UUID(thread_id), populate_existing=True)
    assert thread is not None
    return thread


async def test_adopter_asks_about_a_public_cat(
    db: AsyncSession, scene: Scene, make_client: Clients, outbox: list[Email]
) -> None:
    anna = await logged_in(make_client, outbox, scene.adopter)

    thread = await _ask(anna, scene.cat, "  Is she good with dogs?  ")

    assert thread["cat_id"] == str(scene.cat.id)
    assert thread["cat_name"] == "Luna"
    assert thread["adopter"] is None  # the adopter doesn't need their own contact details
    assert thread["waiting_since"] is not None
    assert [(m["body"], m["mine"], m["author"]) for m in thread["messages"]] == [
        ("Is she good with dogs?", True, {"name": "Anna", "role": "adopter"})
    ]


async def test_asking_again_continues_the_same_thread(
    db: AsyncSession, scene: Scene, make_client: Clients, outbox: list[Email]
) -> None:
    anna = await logged_in(make_client, outbox, scene.adopter)

    first = await _ask(anna, scene.cat)
    second = await _ask(anna, scene.cat, "And with kids?")

    assert second["id"] == first["id"]
    assert [m["body"] for m in second["messages"]] == ["Is she good with dogs?", "And with kids?"]
    assert (await db.execute(select(func.count()).select_from(Thread))).scalar_one() == 1


async def test_hidden_and_missing_cats_cannot_be_asked_about(
    db: AsyncSession, scene: Scene, make_client: Clients, outbox: list[Email]
) -> None:
    anna = await logged_in(make_client, outbox, scene.adopter)
    draft = await make_cat(db, scene.rescuer, name="Draft")

    for cat_id in (draft.id, uuid.uuid4()):
        r = await anna.post(f"/api/cats/{cat_id}/questions", json={"body": "Hello?"})
        assert r.status_code == 404


async def test_only_adopters_ask_questions(
    scene: Scene, make_client: Clients, outbox: list[Email]
) -> None:
    maria = await logged_in(make_client, outbox, scene.rescuer)
    anonymous = make_client()
    url = f"/api/cats/{scene.cat.id}/questions"

    assert (await maria.post(url, json={"body": "Hi"})).status_code == 404
    assert (await anonymous.post(url, json={"body": "Hi"})).status_code == 401


async def test_adopter_needs_a_name_before_asking(
    scene: Scene, make_client: Clients, outbox: list[Email]
) -> None:
    newcomer = make_client()
    await login_as(newcomer, outbox, "new@example.com")  # becomes an adopter without a name

    r = await newcomer.post(f"/api/cats/{scene.cat.id}/questions", json={"body": "Hi"})

    assert r.status_code == 422
    assert r.json() == {"detail": "Please add your name before asking a question"}


async def test_rescuer_sees_questions_about_own_cats_with_contact_details(
    scene: Scene, make_client: Clients, outbox: list[Email]
) -> None:
    anna = await logged_in(make_client, outbox, scene.adopter)
    maria = await logged_in(make_client, outbox, scene.rescuer)
    nikos = await logged_in(make_client, outbox, scene.other_rescuer)
    thread = await _ask(anna, scene.cat)

    listed = (await maria.get("/api/threads")).json()
    detail = (await maria.get(f"/api/threads/{thread['id']}")).json()

    assert [t["id"] for t in listed] == [thread["id"]]
    assert listed[0]["adopter"] == {
        "id": str(scene.adopter.id),
        "name": "Anna",
        "email": "anna@example.com",
    }
    assert detail["messages"][0]["mine"] is False
    assert (await nikos.get("/api/threads")).json() == []
    assert (await nikos.get(f"/api/threads/{thread['id']}")).status_code == 404


async def test_admin_sees_every_thread(
    db: AsyncSession, scene: Scene, make_client: Clients, outbox: list[Email]
) -> None:
    other_cat = await make_public_cat(db, scene.other_rescuer, name="Milo")
    await make_thread(db, scene.cat, scene.adopter)
    await make_thread(db, other_cat, scene.other_adopter)
    eleni = await logged_in(make_client, outbox, scene.admin)

    listed = (await eleni.get("/api/threads")).json()

    assert sorted(t["cat_name"] for t in listed) == ["Luna", "Milo"]


async def test_adopters_see_only_their_own_threads(
    scene: Scene, make_client: Clients, outbox: list[Email]
) -> None:
    anna = await logged_in(make_client, outbox, scene.adopter)
    ben = await logged_in(make_client, outbox, scene.other_adopter)
    thread = await _ask(anna, scene.cat)
    url = f"/api/threads/{thread['id']}"

    assert (await ben.get("/api/threads")).json() == []
    assert (await ben.get(url)).status_code == 404
    assert (await ben.post(f"{url}/messages", json={"body": "Me too!"})).status_code == 404


async def test_answers_end_the_wait_and_new_questions_start_it(
    db: AsyncSession, scene: Scene, make_client: Clients, outbox: list[Email]
) -> None:
    anna = await logged_in(make_client, outbox, scene.adopter)
    maria = await logged_in(make_client, outbox, scene.rescuer)
    eleni = await logged_in(make_client, outbox, scene.admin)
    thread = await _ask(anna, scene.cat)
    url = f"/api/threads/{thread['id']}/messages"
    first_wait = (await _thread(db, thread["id"])).waiting_since
    assert first_wait is not None

    r = await maria.post(url, json={"body": "Yes, she loves dogs."})
    assert r.status_code == 201
    assert r.json()["waiting_since"] is None
    assert r.json()["messages"][-1]["author"] == {"name": "Maria", "role": "rescuer"}
    assert r.json()["messages"][-1]["mine"] is True

    await anna.post(url, json={"body": "Great! Can I visit?"})
    second_wait = (await _thread(db, thread["id"])).waiting_since
    assert second_wait is not None and second_wait > first_wait

    await anna.post(url, json={"body": "Any day works."})
    assert (await _thread(db, thread["id"])).waiting_since == second_wait  # still the same wait

    r = await eleni.post(url, json={"body": "Saturday?"})
    assert r.json()["messages"][-1]["author"] == {"name": "Eleni", "role": "team"}
    assert (await _thread(db, thread["id"])).waiting_since is None


async def test_threads_filter_by_cat_and_waiting(
    db: AsyncSession, scene: Scene, make_client: Clients, outbox: list[Email]
) -> None:
    milo = await make_public_cat(db, scene.rescuer, name="Milo")
    waiting = await make_thread(db, scene.cat, scene.adopter, waiting_since=utcnow())
    answered = await make_thread(db, milo, scene.adopter)
    maria = await logged_in(make_client, outbox, scene.rescuer)

    async def ids(query: str) -> list[str]:
        return [t["id"] for t in (await maria.get(f"/api/threads{query}")).json()]

    assert await ids("?waiting=true") == [str(waiting.id)]
    assert await ids("?waiting=false") == [str(answered.id)]
    assert await ids(f"?cat_id={milo.id}") == [str(answered.id)]


@pytest.mark.parametrize(
    "body", [{"body": "   "}, {"body": "x" * (MAX_MESSAGE_LENGTH + 1)}, {"body": "Hi", "x": 1}]
)
async def test_messages_are_validated(
    scene: Scene, make_client: Clients, outbox: list[Email], body: dict[str, Any]
) -> None:
    anna = await logged_in(make_client, outbox, scene.adopter)

    r = await anna.post(f"/api/cats/{scene.cat.id}/questions", json=body)

    assert r.status_code == 422


async def test_too_many_messages_are_refused(
    scene: Scene, make_client: Clients, outbox: list[Email], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(thread_routes, "MESSAGES_PER_HOUR", 2)
    anna = await logged_in(make_client, outbox, scene.adopter)
    thread = await _ask(anna, scene.cat)

    r1 = await anna.post(f"/api/threads/{thread['id']}/messages", json={"body": "Two"})
    r2 = await anna.post(f"/api/threads/{thread['id']}/messages", json={"body": "Three"})

    assert r1.status_code == 201
    assert r2.status_code == 429


async def test_messages_of_deleted_accounts_have_no_author(
    db: AsyncSession, scene: Scene, make_client: Clients, outbox: list[Email]
) -> None:
    thread = await make_thread(db, scene.cat, scene.adopter)
    await write_message(db, thread, None, "An old answer")
    anna = await logged_in(make_client, outbox, scene.adopter)

    message = (await anna.get(f"/api/threads/{thread.id}")).json()["messages"][0]

    assert message["author"] == {"name": None, "role": None}
    assert message["mine"] is False


async def test_reassigning_a_cat_moves_its_threads_to_the_new_rescuer(
    db: AsyncSession, scene: Scene, make_client: Clients, outbox: list[Email]
) -> None:
    thread = await make_thread(db, scene.cat, scene.adopter)
    scene.cat.rescuer_id = scene.other_rescuer.id
    await db.commit()
    maria = await logged_in(make_client, outbox, scene.rescuer)
    nikos = await logged_in(make_client, outbox, scene.other_rescuer)

    assert (await maria.get(f"/api/threads/{thread.id}")).status_code == 404
    assert (await nikos.get(f"/api/threads/{thread.id}")).status_code == 200


async def test_a_thread_continues_after_the_cat_is_archived(
    db: AsyncSession, scene: Scene, make_client: Clients, outbox: list[Email]
) -> None:
    anna = await logged_in(make_client, outbox, scene.adopter)
    thread = await _ask(anna, scene.cat)
    scene.cat.archived_at = utcnow()
    await db.commit()

    again = await _ask(anna, scene.cat, "Did she find a home?")
    r = await anna.post(f"/api/threads/{thread['id']}/messages", json={"body": "Thanks!"})

    assert again["id"] == thread["id"]
    assert r.status_code == 201


async def test_the_list_shows_the_newest_message_and_what_is_unread(
    scene: Scene, make_client: Clients, outbox: list[Email]
) -> None:
    anna = await logged_in(make_client, outbox, scene.adopter)
    maria = await logged_in(make_client, outbox, scene.rescuer)
    thread = await _ask(anna, scene.cat, "Is she   good\nwith dogs?")
    url = f"/api/threads/{thread['id']}"

    (asked,) = (await anna.get("/api/threads")).json()
    (incoming,) = (await maria.get("/api/threads")).json()
    assert asked["last_message"] == {
        "author": {"name": "Anna", "role": "adopter"},
        "mine": True,
        "body": "Is she good with dogs?",
    }
    assert asked["unread"] is False
    assert incoming["last_message"]["mine"] is False
    assert incoming["unread"] is True

    await maria.get(url)
    assert (await maria.get("/api/threads")).json()[0]["unread"] is False

    r = await maria.post(f"{url}/messages", json={"body": "Yes, she loves them."})
    assert r.status_code == 201
    (answered,) = (await anna.get("/api/threads")).json()
    assert answered["unread"] is True
    assert answered["last_message"]["author"] == {"name": "Maria", "role": "rescuer"}
    assert (await maria.get("/api/threads")).json()[0]["unread"] is False

    await anna.get(url)
    assert (await anna.get("/api/threads")).json()[0]["unread"] is False


async def test_reading_is_per_person(
    db: AsyncSession, scene: Scene, make_client: Clients, outbox: list[Email]
) -> None:
    anna = await logged_in(make_client, outbox, scene.adopter)
    maria = await logged_in(make_client, outbox, scene.rescuer)
    eleni = await logged_in(make_client, outbox, scene.admin)
    thread = await _ask(anna, scene.cat)

    await eleni.get(f"/api/threads/{thread['id']}")

    assert (await eleni.get("/api/threads")).json()[0]["unread"] is False
    assert (await maria.get("/api/threads")).json()[0]["unread"] is True


async def test_long_messages_are_shortened_in_the_list(
    scene: Scene, make_client: Clients, outbox: list[Email]
) -> None:
    anna = await logged_in(make_client, outbox, scene.adopter)
    await _ask(anna, scene.cat, "word " * 100)

    (listed,) = (await anna.get("/api/threads")).json()

    preview = listed["last_message"]["body"]
    assert len(preview) <= thread_service.PREVIEW_LENGTH
    assert preview.endswith("…")
    assert not preview.endswith(" …")


async def test_the_list_shows_the_cat_photo_or_drawing(
    db: AsyncSession, scene: Scene, make_client: Clients, outbox: list[Email]
) -> None:
    drawn = await make_cat(db, scene.rescuer, name="Milo", drawing=Drawing.GINGER)
    await add_media(db, scene.cat, status=MediaStatus.READY, file_key="k1", position=0)
    await make_thread(db, drawn, scene.adopter)
    anna = await logged_in(make_client, outbox, scene.adopter)
    await _ask(anna, scene.cat)

    listed = {t["cat_name"]: t for t in (await anna.get("/api/threads")).json()}

    assert listed["Luna"]["cat_thumb_url"] == "/media/k1-thumb.webp"
    assert listed["Luna"]["cat_drawing"] is None
    assert listed["Milo"]["cat_thumb_url"] is None
    assert listed["Milo"]["cat_drawing"] == "ginger"
    assert listed["Milo"]["last_message"] is None
