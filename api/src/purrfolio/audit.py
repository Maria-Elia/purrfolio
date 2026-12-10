import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.models.audit import AuditLog
from purrfolio.models.user import User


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
