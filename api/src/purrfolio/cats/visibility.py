"""The publish rule as SQL, so lists filter in the database and never load hidden cats."""

import uuid

from sqlalchemy import ColumnElement, and_, exists, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.models.cat import SETTABLE_STATUSES, Cat
from purrfolio.models.media import Media, MediaKind, MediaStatus
from purrfolio.settings_store import get_value
from purrfolio.timeutil import utcnow


def has_ready_photo() -> ColumnElement[bool]:
    return exists().where(
        Media.cat_id == Cat.id,
        Media.kind == MediaKind.PHOTO,
        Media.status == MediaStatus.READY,
    )


def public_clause(publish_mode: str) -> ColumnElement[bool]:
    """Spec: minimum filled out (ready photo or chosen drawing, name, sex, birth date)
    AND not kept hidden AND not archived AND an active status
    AND (auto mode, or published in review mode).
    Sex "unknown" counts as filled out; only an empty sex blocks publishing."""
    conditions: list[ColumnElement[bool]] = [
        or_(has_ready_photo(), Cat.drawing.is_not(None)),
        Cat.name.is_not(None),
        Cat.sex.is_not(None),
        Cat.birth_date.is_not(None),
        Cat.keep_hidden.is_(False),
        Cat.archived_at.is_(None),
        Cat.status.in_(list(SETTABLE_STATUSES)),
    ]
    if publish_mode == "review":
        conditions.append(Cat.published_at.is_not(None))
    return and_(*conditions)


async def approve_public_cats(db: AsyncSession) -> None:
    """When review starts, what is public stays public. Only new cats wait."""
    await db.execute(
        update(Cat)
        .where(public_clause("auto"), Cat.published_at.is_(None))
        .values(published_at=utcnow())
        .execution_options(synchronize_session=False)
    )


async def publish_mode(db: AsyncSession) -> str:
    mode: str = await get_value(db, "publish_mode")
    return mode


async def is_public(db: AsyncSession, cat_id: uuid.UUID) -> bool:
    clause = public_clause(await publish_mode(db))
    result = await db.execute(select(exists().where(Cat.id == cat_id, clause)))
    return bool(result.scalar())
