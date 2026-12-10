from collections.abc import Callable
from dataclasses import dataclass
from datetime import timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from purrfolio.config import Settings
from purrfolio.db import make_sessionmaker
from purrfolio.jobs import JobType
from purrfolio.mail.sender import Email, MemoryEmailSender
from purrfolio.models.cat import Cat
from purrfolio.models.job import Job
from purrfolio.models.user import NotifyMode, Role, User
from purrfolio.timeutil import utcnow
from purrfolio.worker.handlers import make_handlers
from purrfolio.worker.runner import run_once
from tests.helpers import logged_in, make_public_cat, make_user

Clients = Callable[..., AsyncClient]


@dataclass
class Scene:
    rescuer: User
    adopter: User
    operator: User
    admin: User  # wants all thread emails (the default)
    cat: Cat


@pytest.fixture
async def scene(db: AsyncSession) -> Scene:
    rescuer = await make_user(db, "maria@example.com", Role.RESCUER, name="Maria")
    quiet = await make_user(db, "quiet@example.com", Role.ADMIN)
    off = await make_user(db, "off@example.com", Role.ADMIN)
    quiet.notify_mode = NotifyMode.UNANSWERED
    off.notify_mode = NotifyMode.OFF
    await make_user(db, "former@example.com", Role.ADMIN, active=False)
    await db.commit()
    return Scene(
        rescuer=rescuer,
        adopter=await make_user(db, "anna@example.com", Role.ADOPTER, name="Anna"),
        operator=await make_user(db, "operator@example.com", Role.OPERATOR),
        admin=await make_user(db, "admin@example.com", Role.ADMIN),
        cat=await make_public_cat(db, rescuer),
    )


async def _email_jobs(db: AsyncSession) -> list[tuple[str, str]]:
    jobs = await db.execute(select(Job).where(Job.type == JobType.SEND_EMAIL.value))
    return sorted((j.payload["template"], j.payload["user_id"]) for j in jobs.scalars())


def _expect(*entries: tuple[str, User]) -> list[tuple[str, str]]:
    return sorted((template, str(user.id)) for template, user in entries)


async def _ask(client: AsyncClient, cat: Cat, body: str = "Is she good with dogs?") -> str:
    r = await client.post(f"/api/cats/{cat.id}/questions", json={"body": body})
    assert r.status_code == 201, r.text
    thread_id: str = r.json()["id"]
    return thread_id


async def test_a_new_question_goes_to_the_rescuer_and_the_admins_who_want_it(
    db: AsyncSession, scene: Scene, make_client: Clients, outbox: list[Email]
) -> None:
    anna = await logged_in(make_client, outbox, scene.adopter)

    await _ask(anna, scene.cat)

    assert await _email_jobs(db) == _expect(
        ("new_message", scene.rescuer),
        ("new_thread", scene.admin),
        ("new_thread", scene.operator),
    )
    jobs = (await db.execute(select(Job))).scalars().all()
    assert all(job.run_at > utcnow() + timedelta(minutes=1) for job in jobs)  # waits a bit


async def test_more_messages_while_an_email_waits_add_no_email(
    db: AsyncSession, scene: Scene, make_client: Clients, outbox: list[Email]
) -> None:
    anna = await logged_in(make_client, outbox, scene.adopter)

    thread_id = await _ask(anna, scene.cat)
    await _ask(anna, scene.cat, "And with kids?")
    await anna.post(f"/api/threads/{thread_id}/messages", json={"body": "Hello?"})

    assert await _email_jobs(db) == _expect(
        ("new_message", scene.rescuer),
        ("new_thread", scene.admin),
        ("new_thread", scene.operator),
    )


async def test_answers_go_to_the_adopter(
    db: AsyncSession, scene: Scene, make_client: Clients, outbox: list[Email]
) -> None:
    anna = await logged_in(make_client, outbox, scene.adopter)
    maria = await logged_in(make_client, outbox, scene.rescuer)
    admin = await logged_in(make_client, outbox, scene.admin)
    thread_id = await _ask(anna, scene.cat)

    await maria.post(f"/api/threads/{thread_id}/messages", json={"body": "Yes!"})
    await admin.post(f"/api/threads/{thread_id}/messages", json={"body": "Visit us!"})

    assert ("new_message", str(scene.adopter.id)) in await _email_jobs(db)
    assert len(await _email_jobs(db)) == 4  # the admin's answer joined the waiting email


async def test_questions_about_cats_without_a_rescuer_go_to_admins_only(
    db: AsyncSession, scene: Scene, make_client: Clients, outbox: list[Email]
) -> None:
    orphan = await make_public_cat(db, None, name="Milo")
    anna = await logged_in(make_client, outbox, scene.adopter)

    await _ask(anna, orphan)

    assert await _email_jobs(db) == _expect(
        ("new_thread", scene.admin), ("new_thread", scene.operator)
    )


async def test_an_admin_who_rescues_the_cat_gets_one_email(
    db: AsyncSession, scene: Scene, make_client: Clients, outbox: list[Email]
) -> None:
    own = await make_public_cat(db, scene.admin, name="Milo")
    anna = await logged_in(make_client, outbox, scene.adopter)

    await _ask(anna, own)

    assert await _email_jobs(db) == _expect(
        ("new_message", scene.admin), ("new_thread", scene.operator)
    )


async def test_a_burst_of_questions_sends_one_email_each(
    db: AsyncSession,
    engine: AsyncEngine,
    settings: Settings,
    scene: Scene,
    make_client: Clients,
    outbox: list[Email],
) -> None:
    anna = await logged_in(make_client, outbox, scene.adopter)
    for body in ("Is she good with dogs?", "And with kids?", "Can I visit?"):
        await _ask(anna, scene.cat, body)
    mailer = MemoryEmailSender()
    later = utcnow() + timedelta(minutes=3)

    while await run_once(
        make_sessionmaker(engine), make_handlers(settings, mailer), now=lambda: later
    ):
        pass

    assert sorted(m.to for m in mailer.outbox) == [
        "admin@example.com",
        "maria@example.com",
        "operator@example.com",
    ]
    to_maria = next(m for m in mailer.outbox if m.to == "maria@example.com")
    assert to_maria.subject == "Neue Nachricht zu Luna"
