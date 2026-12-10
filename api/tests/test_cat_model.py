from datetime import date

import pytest
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.config import Settings
from purrfolio.models.cat import (
    Cat,
    CatStatus,
    LabResult,
    Neutered,
    TriState,
    Vaccination,
)
from purrfolio.models.media import Media, MediaKind, MediaStatus


async def test_new_cat_gets_unknown_defaults(db: AsyncSession) -> None:
    cat = Cat()
    db.add(cat)
    await db.commit()

    assert cat.sex is None  # not filled out yet; "unknown" is an answer
    assert cat.status == CatStatus.AVAILABLE
    assert cat.neutered == Neutered.UNKNOWN
    assert cat.fiv == LabResult.NOT_TESTED
    assert cat.felv == LabResult.NOT_TESTED
    assert cat.good_with_kids == TriState.UNKNOWN
    assert cat.keep_hidden is False
    assert cat.created_at is not None
    assert cat.updated_at is not None


async def test_energy_must_be_between_one_and_five(db: AsyncSession) -> None:
    db.add(Cat(energy=6))
    with pytest.raises(IntegrityError):
        await db.commit()


async def test_deleting_a_cat_deletes_its_vaccinations_and_media(db: AsyncSession) -> None:
    cat = Cat()
    db.add(cat)
    await db.flush()
    db.add_all(
        [
            Vaccination(cat_id=cat.id, vaccine="Rabies", given_on=date(2026, 11, 2)),
            Media(cat_id=cat.id, kind=MediaKind.PHOTO, status=MediaStatus.READY),
        ]
    )
    await db.commit()

    await db.delete(cat)
    await db.commit()

    for model in (Vaccination, Media):
        count = (await db.execute(select(func.count()).select_from(model))).scalar_one()
        assert count == 0


def test_regions_and_vaccines_come_from_settings(settings: Settings) -> None:
    assert settings.region_list == ["Chania", "Rethymno", "Heraklion", "Lasithi"]
    assert settings.vaccine_list == ["Rabies", "RCP", "FeLV", "Other"]
    custom = settings.model_copy(update={"regions": " Attica ,Crete,, ", "vaccines": "Rabies"})
    assert custom.region_list == ["Attica", "Crete"]
    assert custom.vaccine_list == ["Rabies"]
