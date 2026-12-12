import uuid
from collections.abc import Iterable, Sequence
from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Query
from pydantic import BaseModel
from sqlalchemy import select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.deps import CurrentUser, Db
from purrfolio.errors import not_found
from purrfolio.models.audit import AuditLog
from purrfolio.models.cat import Cat
from purrfolio.models.user import User
from purrfolio.policy import Action, can

router = APIRouter(prefix="/api/audit-log", tags=["audit"])


async def record_audit(
    db: AsyncSession,
    *,
    actor: User | None,
    entity: str,
    entity_id: str | uuid.UUID,
    action: str,
    changes: dict[str, Any] | None = None,
) -> None:
    """Add an audit entry to the current transaction. The caller commits,
    so the entry is written together with the change it describes."""
    db.add(
        AuditLog(
            actor_id=actor.id if actor else None,
            entity=entity,
            entity_id=str(entity_id),
            action=action,
            changes=changes or {},
        )
    )


class AuditOut(BaseModel):
    id: uuid.UUID
    actor_id: uuid.UUID | None
    actor_name: str | None
    entity: str
    entity_id: str
    entity_name: str | None
    # Whether this person or cat is still there. A cat may have no name.
    entity_exists: bool
    action: str
    changes: dict[str, Any]
    created_at: datetime


def _ids(values: Iterable[object]) -> set[uuid.UUID]:
    found = set()
    for value in values:
        try:
            found.add(uuid.UUID(str(value)))
        except ValueError:
            continue
    return found


async def _with_names(db: AsyncSession, entries: Sequence[AuditLog]) -> list[AuditOut]:
    """The log stores ids only. Names are looked up when it is read, so that it
    forgets them together with the account."""
    people: set[uuid.UUID] = _ids(
        value
        for entry in entries
        for value in (
            entry.actor_id,
            entry.entity_id if entry.entity == "user" else None,
            *entry.changes.get("rescuer_id", []),
        )
    )
    cats = _ids(entry.entity_id for entry in entries if entry.entity == "cat")
    names: dict[str, str | None] = {}
    if people:
        rows = await db.execute(select(User.id, User.name, User.email).where(User.id.in_(people)))
        names |= {str(id_): name or email for id_, name, email in rows}
    if cats:
        cat_rows = await db.execute(select(Cat.id, Cat.name).where(Cat.id.in_(cats)))
        names |= {str(id_): name for id_, name in cat_rows}

    def changes_of(entry: AuditLog) -> dict[str, Any]:
        if "rescuer_id" not in entry.changes:
            return entry.changes
        return {**entry.changes, "rescuer_id": [names.get(i) for i in entry.changes["rescuer_id"]]}

    return [
        AuditOut(
            id=entry.id,
            actor_id=entry.actor_id,
            actor_name=names.get(str(entry.actor_id)),
            entity=entry.entity,
            entity_id=entry.entity_id,
            entity_name=names.get(entry.entity_id),
            entity_exists=entry.entity_id in names,
            action=entry.action,
            changes=changes_of(entry),
            created_at=entry.created_at,
        )
        for entry in entries
    ]


@router.get("")
async def list_audit_log(
    db: Db,
    actor: CurrentUser,
    entity: str | None = None,
    entity_id: str | None = None,
    before: uuid.UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
) -> list[AuditOut]:
    """Newest first. `before` is the last entry of the page before."""
    if not can(actor, Action.VIEW_AUDIT_LOG):
        raise not_found()
    query = select(AuditLog).order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).limit(limit)
    if entity is not None:
        query = query.where(AuditLog.entity == entity)
    if entity_id is not None:
        query = query.where(AuditLog.entity_id == entity_id)
    if before is not None:
        last = await db.get(AuditLog, before)
        if last is None:
            raise not_found()
        query = query.where(tuple_(AuditLog.created_at, AuditLog.id) < (last.created_at, last.id))
    rows = (await db.execute(query)).scalars().all()
    return await _with_names(db, rows)
