from datetime import date

import pytest

from purrfolio.cats.rules import TRACKED_FIELDS, completeness, normalize_birth_date
from purrfolio.errors import InvalidInput
from purrfolio.models.cat import Cat, DatePrecision, LabResult, Neutered, Sex, TriState

TODAY = date(2026, 12, 10)


def full_cat() -> Cat:
    return Cat(
        name="Luna",
        sex=Sex.FEMALE,
        birth_date=date(2026, 3, 1),
        color="tabby",
        description="Found at the harbour.",
        region="Chania",
        neutered=Neutered.YES,
        fiv=LabResult.NEGATIVE,
        felv=LabResult.NEGATIVE,
        dewormed_at=date(2026, 11, 1),
        microchip=True,
        eu_passport=True,
        energy=3,
        affection=5,
        personality="Calm and curious.",
        good_with_cats=TriState.YES,
        good_with_dogs=TriState.NO,
        good_with_kids=TriState.YES,
        indoor_only=TriState.NO,
    )


def test_full_profile_is_complete() -> None:
    result = completeness(full_cat(), has_photo=True, has_vaccination=True)
    assert result.percent == 100
    assert result.missing == ()


def test_empty_profile_misses_every_tracked_field() -> None:
    result = completeness(Cat(), has_photo=False, has_vaccination=False)
    assert result.percent == 0
    assert result.missing == TRACKED_FIELDS


def test_unknown_counts_as_missing() -> None:
    cat = full_cat()
    cat.fiv = LabResult.NOT_TESTED
    cat.good_with_dogs = TriState.UNKNOWN

    result = completeness(cat, has_photo=True, has_vaccination=True)

    assert result.missing == ("fiv", "good_with_dogs")
    assert result.percent == round(100 * 19 / 21)


def test_photo_and_vaccinations_are_tracked() -> None:
    result = completeness(full_cat(), has_photo=False, has_vaccination=False)
    assert result.missing == ("photo", "vaccinations")


def test_no_microchip_is_an_answer_not_a_gap() -> None:
    cat = full_cat()
    cat.microchip = False
    assert "microchip" not in completeness(cat, has_photo=True, has_vaccination=True).missing


def test_blank_text_counts_as_missing() -> None:
    cat = full_cat()
    cat.personality = "   "
    assert completeness(cat, has_photo=True, has_vaccination=True).missing == ("personality",)


def test_month_precision_snaps_to_the_first_day() -> None:
    result = normalize_birth_date(date(2026, 3, 17), DatePrecision.MONTH, today=TODAY)
    assert result == (date(2026, 3, 1), DatePrecision.MONTH)


def test_day_is_the_default_precision() -> None:
    result = normalize_birth_date(date(2026, 10, 15), None, today=TODAY)
    assert result == (date(2026, 10, 15), DatePrecision.DAY)


def test_no_birth_date_means_no_precision() -> None:
    assert normalize_birth_date(None, DatePrecision.DAY, today=TODAY) == (None, None)


def test_future_birth_date_is_rejected() -> None:
    with pytest.raises(InvalidInput):
        normalize_birth_date(date(2026, 12, 11), DatePrecision.DAY, today=TODAY)


def test_current_month_is_allowed_with_month_precision() -> None:
    result = normalize_birth_date(date(2026, 12, 20), DatePrecision.MONTH, today=TODAY)
    assert result == (date(2026, 12, 1), DatePrecision.MONTH)
