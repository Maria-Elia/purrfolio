"""Loading cats with their computed values (public, completeness) in few queries."""

import uuid
from collections import defaultdict
from dataclasses import dataclass
from typing import Any

from pydantic import BaseModel
from sqlalchemy import ColumnElement, String, cast, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.cats.rules import completeness
from purrfolio.cats.schemas import CatOut, GalleryCatOut, MediaOut, VaccinationOut
from purrfolio.cats.visibility import has_ready_photo, public_clause, publish_mode
from purrfolio.errors import not_found
from purrfolio.media.files import media_url, upload_ref
from purrfolio.models.cat import Cat, Vaccination
from purrfolio.models.media import Media, MediaKind, MediaStatus
from purrfolio.models.user import User
from purrfolio.policy import Action, can


@dataclass(frozen=True)
class CatRow:
    cat: Cat
    rescuer_name: str | None
    is_public: bool
    has_photo: bool
    vaccinations: list[Vaccination]
    media: list[Media]


async def load_cats(
    db: AsyncSession,
    *where: ColumnElement[bool],
    limit: int | None = None,
    offset: int = 0,
    shuffle: int | None = None,
) -> list[CatRow]:
    """Cats matching `where`, newest first, with `is_public` and `has_photo` computed
    in the same query and vaccinations loaded in one more. `shuffle` mixes them instead:
    the same number gives the same order, so that pages fit together."""
    order = (
        [Cat.created_at.desc()]
        if shuffle is None
        else [func.md5(cast(Cat.id, String) + str(shuffle))]
    )
    stmt = (
        select(
            Cat,
            public_clause(await publish_mode(db)).label("is_public"),
            has_ready_photo().label("has_photo"),
            User.name,
        )
        .outerjoin(User, User.id == Cat.rescuer_id)
        .where(*where)
        .order_by(*order, Cat.id)
        .offset(offset)
        .limit(limit)
    )
    rows = (await db.execute(stmt)).all()

    by_cat: dict[uuid.UUID, list[Vaccination]] = defaultdict(list)
    media_by_cat: dict[uuid.UUID, list[Media]] = defaultdict(list)
    cat_ids = [cat.id for cat, *_ in rows]
    if cat_ids:
        vaccinations = await db.execute(
            select(Vaccination)
            .where(Vaccination.cat_id.in_(cat_ids))
            .order_by(Vaccination.given_on)
        )
        for vaccination in vaccinations.scalars():
            by_cat[vaccination.cat_id].append(vaccination)
        media_rows = await db.execute(
            select(Media)
            .where(Media.cat_id.in_(cat_ids))
            .order_by(Media.position, Media.created_at)
        )
        for item in media_rows.scalars():
            media_by_cat[item.cat_id].append(item)

    return [
        CatRow(
            cat=cat,
            rescuer_name=rescuer_name,
            is_public=bool(public),
            has_photo=bool(photo),
            vaccinations=by_cat[cat.id],
            media=media_by_cat[cat.id],
        )
        for cat, public, photo, rescuer_name in rows
    ]


def _attributes(cat: Cat, schema: type[BaseModel]) -> dict[str, Any]:
    return {field: getattr(cat, field) for field in schema.model_fields if hasattr(Cat, field)}


def _vaccinations(row: CatRow) -> list[VaccinationOut]:
    return [VaccinationOut.model_validate(v) for v in row.vaccinations]


def to_media_out(media: Media) -> MediaOut:
    thumb_url = full_url = video_url = None
    if media.status == MediaStatus.READY and media.file_key:
        key = media.file_key
        thumb_url = media_url(f"{key}-thumb.webp")
        if media.kind == MediaKind.PHOTO:
            full_url = media_url(f"{key}-full.webp")
        else:
            full_url = media_url(f"{key}-poster.webp")
            video_url = media_url(f"{key}.mp4")
    return MediaOut(
        id=media.id,
        kind=media.kind,
        status=media.status,
        position=media.position,
        duration_seconds=media.duration_seconds,
        thumb_url=thumb_url,
        full_url=full_url,
        video_url=video_url,
        upload_ref=upload_ref(media.upload_id) if media.upload_id else None,
    )


def to_cat_out(row: CatRow, viewer: User) -> CatOut:
    score = completeness(row.cat, has_photo=row.has_photo, has_vaccination=bool(row.vaccinations))
    data = _attributes(row.cat, CatOut)
    if not can(viewer, Action.VIEW_ADOPTION_DETAILS, row.cat):
        data["adoption_details"] = None
    return CatOut(
        **data,
        rescuer_name=row.rescuer_name,
        vaccinations=_vaccinations(row),
        media=[to_media_out(m) for m in row.media],
        is_public=row.is_public,
        completeness=score.percent,
        missing=list(score.missing),
    )


def to_gallery_out(row: CatRow) -> GalleryCatOut:
    return GalleryCatOut(
        **_attributes(row.cat, GalleryCatOut),
        vaccinations=_vaccinations(row),
        media=[to_media_out(m) for m in row.media if m.status == MediaStatus.READY],
    )


async def cat_out(db: AsyncSession, cat_id: uuid.UUID, viewer: User) -> CatOut:
    rows = await load_cats(db, Cat.id == cat_id)
    if not rows:
        raise not_found()
    return to_cat_out(rows[0], viewer)
