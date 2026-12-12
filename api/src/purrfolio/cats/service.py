"""Applying field changes to a cat and describing them for the audit log."""

import uuid
from datetime import date
from enum import StrEnum
from typing import Any

from purrfolio.cats.rules import normalize_birth_date
from purrfolio.cats.schemas import EDITABLE_FIELDS
from purrfolio.errors import InvalidInput
from purrfolio.models.cat import Cat, CatStatus
from purrfolio.models.user import User


def _json(value: object) -> object:
    if isinstance(value, StrEnum):
        return value.value
    if isinstance(value, date):  # also datetime
        return value.isoformat()
    if isinstance(value, uuid.UUID):
        return str(value)
    return value


def snapshot(cat: Cat, fields: tuple[str, ...] = EDITABLE_FIELDS) -> dict[str, object]:
    return {field: getattr(cat, field) for field in fields}


def diff(before: dict[str, object], after: dict[str, object]) -> dict[str, list[object]]:
    """{field: [old, new]} for every field that changed, JSON-ready."""
    return {
        field: [_json(before.get(field)), _json(value)]
        for field, value in after.items()
        if before.get(field) != value
    }


# Free texts with a language of their own, translated automatically (translation/).
TEXTS = ("description", "personality")


def _text(cat: Cat, field: str) -> tuple[str | None, str | None]:
    return getattr(cat, field), getattr(cat, f"{field}_lang")


def _text_language(text: str | None, language: str | None, actor: User) -> str | None:
    if text is None:
        return None
    if language is not None:
        return language
    return actor.language if actor.language in ("de", "en") else "de"


def apply_fields(
    cat: Cat, values: dict[str, Any], *, actor: User, regions: list[str], today: date
) -> None:
    """Set `values` on `cat`, then enforce the rules that span several fields.
    Raises InvalidInput; the caller doesn't commit then, so nothing is saved."""
    texts_before = {field: _text(cat, field) for field in TEXTS}
    for field, value in values.items():
        setattr(cat, field, value)

    cat.birth_date, cat.birth_date_precision = normalize_birth_date(
        cat.birth_date, cat.birth_date_precision, today=today
    )
    if cat.status == CatStatus.AVAILABLE_FROM:
        if cat.available_from is None:
            raise InvalidInput("Status 'available from' needs a date")
    else:
        cat.available_from = None
    if cat.region is not None and cat.region not in regions:
        raise InvalidInput("Unknown region")
    cat.description_lang = _text_language(cat.description, cat.description_lang, actor)
    cat.personality_lang = _text_language(cat.personality, cat.personality_lang, actor)
    for field in TEXTS:
        if _text(cat, field) != texts_before[field]:
            setattr(cat, f"{field}_translation", None)
