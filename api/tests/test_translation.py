import json
from collections.abc import Callable
from datetime import UTC, datetime

import httpx
import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from purrfolio.config import Settings
from purrfolio.db import make_sessionmaker
from purrfolio.jobs import JobType, PermanentJobError
from purrfolio.mail.notifications import build_email
from purrfolio.mail.sender import Email
from purrfolio.models.cat import Cat
from purrfolio.models.job import Job
from purrfolio.models.translation import TranslationUsage
from purrfolio.models.user import Role, User
from purrfolio.translation.client import (
    DeepLTranslator,
    MicrosoftTranslator,
    NoTranslator,
    QuotaExceeded,
    Translation,
    make_translator,
)
from purrfolio.translation.service import translate_cat
from tests.helpers import login_as, make_cat, make_public_cat, make_user, set_setting

NOW = datetime(2026, 12, 12, 10, 0, tzinfo=UTC)


class FakeTranslator:
    """Takes every text for the language it was stored with, unless `written_in` says what
    language a text is really in."""

    def __init__(self, written_in: dict[str, str] | None = None) -> None:
        self.calls: list[tuple[str, str]] = []
        self.written_in = written_in or {}

    async def translate(self, text: str, target: str) -> Translation:
        self.calls.append((text, target))
        source = self.written_in.get(text, "de" if target == "en" else "en")
        return Translation(text if source == target else f"[{target}] {text}", source)


async def _jobs(db: AsyncSession) -> list[Job]:
    result = await db.execute(
        select(Job)
        .where(Job.type == JobType.TRANSLATE.value)
        .execution_options(populate_existing=True)
    )
    return list(result.scalars())


async def _email_jobs(db: AsyncSession) -> list[Job]:
    result = await db.execute(
        select(Job)
        .where(Job.type == JobType.SEND_EMAIL.value)
        .execution_options(populate_existing=True)
    )
    return list(result.scalars())


async def _fresh(db: AsyncSession, cat: Cat) -> Cat:
    fresh = await db.get(Cat, cat.id, populate_existing=True)
    assert fresh is not None
    return fresh


async def _rescuer(client: AsyncClient, outbox: list[Email], db: AsyncSession) -> User:
    user = await make_user(db, "anna@example.com", Role.RESCUER)
    await login_as(client, outbox, user.email)
    return user


# Saving


async def test_a_new_text_queues_one_job(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await set_setting(db, "translation_enabled", True)
    await _rescuer(client, outbox, db)

    r = await client.post("/api/cats", json={"description": "Schmust gern."})
    cat_id = r.json()["id"]
    await client.patch(f"/api/cats/{cat_id}", json={"description": "Schmust sehr gern."})
    await client.patch(f"/api/cats/{cat_id}", json={"personality": "Neugierig."})

    [job] = await _jobs(db)
    assert job.payload == {"cat_id": cat_id}


async def test_nothing_is_queued_while_translation_is_off(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await _rescuer(client, outbox, db)
    await client.post("/api/cats", json={"description": "Schmust gern."})
    assert await _jobs(db) == []


async def test_a_changed_text_loses_its_translation(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    anna = await _rescuer(client, outbox, db)
    cat = await make_cat(
        db,
        anna,
        description="Schmust gern.",
        description_lang="de",
        description_translation="Likes cuddles.",
        personality="Neugierig.",
        personality_lang="de",
        personality_translation="Curious.",
    )

    r = await client.patch(f"/api/cats/{cat.id}", json={"description": "Schmust sehr gern."})

    assert r.json()["description_translation"] is None
    assert r.json()["personality_translation"] == "Curious."


async def test_a_changed_language_loses_the_translation(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    anna = await _rescuer(client, outbox, db)
    cat = await make_cat(
        db, anna, description="Gift", description_lang="de", description_translation="Poison"
    )

    r = await client.patch(f"/api/cats/{cat.id}", json={"description_lang": "en"})

    assert r.json()["description_translation"] is None


async def test_saving_other_fields_keeps_the_translation(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    anna = await _rescuer(client, outbox, db)
    cat = await make_cat(
        db, anna, description="Gift", description_lang="de", description_translation="Poison"
    )

    r = await client.patch(f"/api/cats/{cat.id}", json={"name": "Luna"})

    assert r.json()["description_translation"] == "Poison"


async def test_the_gallery_shows_translations(
    db: AsyncSession, make_client: Callable[..., AsyncClient]
) -> None:
    cat = await make_public_cat(
        db, None, description="Gift", description_lang="de", description_translation="Poison"
    )
    r = await make_client().get(f"/api/gallery/{cat.id}")
    assert r.status_code == 200, r.text
    assert r.json()["description_translation"] == "Poison"
    assert r.json()["personality_translation"] is None


# The job


async def test_the_job_translates_both_texts(db: AsyncSession) -> None:
    await set_setting(db, "translation_enabled", True)
    cat = await make_cat(
        db,
        None,
        description="Schmust gern.",
        description_lang="de",
        personality="Shy.",
        personality_lang="en",
    )
    updated_at = cat.updated_at
    translator = FakeTranslator()

    await translate_cat(db, {"cat_id": str(cat.id)}, translator=translator, now=NOW)

    cat = await _fresh(db, cat)
    assert cat.description_translation == "[en] Schmust gern."
    assert cat.personality_translation == "[de] Shy."
    assert cat.updated_at == updated_at
    usage = await db.get(TranslationUsage, "2026-12", populate_existing=True)
    assert usage is not None and usage.characters == len("Schmust gern.") + len("Shy.")


async def test_the_job_does_nothing_when_translation_was_switched_off(db: AsyncSession) -> None:
    cat = await make_cat(db, None, description="Schmust gern.", description_lang="de")
    translator = FakeTranslator()

    await translate_cat(db, {"cat_id": str(cat.id)}, translator=translator, now=NOW)

    assert translator.calls == []


async def test_a_deleted_cat_is_skipped(db: AsyncSession) -> None:
    await set_setting(db, "translation_enabled", True)
    translator = FakeTranslator()
    await translate_cat(
        db, {"cat_id": "00000000-0000-0000-0000-000000000000"}, translator=translator, now=NOW
    )
    assert translator.calls == []


async def test_a_text_changed_during_the_call_is_translated_afresh(
    db: AsyncSession, engine: AsyncEngine
) -> None:
    await set_setting(db, "translation_enabled", True)
    cat = await make_cat(db, None, description="Alt", description_lang="de")
    sessionmaker = make_sessionmaker(engine)

    class EditingTranslator(FakeTranslator):
        async def translate(self, text: str, target: str) -> Translation:
            if not self.calls:  # a rescuer saves while DeepL works
                async with sessionmaker() as other:
                    row = await other.get(Cat, cat.id)
                    assert row is not None
                    row.description = "Neu"
                    await other.commit()
            return await super().translate(text, target)

    translator = EditingTranslator()
    await translate_cat(db, {"cat_id": str(cat.id)}, translator=translator, now=NOW)

    assert [text for text, _ in translator.calls] == ["Alt", "Neu"]
    assert (await _fresh(db, cat)).description_translation == "[en] Neu"


async def test_a_text_in_the_other_language_is_translated_the_right_way(
    db: AsyncSession,
) -> None:
    """The page was in German, the rescuer wrote in English."""
    await set_setting(db, "translation_enabled", True)
    cat = await make_cat(db, None, description="Loves cuddles.", description_lang="de")
    translator = FakeTranslator({"Loves cuddles.": "en"})

    await translate_cat(db, {"cat_id": str(cat.id)}, translator=translator, now=NOW)

    assert translator.calls == [("Loves cuddles.", "en"), ("Loves cuddles.", "de")]
    cat = await _fresh(db, cat)
    assert cat.description_lang == "en"
    assert cat.description_translation == "[de] Loves cuddles."


async def test_a_text_in_a_third_language_keeps_its_translation(db: AsyncSession) -> None:
    await set_setting(db, "translation_enabled", True)
    cat = await make_cat(db, None, description="Αγαπάει χάδια.", description_lang="de")
    translator = FakeTranslator({"Αγαπάει χάδια.": "el"})

    await translate_cat(db, {"cat_id": str(cat.id)}, translator=translator, now=NOW)

    assert len(translator.calls) == 1
    cat = await _fresh(db, cat)
    assert cat.description_lang == "de"
    assert cat.description_translation == "[en] Αγαπάει χάδια."


async def test_a_mixed_text_is_corrected_only_once(db: AsyncSession) -> None:
    await set_setting(db, "translation_enabled", True)
    cat = await make_cat(db, None, description="Sweet, sehr lieb.", description_lang="de")

    class Undecided(FakeTranslator):
        async def translate(self, text: str, target: str) -> Translation:
            self.calls.append((text, target))
            return Translation(f"[{target}] {text}", target)  # always the other one

    translator = Undecided()
    await translate_cat(db, {"cat_id": str(cat.id)}, translator=translator, now=NOW)

    assert len(translator.calls) == 2
    cat = await _fresh(db, cat)
    assert cat.description_lang == "en"
    assert cat.description_translation == "[de] Sweet, sehr lieb."


async def test_the_cap_stops_translation_and_tells_the_operator_once(db: AsyncSession) -> None:
    operator = await make_user(db, "maria@example.com", Role.OPERATOR)
    await set_setting(db, "translation_enabled", True)
    await set_setting(db, "translation_monthly_char_cap", 10)
    cat = await make_cat(db, None, description="Ein ziemlich langer Text", description_lang="de")
    translator = FakeTranslator()

    await translate_cat(db, {"cat_id": str(cat.id)}, translator=translator, now=NOW)
    await translate_cat(db, {"cat_id": str(cat.id)}, translator=translator, now=NOW)

    assert translator.calls == []
    assert (await _fresh(db, cat)).description_translation is None
    [email] = await _email_jobs(db)
    assert email.payload == {
        "template": "translation_cap",
        "user_id": str(operator.id),
        "month": "2026-12",
    }


async def test_a_new_month_starts_from_zero(db: AsyncSession) -> None:
    await set_setting(db, "translation_enabled", True)
    await set_setting(db, "translation_monthly_char_cap", 10)
    db.add(TranslationUsage(month="2026-11", characters=10, cap_notified=True))
    await db.commit()
    cat = await make_cat(db, None, description="Kurz", description_lang="de")

    await translate_cat(db, {"cat_id": str(cat.id)}, translator=FakeTranslator(), now=NOW)

    assert (await _fresh(db, cat)).description_translation == "[en] Kurz"


async def test_deepl_running_out_tells_the_operator(db: AsyncSession) -> None:
    await make_user(db, "maria@example.com", Role.OPERATOR)
    await set_setting(db, "translation_enabled", True)
    cat = await make_cat(db, None, description="Kurz", description_lang="de")

    class Exhausted(FakeTranslator):
        async def translate(self, text: str, target: str) -> Translation:
            raise QuotaExceeded("DeepL's quota is used up")

    with pytest.raises(QuotaExceeded):
        await translate_cat(db, {"cat_id": str(cat.id)}, translator=Exhausted(), now=NOW)

    assert len(await _email_jobs(db)) == 1


async def test_the_cap_email(db: AsyncSession, settings: Settings) -> None:
    operator = await make_user(db, "maria@example.com", Role.OPERATOR)
    payload = {"template": "translation_cap", "user_id": str(operator.id), "month": "2026-12"}

    email = await build_email(db, payload, app_url="https://katzen.example.org")

    assert email is not None
    assert email.to == "maria@example.com"
    assert "Dezember 2026" in email.body
    assert "https://katzen.example.org/admin/settings" in email.body


# DeepL


def _deepl(handler: Callable[[httpx.Request], httpx.Response]) -> DeepLTranslator:
    return DeepLTranslator(
        "key:fx", "https://api-free.deepl.com/", transport=httpx.MockTransport(handler)
    )


async def test_deepl_request() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(
            200,
            json={"translations": [{"detected_source_language": "DE", "text": "Likes cuddles."}]},
        )

    assert await _deepl(handler).translate("Schmust gern.", "en") == Translation(
        "Likes cuddles.", "de"
    )
    [request] = seen
    assert str(request.url) == "https://api-free.deepl.com/v2/translate"
    assert request.headers["Authorization"] == "DeepL-Auth-Key key:fx"
    assert json.loads(request.content) == {
        "text": ["Schmust gern."],
        "target_lang": "EN-GB",
        "preserve_formatting": True,
    }


async def test_deepl_errors() -> None:
    def status(code: int) -> DeepLTranslator:
        return _deepl(lambda request: httpx.Response(code))

    with pytest.raises(QuotaExceeded):
        await status(456).translate("a", "de")
    with pytest.raises(PermanentJobError):
        await status(403).translate("a", "de")
    with pytest.raises(httpx.HTTPStatusError):  # retried by the queue
        await status(503).translate("a", "de")


def test_choosing_the_translator(settings: Settings) -> None:
    assert isinstance(make_translator(settings), NoTranslator)
    deepl = settings.model_copy(update={"translation_provider": "deepl", "deepl_api_key": "k"})
    assert isinstance(make_translator(deepl), DeepLTranslator)
    with pytest.raises(RuntimeError):
        make_translator(settings.model_copy(update={"translation_provider": "deepl"}))
    microsoft = settings.model_copy(
        update={"translation_provider": "microsoft", "microsoft_translator_key": "k"}
    )
    assert isinstance(make_translator(microsoft), MicrosoftTranslator)
    with pytest.raises(RuntimeError):
        make_translator(settings.model_copy(update={"translation_provider": "microsoft"}))


# Microsoft

MS_URL = "https://purrfolio-translator.cognitiveservices.azure.com/translator/text/v3.0/translate"


def _microsoft(
    handler: Callable[[httpx.Request], httpx.Response], region: str = "germanywestcentral"
) -> MicrosoftTranslator:
    return MicrosoftTranslator("secret", region, MS_URL, transport=httpx.MockTransport(handler))


async def test_microsoft_request() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(
            200,
            json=[
                {
                    "detectedLanguage": {"language": "de", "score": 1.0},
                    "translations": [{"text": "Likes cuddles.", "to": "en"}],
                }
            ],
        )

    assert await _microsoft(handler).translate("Schmust gern.", "en") == Translation(
        "Likes cuddles.", "de"
    )
    [request] = seen
    assert str(request.url).split("?")[0] == MS_URL
    assert dict(request.url.params) == {"api-version": "3.0", "to": "en", "textType": "plain"}
    assert request.headers["Ocp-Apim-Subscription-Key"] == "secret"
    assert request.headers["Ocp-Apim-Subscription-Region"] == "germanywestcentral"
    assert json.loads(request.content) == [{"Text": "Schmust gern."}]


async def test_microsoft_without_a_region_sends_no_region_header() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(
            200,
            json=[{"detectedLanguage": {"language": "EN"}, "translations": [{"text": "x"}]}],
        )

    assert (await _microsoft(handler, region="").translate("x", "de")).source == "en"
    assert "Ocp-Apim-Subscription-Region" not in seen[0].headers


async def test_microsoft_errors() -> None:
    def answer(code: int, body: object = None) -> MicrosoftTranslator:
        return _microsoft(lambda request: httpx.Response(code, json=body))

    with pytest.raises(QuotaExceeded):
        await answer(403, {"error": {"code": 403001, "message": "free quota"}}).translate("a", "de")
    for code in (400, 401, 403):  # wrong key, firewall, bad request: no retry
        with pytest.raises(PermanentJobError) as caught:
            await answer(code, {"error": {"code": code * 1000}}).translate("a", "de")
        assert not isinstance(caught.value, QuotaExceeded)
    with pytest.raises(PermanentJobError):
        await _microsoft(lambda request: httpx.Response(403, text="no json")).translate("a", "de")
    for code in (429, 503):  # retried by the queue
        with pytest.raises(httpx.HTTPStatusError):
            await answer(code).translate("a", "de")
