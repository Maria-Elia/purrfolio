import uuid
from datetime import datetime
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.deps import CurrentUser, Db
from purrfolio.errors import not_found
from purrfolio.models.audit import AuditLog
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
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    actor_id: uuid.UUID | None
    entity: str
    entity_id: str
    action: str
    changes: dict[str, Any]
    created_at: datetime


@router.get("")
async def list_audit_log(
    db: Db, actor: CurrentUser, entity: str | None = None, entity_id: str | None = None
) -> list[AuditOut]:
    if not can(actor, Action.VIEW_AUDIT_LOG):
        raise not_found()
    query = select(AuditLog).order_by(AuditLog.created_at.desc()).limit(100)
    if entity is not None:
        query = query.where(AuditLog.entity == entity)
    if entity_id is not None:
        query = query.where(AuditLog.entity_id == entity_id)
    rows = (await db.execute(query)).scalars().all()
    return [AuditOut.model_validate(row) for row in rows]
