"""Turns a send_email job's payload into an Email, at send time.

Payloads hold only ids. The email is rendered for the recipient as they are when it
is sent: in their current language, and not at all if they were deleted, deactivated
or are no longer part of the thread."""

import uuid
from datetime import date
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.jobs import PermanentJobError
from purrfolio.mail.sender import Email
from purrfolio.mail.templates import (
    DELETION_REMINDER,
    NEW_MESSAGE,
    NEW_THREAD,
    TRANSLATION_CAP,
    UNANSWERED,
    Template,
    format_date,
    format_month,
    one_line,
    render,
)
from purrfolio.models.cat import Cat
from purrfolio.models.thread import Thread
from purrfolio.models.user import Role, User
from purrfolio.policy import Action, ThreadParticipants, can

UNNAMED_CAT = {"de": "eine Katze", "en": "a cat"}


def thread_link(app_url: str, thread_id: uuid.UUID) -> str:
    return f"{app_url.rstrip('/')}/threads/{thread_id}"


def account_link(app_url: str) -> str:
    return f"{app_url.rstrip('/')}/account"


def _cat_name(name: str | None, language: str) -> str:
    cleaned = one_line(name) if name else ""
    return cleaned or UNNAMED_CAT.get(language, UNNAMED_CAT["de"])


async def _thread_email(
    db: AsyncSession, user: User, payload: dict[str, Any], template: Template, app_url: str
) -> tuple[str, str] | None:
    row = (
        await db.execute(
            select(Thread, Cat.name, Cat.rescuer_id)
            .join(Cat, Cat.id == Thread.cat_id)
            .where(Thread.id == uuid.UUID(str(payload["thread_id"])))
        )
    ).one_or_none()
    if row is None:
        return None
    thread, cat_name, rescuer_id = row
    if not can(user, Action.VIEW_THREAD, ThreadParticipants(thread.adopter_id, rescuer_id)):
        return None  # e.g. the cat was reassigned to another rescuer meanwhile
    return render(
        template,
        user.language,
        cat=_cat_name(cat_name, user.language),
        link=thread_link(app_url, thread.id),
        account_link=account_link(app_url),
    )


async def _unanswered_email(
    db: AsyncSession, user: User, payload: dict[str, Any], app_url: str
) -> tuple[str, str] | None:
    ids = [uuid.UUID(str(thread_id)) for thread_id in payload["thread_ids"]]
    rows = await db.execute(
        select(Thread.id, Cat.name)
        .join(Cat, Cat.id == Thread.cat_id)
        .where(Thread.id.in_(ids), Thread.waiting_since.is_not(None))
    )
    items = sorted(
        (_cat_name(name, user.language), thread_link(app_url, thread_id))
        for thread_id, name in rows
    )
    if not items:
        return None  # all answered meanwhile
    return render(
        UNANSWERED,
        user.language,
        hours=payload["hours"],
        items="\n".join(f"- {cat}: {link}" for cat, link in items),
        account_link=account_link(app_url),
    )


def _deletion_email(user: User, payload: dict[str, Any], app_url: str) -> tuple[str, str] | None:
    if user.role != Role.ADOPTER:
        return None
    day = date.fromisoformat(str(payload["deletes_on"]))
    return render(
        DELETION_REMINDER, user.language, date=format_date(day, user.language), link=app_url
    )


def _translation_cap_email(user: User, payload: dict[str, Any], app_url: str) -> tuple[str, str]:
    year, month = (int(part) for part in str(payload["month"]).split("-"))
    return render(
        TRANSLATION_CAP,
        user.language,
        month=format_month(year, month, user.language),
        link=f"{app_url.rstrip('/')}/admin/settings",
    )


async def build_email(db: AsyncSession, payload: dict[str, Any], *, app_url: str) -> Email | None:
    """The email a job payload stands for, or None when there is nothing to send any
    more. Raises PermanentJobError for a payload that can never work."""
    template = payload.get("template")
    user = await db.get(User, uuid.UUID(str(payload["user_id"])))
    if user is None or not user.active:
        return None
    rendered: tuple[str, str] | None
    match template:
        case "new_message":
            rendered = await _thread_email(db, user, payload, NEW_MESSAGE, app_url)
        case "new_thread":
            rendered = await _thread_email(db, user, payload, NEW_THREAD, app_url)
        case "unanswered":
            rendered = await _unanswered_email(db, user, payload, app_url)
        case "deletion_reminder":
            rendered = _deletion_email(user, payload, app_url)
        case "translation_cap":
            rendered = _translation_cap_email(user, payload, app_url)
        case _:
            raise PermanentJobError(f"Unknown email template {template!r}")
    if rendered is None:
        return None
    subject, body = rendered
    return Email(to=user.email, subject=subject, body=body)
