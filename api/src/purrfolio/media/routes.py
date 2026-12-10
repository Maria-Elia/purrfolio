"""Managing a cat's photos and videos. Uploading goes through tusd (see hooks.py)."""

import uuid

from fastapi import APIRouter
from sqlalchemy import select

from purrfolio.audit import record_audit
from purrfolio.cats.schemas import MediaOrderIn, MediaOut
from purrfolio.cats.views import to_media_out
from purrfolio.deps import CurrentUser, Db
from purrfolio.errors import InvalidInput, not_found
from purrfolio.models.cat import Cat
from purrfolio.models.media import Media
from purrfolio.models.user import User
from purrfolio.policy import Action, can

router = APIRouter(prefix="/api/cats/{cat_id}/media", tags=["media"])


async def _editable_cat(db: Db, cat_id: uuid.UUID, actor: User) -> Cat:
    cat = await db.get(Cat, cat_id)
    if cat is None or not can(actor, Action.EDIT_CAT, cat):
        raise not_found()
    return cat


@router.delete("/{media_id}", status_code=204)
async def delete_media(cat_id: uuid.UUID, media_id: uuid.UUID, db: Db, actor: CurrentUser) -> None:
    """Only the row is deleted. Delivery serves files of existing media only, so they are
    unreachable at once; the nightly garbage collector removes them from disk."""
    cat = await _editable_cat(db, cat_id, actor)
    media = await db.get(Media, media_id)
    if media is None or media.cat_id != cat.id:
        raise not_found()
    await record_audit(
        db,
        actor=actor,
        entity="cat",
        entity_id=cat.id,
        action="delete_media",
        changes={"media": [{"id": str(media.id), "kind": media.kind.value}, None]},
    )
    await db.delete(media)
    await db.commit()


@router.put("/order")
async def reorder_media(
    cat_id: uuid.UUID, body: MediaOrderIn, db: Db, actor: CurrentUser
) -> list[MediaOut]:
    """The first photo is the cat's cover photo."""
    cat = await _editable_cat(db, cat_id, actor)
    items = list((await db.execute(select(Media).where(Media.cat_id == cat.id))).scalars())
    by_id = {item.id: item for item in items}
    if len(body.media_ids) != len(by_id) or set(body.media_ids) != set(by_id):
        raise InvalidInput("List every photo and video of this cat exactly once")

    before = [str(item.id) for item in sorted(items, key=lambda item: item.position)]
    for position, media_id in enumerate(body.media_ids):
        by_id[media_id].position = position
    await record_audit(
        db,
        actor=actor,
        entity="cat",
        entity_id=cat.id,
        action="reorder_media",
        changes={"order": [before, [str(media_id) for media_id in body.media_ids]]},
    )
    await db.commit()
    return [to_media_out(by_id[media_id]) for media_id in body.media_ids]
