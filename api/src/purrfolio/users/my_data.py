"""Spec, privacy: "Download my data" (JSON). Everything stored about the user: the
account, their own threads, messages they wrote elsewhere, their cats and their
audit entries. Other people's contact details are not part of it."""

from datetime import datetime
from typing import Any

from fastapi.encoders import jsonable_encoder
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.models.audit import AuditLog
from purrfolio.models.cat import Cat
from purrfolio.models.thread import Message, Thread
from purrfolio.models.user import User
from purrfolio.settings_store import get_value
from purrfolio.threads.service import thread_detail
from purrfolio.users.retention import adopter_expiry


async def my_data(db: AsyncSession, user: User, *, now: datetime) -> dict[str, Any]:
    retention: int = await get_value(db, "adopter_retention_days")
    account = {
        "email": user.email,
        "name": user.name,
        "role": user.role,
        "language": user.language,
        "notify_mode": user.notify_mode,
        "created_at": user.created_at,
        "last_active_at": user.last_active_at,
        "expires_at": adopter_expiry(user, retention),
    }

    own = await db.execute(
        select(Thread).where(Thread.adopter_id == user.id).order_by(Thread.created_at)
    )
    threads = [(await thread_detail(db, thread, user)).model_dump() for thread in own.scalars()]

    written = await db.execute(
        select(Cat.name, Message.body, Message.created_at)
        .join(Thread, Thread.id == Message.thread_id)
        .join(Cat, Cat.id == Thread.cat_id)
        .where(Message.author_id == user.id, Thread.adopter_id != user.id)
        .order_by(Message.created_at)
    )
    messages = [
        {"cat_name": cat_name, "body": body, "created_at": created_at}
        for cat_name, body, created_at in written
    ]

    rescued = await db.execute(
        select(Cat.id, Cat.name, Cat.status, Cat.created_at)
        .where(Cat.rescuer_id == user.id)
        .order_by(Cat.created_at)
    )
    cats = [
        {"id": cat_id, "name": name, "status": status, "created_at": created_at}
        for cat_id, name, status, created_at in rescued
    ]

    entries = await db.execute(
        select(AuditLog).where(AuditLog.actor_id == user.id).order_by(AuditLog.created_at)
    )
    audit = [
        {
            "entity": entry.entity,
            "entity_id": entry.entity_id,
            "action": entry.action,
            "changes": entry.changes,
            "created_at": entry.created_at,
        }
        for entry in entries.scalars()
    ]

    result: dict[str, Any] = jsonable_encoder(
        {
            "exported_at": now,
            "account": account,
            "threads": threads,
            "messages_in_other_threads": messages,
            "cats": cats,
            "audit_entries": audit,
        }
    )
    return result
