"""Automatic translation of a cat's description and personality.

Saving a changed text clears its translation (cats/service.py) and queues one job per cat.
The worker translates every text that has none yet into the other language and stores the
result next to the original. Until then readers see the original.

The language stored with a text is a guess (the page's language when it was written).
The provider (DeepL or Microsoft) detects the real one. If the text turns out to be in the
other language, the job corrects the stored language and translates it again, the right way
round.

The operator's monthly cap counts the characters sent. A text that would cross it waits
for the next month (the next change to the cat, or the operator raising the cap and a
text being saved), and the operator gets one email per month about it."""

import logging
import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio import settings_store
from purrfolio.jobs import JobType, enqueue
from purrfolio.models.cat import Cat
from purrfolio.models.translation import TranslationUsage
from purrfolio.models.user import Role, User
from purrfolio.translation.client import QuotaExceeded, Translator

log = logging.getLogger(__name__)

TEXTS = ("description", "personality")
OTHER = {"de": "en", "en": "de"}
# Two texts, each perhaps with a wrong guessed language, plus a few edits while the job
# runs. Then the next save queues a new job.
MAX_ROUNDS = 8


def _untranslated(cat: Cat) -> list[str]:
    return [
        field
        for field in TEXTS
        if getattr(cat, field)
        and getattr(cat, f"{field}_lang") in OTHER
        and getattr(cat, f"{field}_translation") is None
    ]


async def queue_translation(db: AsyncSession, cat: Cat) -> None:
    """After a change to `cat`, in the same transaction. The caller commits."""
    if not _untranslated(cat) or not await settings_store.get_value(db, "translation_enabled"):
        return
    await enqueue(db, JobType.TRANSLATE, {"cat_id": str(cat.id)}, dedupe_key=f"translate:{cat.id}")


async def _usage(db: AsyncSession, month: str) -> TranslationUsage:
    await db.execute(insert(TranslationUsage).values(month=month).on_conflict_do_nothing())
    result = await db.execute(
        select(TranslationUsage)
        .where(TranslationUsage.month == month)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return result.scalar_one()


async def _tell_operator(db: AsyncSession, usage: TranslationUsage) -> None:
    if usage.cap_notified:
        return
    usage.cap_notified = True
    operator = await db.scalar(select(User.id).where(User.role == Role.OPERATOR))
    if operator is not None:
        await enqueue(
            db,
            JobType.SEND_EMAIL,
            {"template": "translation_cap", "user_id": str(operator), "month": usage.month},
        )


async def translate_cat(
    db: AsyncSession, payload: dict[str, Any], *, translator: Translator, now: datetime
) -> None:
    """The job. Translates one text at a time and reads the cat again after each: a text
    saved while this job runs gets no job of its own (the dedupe key is taken), so this one
    picks it up. Commits after each text, so a later failure keeps the earlier ones."""
    cat_id = uuid.UUID(str(payload["cat_id"]))
    month = now.strftime("%Y-%m")
    corrected: set[str] = set()  # corrected once: no going back and forth on a mixed text
    for _ in range(MAX_ROUNDS):
        if not await settings_store.get_value(db, "translation_enabled"):
            return
        cat = await db.get(Cat, cat_id, populate_existing=True)
        fields = _untranslated(cat) if cat is not None else []
        if not fields:
            return
        field = fields[0]
        text: str = getattr(cat, field)
        source: str = getattr(cat, f"{field}_lang")
        cap: int = await settings_store.get_value(db, "translation_monthly_char_cap")
        usage = await _usage(db, month)
        if usage.characters + len(text) > cap:
            await _tell_operator(db, usage)
            await db.commit()
            return
        usage.characters += len(text)
        try:
            result = await translator.translate(text, OTHER[source])
        except QuotaExceeded:
            await db.rollback()
            await _tell_operator(db, await _usage(db, month))
            await db.commit()
            raise
        values: dict[str, Any] = {f"{field}_translation": result.text}
        if result.source in OTHER and result.source != source and field not in corrected:
            # Written in the other language: what came back is the text itself. Store the
            # right language, no translation; the next round translates it the right way.
            corrected.add(field)
            values = {f"{field}_lang": result.source}
        # Only if nobody changed the text meanwhile. Not a change by a person, so the
        # cat's updated_at stays.
        await db.execute(
            update(Cat)
            .where(
                Cat.id == cat_id,
                getattr(Cat, field) == text,
                getattr(Cat, f"{field}_lang") == source,
            )
            .values({**values, "updated_at": Cat.updated_at})
        )
        await db.commit()
