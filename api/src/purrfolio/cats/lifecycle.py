"""Status changes that aren't plain edits: archive (adopted/deceased), restore,
publish (review mode) and reassign. Each is one transaction with its audit entry."""

import uuid
from datetime import date

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict

from purrfolio.audit import record_audit
from purrfolio.cats.schemas import CatOut, LongText
from purrfolio.cats.service import diff, snapshot
from purrfolio.cats.views import cat_out
from purrfolio.cats.visibility import is_public
from purrfolio.deps import CurrentUser, Db
from purrfolio.errors import InvalidInput, not_found
from purrfolio.models.cat import Cat, CatStatus
from purrfolio.models.user import User
from purrfolio.policy import CAT_KEEPERS, Action, CatDeletion, can
from purrfolio.timeutil import today, utcnow

router = APIRouter(prefix="/api/cats", tags=["cats"])

LIFECYCLE_FIELDS: tuple[str, ...] = (
    "status",
    "adopted_at",
    "deceased_at",
    "adoption_details",
    "archived_at",
    "published_at",
    "rescuer_id",
)


class AdoptIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    happened_on: date | None = None
    details: LongText | None = None


class DeceasedIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    happened_on: date | None = None


class ReassignIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    rescuer_id: uuid.UUID


async def _cat_for(db: Db, cat_id: uuid.UUID, actor: User, action: Action) -> Cat:
    cat = await db.get(Cat, cat_id)
    if cat is None or not can(actor, action, cat):
        raise not_found()
    return cat


def _past_or_today(value: date | None) -> date:
    day = value or today()
    if day > today():
        raise InvalidInput("The date can't be in the future")
    return day


async def _finish(db: Db, cat: Cat, actor: User, action: str, before: dict[str, object]) -> CatOut:
    await record_audit(
        db,
        actor=actor,
        entity="cat",
        entity_id=cat.id,
        action=action,
        changes=diff(before, snapshot(cat, LIFECYCLE_FIELDS)),
    )
    await db.commit()
    return await cat_out(db, cat.id, actor)


@router.post("/{cat_id}/adopt")
async def mark_adopted(cat_id: uuid.UUID, body: AdoptIn, db: Db, actor: CurrentUser) -> CatOut:
    cat = await _cat_for(db, cat_id, actor, Action.ARCHIVE_CAT)
    adopted_on = _past_or_today(body.happened_on)
    before = snapshot(cat, LIFECYCLE_FIELDS)
    cat.status = CatStatus.ADOPTED
    cat.adopted_at = adopted_on
    cat.adoption_details = body.details
    cat.archived_at = utcnow()
    return await _finish(db, cat, actor, "adopt", before)


@router.post("/{cat_id}/deceased")
async def mark_deceased(cat_id: uuid.UUID, body: DeceasedIn, db: Db, actor: CurrentUser) -> CatOut:
    cat = await _cat_for(db, cat_id, actor, Action.ARCHIVE_CAT)
    died_on = _past_or_today(body.happened_on)
    before = snapshot(cat, LIFECYCLE_FIELDS)
    cat.status = CatStatus.DECEASED
    cat.deceased_at = died_on
    cat.archived_at = utcnow()
    return await _finish(db, cat, actor, "deceased", before)


@router.post("/{cat_id}/restore")
async def restore(cat_id: uuid.UUID, db: Db, actor: CurrentUser) -> CatOut:
    cat = await _cat_for(db, cat_id, actor, Action.RESTORE_CAT)
    before = snapshot(cat, LIFECYCLE_FIELDS)
    cat.status = CatStatus.AVAILABLE
    cat.archived_at = None
    cat.adopted_at = None
    cat.deceased_at = None
    return await _finish(db, cat, actor, "restore", before)


@router.post("/{cat_id}/publish")
async def publish(cat_id: uuid.UUID, db: Db, actor: CurrentUser) -> CatOut:
    cat = await _cat_for(db, cat_id, actor, Action.PUBLISH_CAT)
    before = snapshot(cat, LIFECYCLE_FIELDS)
    cat.published_at = cat.published_at or utcnow()
    return await _finish(db, cat, actor, "publish", before)


@router.post("/{cat_id}/unpublish")
async def unpublish(cat_id: uuid.UUID, db: Db, actor: CurrentUser) -> CatOut:
    cat = await _cat_for(db, cat_id, actor, Action.PUBLISH_CAT)
    before = snapshot(cat, LIFECYCLE_FIELDS)
    cat.published_at = None
    return await _finish(db, cat, actor, "unpublish", before)


@router.post("/{cat_id}/reassign")
async def reassign(cat_id: uuid.UUID, body: ReassignIn, db: Db, actor: CurrentUser) -> CatOut:
    cat = await _cat_for(db, cat_id, actor, Action.REASSIGN_CAT)
    target = await db.get(User, body.rescuer_id)
    if target is None or not target.active or target.role not in CAT_KEEPERS:
        raise InvalidInput("Choose an active rescuer or admin")
    before = snapshot(cat, LIFECYCLE_FIELDS)
    cat.rescuer_id = target.id
    return await _finish(db, cat, actor, "reassign", before)


@router.delete("/{cat_id}", status_code=204)
async def delete_cat(cat_id: uuid.UUID, db: Db, actor: CurrentUser) -> None:
    """For mistakes and duplicates only. Adopted/deceased cats are archived instead;
    the frontend asks "What happened?" before it ever calls this."""
    cat = await db.get(Cat, cat_id)
    if cat is None:
        raise not_found()
    deletion = CatDeletion(cat=cat, is_public=await is_public(db, cat.id))
    if not can(actor, Action.DELETE_CAT, deletion):
        raise not_found()
    await record_audit(
        db,
        actor=actor,
        entity="cat",
        entity_id=cat.id,
        action="delete",
        changes={"name": [cat.name, None]},
    )
    await db.delete(cat)  # vaccinations and media rows go with it (ON DELETE CASCADE)
    await db.commit()
