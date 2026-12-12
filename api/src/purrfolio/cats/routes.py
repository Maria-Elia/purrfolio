import uuid
from typing import Annotated

from fastapi import APIRouter, Query
from sqlalchemy import ColumnElement

from purrfolio.audit import record_audit
from purrfolio.cats.schemas import CatOut, CatWrite, VaccinationIn, VaccinationOut
from purrfolio.cats.service import apply_fields, diff, snapshot
from purrfolio.cats.views import cat_out, load_cats, to_cat_out
from purrfolio.deps import AppSettings, CurrentUser, Db
from purrfolio.errors import InvalidInput, not_found
from purrfolio.models.cat import Cat, Vaccination
from purrfolio.models.user import User
from purrfolio.policy import Action, can
from purrfolio.timeutil import today
from purrfolio.translation.service import queue_translation

router = APIRouter(prefix="/api/cats", tags=["cats"])

# The audit "before" of a new cat: every field at its default.
CREATE_BASELINE = CatWrite().model_dump()


async def _cat_for(db: Db, cat_id: uuid.UUID, actor: User, action: Action) -> Cat:
    cat = await db.get(Cat, cat_id)
    if cat is None or not can(actor, action, cat):
        raise not_found()
    return cat


@router.post("", status_code=201)
async def create_cat(body: CatWrite, db: Db, actor: CurrentUser, settings: AppSettings) -> CatOut:
    if not can(actor, Action.CREATE_CAT):
        raise not_found()
    cat = Cat(rescuer_id=actor.id)
    apply_fields(cat, body.model_dump(), actor=actor, regions=settings.region_list, today=today())
    db.add(cat)
    await db.flush()
    await queue_translation(db, cat)
    await record_audit(
        db,
        actor=actor,
        entity="cat",
        entity_id=cat.id,
        action="create",
        changes=diff(CREATE_BASELINE, snapshot(cat)),
    )
    await db.commit()
    return await cat_out(db, cat.id, actor)


@router.get("")
async def list_cats(
    db: Db,
    actor: CurrentUser,
    archived: bool = False,
    mine: bool = False,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[CatOut]:
    if not can(actor, Action.VIEW_CATS_INTERNAL):
        raise not_found()
    where: list[ColumnElement[bool]] = [
        Cat.archived_at.is_not(None) if archived else Cat.archived_at.is_(None)
    ]
    if mine:
        where.append(Cat.rescuer_id == actor.id)
    rows = await load_cats(db, *where, limit=limit, offset=offset)
    return [to_cat_out(row, actor) for row in rows]


@router.get("/{cat_id}")
async def get_cat(cat_id: uuid.UUID, db: Db, actor: CurrentUser) -> CatOut:
    if not can(actor, Action.VIEW_CATS_INTERNAL):
        raise not_found()
    return await cat_out(db, cat_id, actor)


@router.patch("/{cat_id}")
async def update_cat(
    cat_id: uuid.UUID, body: CatWrite, db: Db, actor: CurrentUser, settings: AppSettings
) -> CatOut:
    cat = await _cat_for(db, cat_id, actor, Action.EDIT_CAT)
    before = snapshot(cat)
    apply_fields(
        cat,
        body.model_dump(exclude_unset=True),
        actor=actor,
        regions=settings.region_list,
        today=today(),
    )
    changes = diff(before, snapshot(cat))
    if changes:
        await record_audit(
            db, actor=actor, entity="cat", entity_id=cat.id, action="update", changes=changes
        )
        await queue_translation(db, cat)
    await db.commit()
    return await cat_out(db, cat.id, actor)


@router.post("/{cat_id}/vaccinations", status_code=201)
async def add_vaccination(
    cat_id: uuid.UUID, body: VaccinationIn, db: Db, actor: CurrentUser, settings: AppSettings
) -> VaccinationOut:
    cat = await _cat_for(db, cat_id, actor, Action.EDIT_CAT)
    if body.vaccine not in settings.vaccine_list:
        raise InvalidInput("Unknown vaccine type")
    if body.given_on > today():
        raise InvalidInput("Vaccination date can't be in the future")
    vaccination = Vaccination(cat_id=cat.id, vaccine=body.vaccine, given_on=body.given_on)
    db.add(vaccination)
    await db.flush()
    await record_audit(
        db,
        actor=actor,
        entity="cat",
        entity_id=cat.id,
        action="add_vaccination",
        changes={"vaccination": [None, f"{body.vaccine} {body.given_on.isoformat()}"]},
    )
    await db.commit()
    return VaccinationOut.model_validate(vaccination)


@router.delete("/{cat_id}/vaccinations/{vaccination_id}", status_code=204)
async def delete_vaccination(
    cat_id: uuid.UUID, vaccination_id: uuid.UUID, db: Db, actor: CurrentUser
) -> None:
    cat = await _cat_for(db, cat_id, actor, Action.EDIT_CAT)
    vaccination = await db.get(Vaccination, vaccination_id)
    if vaccination is None or vaccination.cat_id != cat.id:
        raise not_found()
    await db.delete(vaccination)
    await record_audit(
        db,
        actor=actor,
        entity="cat",
        entity_id=cat.id,
        action="remove_vaccination",
        changes={
            "vaccination": [f"{vaccination.vaccine} {vaccination.given_on.isoformat()}", None]
        },
    )
    await db.commit()
