"""The public gallery. Anyone, logged in or not, sees only public cats here."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query
from sqlalchemy import ColumnElement

from purrfolio.cats.schemas import GalleryCatOut
from purrfolio.cats.views import load_cats, to_gallery_out
from purrfolio.cats.visibility import public_clause, publish_mode
from purrfolio.deps import Db
from purrfolio.errors import not_found
from purrfolio.models.cat import Cat, CatStatus, Sex, TriState

router = APIRouter(prefix="/api/gallery", tags=["gallery"])


@router.get("")
async def list_gallery(
    db: Db,
    sex: Sex | None = None,
    region: str | None = None,
    status: CatStatus | None = None,
    good_with_cats: bool = False,
    good_with_dogs: bool = False,
    good_with_kids: bool = False,
    shuffle: Annotated[int | None, Query(ge=0, lt=2**31)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[GalleryCatOut]:
    where: list[ColumnElement[bool]] = [public_clause(await publish_mode(db))]
    if sex is not None:
        where.append(Cat.sex == sex)
    if region is not None:
        where.append(Cat.region == region)
    if status is not None:
        where.append(Cat.status == status)
    for wanted, column in (
        (good_with_cats, Cat.good_with_cats),
        (good_with_dogs, Cat.good_with_dogs),
        (good_with_kids, Cat.good_with_kids),
    ):
        if wanted:
            where.append(column == TriState.YES)
    rows = await load_cats(db, *where, limit=limit, offset=offset, shuffle=shuffle)
    return [to_gallery_out(row) for row in rows]


@router.get("/{cat_id}")
async def get_gallery_cat(cat_id: uuid.UUID, db: Db) -> GalleryCatOut:
    rows = await load_cats(db, Cat.id == cat_id, public_clause(await publish_mode(db)))
    if not rows:
        raise not_found()
    return to_gallery_out(rows[0])
