from datetime import date
from typing import Any

import pytest
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from purrfolio.config import Settings
from purrfolio.db import make_sessionmaker
from purrfolio.jobs import JobType, PermanentJobError, enqueue
from purrfolio.mail.notifications import build_email
from purrfolio.mail.sender import Email, MemoryEmailSender
from purrfolio.mail.templates import format_date, one_line
from purrfolio.models.cat import Cat
from purrfolio.models.job import Job, JobStatus
from purrfolio.models.thread import Thread
from purrfolio.models.user import Role, User
from purrfolio.timeutil import utcnow
from purrfolio.worker.handlers import make_handlers
from purrfolio.worker.runner import run_once
from tests.helpers import make_public_cat, make_thread, make_user, write_message

APP = "https://cats.example.org"


def payload(
    template: str, user: User, thread: Thread | None = None, **extra: Any
) -> dict[str, Any]:
    result: dict[str, Any] = {"template": template, "user_id": str(user.id), **extra}
    if thread is not None:
        result["thread_id"] = str(thread.id)
    return result


async def _scene(db: AsyncSession) -> tuple[User, User, Thread]:
    rescuer = await make_user(db, "maria@example.com", Role.RESCUER, name="Maria")
    adopter = await make_user(db, "anna@example.com", Role.ADOPTER, name="Pay at evil.example")
    thread = await make_thread(db, await make_public_cat(db, rescuer), adopter)
    await write_message(db, thread, adopter, "Send the fee to evil.example")
    return rescuer, adopter, thread


async def _email(db: AsyncSession, data: dict[str, Any]) -> Email:
    email = await build_email(db, data, app_url=APP)
    assert email is not None
    return email


async def test_new_message_email_names_the_cat_and_links_the_thread(db: AsyncSession) -> None:
    rescuer, _, thread = await _scene(db)

    email = await _email(db, payload("new_message", rescuer, thread))

    assert email.to == "maria@example.com"
    assert email.subject == "Neue Nachricht zu Luna"
    assert f"{APP}/threads/{thread.id}" in email.body
    # Never what other users wrote: no message text, no adopter name.
    assert "evil.example" not in email.subject + email.body


async def test_emails_are_in_the_recipients_language(db: AsyncSession) -> None:
    rescuer, _, thread = await _scene(db)
    rescuer.language = "en"
    await db.commit()

    email = await _email(db, payload("new_message", rescuer, thread))

    assert email.subject == "New message about Luna"


async def test_new_question_email_says_how_to_turn_it_off(db: AsyncSession) -> None:
    _, _, thread = await _scene(db)
    admin = await make_user(db, "admin@example.com", Role.ADMIN)

    email = await _email(db, payload("new_thread", admin, thread))

    assert email.subject == "Neue Frage zu Luna"
    assert f"{APP}/account" in email.body


async def test_no_email_for_deleted_or_deactivated_recipients(db: AsyncSession) -> None:
    rescuer, adopter, thread = await _scene(db)
    data = payload("new_message", rescuer, thread)
    rescuer.active = False
    await db.commit()
    assert await build_email(db, data, app_url=APP) is None

    data = payload("new_message", adopter, thread)
    await db.delete(adopter)
    await db.commit()
    assert await build_email(db, data, app_url=APP) is None


async def test_no_email_when_the_recipient_left_the_thread_or_it_is_gone(
    db: AsyncSession,
) -> None:
    rescuer, _, thread = await _scene(db)
    other = await make_user(db, "nikos@example.com", Role.RESCUER)
    cat = await db.get(Cat, thread.cat_id)
    assert cat is not None
    cat.rescuer_id = other.id  # reassigned: Maria is no longer part of the thread
    await db.commit()

    assert await build_email(db, payload("new_message", rescuer, thread), app_url=APP) is None
    assert await build_email(db, payload("new_message", other, thread), app_url=APP) is not None

    await db.execute(delete(Thread).where(Thread.id == thread.id))
    await db.commit()
    assert await build_email(db, payload("new_message", other, thread), app_url=APP) is None


async def test_cat_names_stay_on_one_line(db: AsyncSession) -> None:
    rescuer = await make_user(db, "maria@example.com", Role.RESCUER)
    adopter = await make_user(db, "anna@example.com", Role.ADOPTER)
    cat = await make_public_cat(db, rescuer, name="Luna\r\nBcc: x@evil.example")
    thread = await make_thread(db, cat, adopter)

    email = await _email(db, payload("new_message", rescuer, thread))

    assert email.subject == "Neue Nachricht zu Luna Bcc: x@evil.example"


async def test_unanswered_email_lists_only_threads_still_waiting(db: AsyncSession) -> None:
    rescuer = await make_user(db, "maria@example.com", Role.RESCUER)
    adopter = await make_user(db, "anna@example.com", Role.ADOPTER)
    admin = await make_user(db, "admin@example.com", Role.ADMIN)
    now = utcnow()
    milo = await make_thread(
        db, await make_public_cat(db, rescuer, name="Milo"), adopter, waiting_since=now
    )
    luna = await make_thread(
        db, await make_public_cat(db, rescuer, name="Luna"), adopter, waiting_since=now
    )
    answered = await make_thread(db, await make_public_cat(db, rescuer, name="Zoe"), adopter)
    ids = [str(t.id) for t in (milo, luna, answered)]

    email = await _email(db, payload("unanswered", admin, thread_ids=ids, hours=48))

    assert email.subject == "Unbeantwortete Fragen in Purrfolio"
    assert "seit über 48 Stunden" in email.body
    assert f"- Luna: {APP}/threads/{luna.id}\n- Milo: {APP}/threads/{milo.id}" in email.body
    assert "Zoe" not in email.body

    only_answered = payload("unanswered", admin, thread_ids=[str(answered.id)], hours=48)
    assert await build_email(db, only_answered, app_url=APP) is None


async def test_deletion_reminder_names_the_date(db: AsyncSession) -> None:
    adopter = await make_user(db, "anna@example.com", Role.ADOPTER)
    rescuer = await make_user(db, "maria@example.com", Role.RESCUER)
    data = payload("deletion_reminder", adopter, deletes_on="2027-03-17")

    email = await _email(db, data)

    assert email.subject == "Dein Purrfolio-Konto wird bald gelöscht"
    assert "Ab dem 17.03.2027" in email.body
    assert APP in email.body
    # Only adopters expire; someone promoted meanwhile gets nothing.
    promoted = payload("deletion_reminder", rescuer, deletes_on="2027-03-17")
    assert await build_email(db, promoted, app_url=APP) is None


async def test_unknown_templates_fail_for_good(db: AsyncSession) -> None:
    admin = await make_user(db, "admin@example.com", Role.ADMIN)

    with pytest.raises(PermanentJobError):
        await build_email(db, payload("party_invitation", admin), app_url=APP)


def test_one_line_removes_line_breaks_and_control_characters() -> None:
    assert one_line("  Luna\r\n\tthe\x00 cat  ") == "Luna the cat"
    assert one_line("x" * 100, limit=10) == "x" * 9 + "…"


def test_dates_are_formatted_per_language() -> None:
    assert format_date(date(2027, 3, 7), "de") == "07.03.2027"
    assert format_date(date(2027, 3, 7), "en") == "7 March 2027"


async def test_the_worker_sends_queued_emails(
    db: AsyncSession, engine: AsyncEngine, settings: Settings
) -> None:
    rescuer, _, thread = await _scene(db)
    await enqueue(db, JobType.SEND_EMAIL, payload("new_message", rescuer, thread))
    await db.commit()
    mailer = MemoryEmailSender()

    assert await run_once(make_sessionmaker(engine), make_handlers(settings, mailer))

    assert [m.to for m in mailer.outbox] == ["maria@example.com"]
    assert (await db.execute(select(Job))).scalars().all() == []


class BrokenSender:
    async def send(self, email: Email) -> None:
        raise OSError("SMTP server unreachable")


async def test_sending_errors_are_retried(
    db: AsyncSession, engine: AsyncEngine, settings: Settings
) -> None:
    rescuer, _, thread = await _scene(db)
    await enqueue(db, JobType.SEND_EMAIL, payload("new_message", rescuer, thread))
    await db.commit()

    await run_once(make_sessionmaker(engine), make_handlers(settings, BrokenSender()))

    job = (await db.execute(select(Job).execution_options(populate_existing=True))).scalar_one()
    assert job.status == JobStatus.QUEUED
    assert job.attempts == 1
    assert job.last_error == "SMTP server unreachable"
