"""Pure rules about a single cat. No database access, easy to unit test."""

from dataclasses import dataclass
from datetime import date
from enum import StrEnum

from purrfolio.errors import InvalidInput
from purrfolio.models.cat import Cat, DatePrecision

# What the completeness ring counts. "photo" and "vaccinations" are not columns;
# the caller says whether they exist.
TRACKED_FIELDS: tuple[str, ...] = (
    "photo",
    "name",
    "sex",
    "birth_date",
    "color",
    "description",
    "region",
    "neutered",
    "fiv",
    "felv",
    "dewormed_at",
    "vaccinations",
    "microchip",
    "eu_passport",
    "energy",
    "affection",
    "personality",
    "good_with_cats",
    "good_with_dogs",
    "good_with_kids",
    "indoor_only",
)

# Enum values that mean "we don't know yet". They count as missing.
UNKNOWN_VALUES = frozenset({"unknown", "not_tested"})


@dataclass(frozen=True)
class Completeness:
    percent: int
    missing: tuple[str, ...]


def _is_missing(value: object) -> bool:
    if value is None:
        return True
    if isinstance(value, StrEnum):
        return value.value in UNKNOWN_VALUES
    if isinstance(value, str):
        return not value.strip()
    return False  # False ("no microchip") and numbers are answers


def completeness(cat: Cat, *, has_photo: bool, has_vaccination: bool) -> Completeness:
    present = {"photo": has_photo, "vaccinations": has_vaccination}
    missing = tuple(
        field
        for field in TRACKED_FIELDS
        if (not present[field] if field in present else _is_missing(getattr(cat, field)))
    )
    filled = len(TRACKED_FIELDS) - len(missing)
    return Completeness(percent=round(100 * filled / len(TRACKED_FIELDS)), missing=missing)


def normalize_birth_date(
    value: date | None, precision: DatePrecision | None, *, today: date
) -> tuple[date | None, DatePrecision | None]:
    """Birth dates are estimates. Month precision stores the 1st of the month."""
    if value is None:
        return None, None
    precision = precision or DatePrecision.DAY
    if precision == DatePrecision.MONTH:
        value = value.replace(day=1)
    if value > today:
        raise InvalidInput("Birth date can't be in the future")
    return value, precision
