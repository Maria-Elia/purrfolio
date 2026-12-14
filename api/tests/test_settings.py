from collections.abc import Callable

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.config import Settings
from purrfolio.mail.sender import Email
from purrfolio.models.audit import AuditLog
from purrfolio.models.cat import Cat
from purrfolio.models.user import Role
from purrfolio.settings_store import get_value, public_settings
from tests.helpers import login_as, make_public_cat, make_user, set_setting


async def _login(client: AsyncClient, outbox: list[Email], db: AsyncSession, role: Role) -> None:
    email = f"{role.value}@example.com"
    await make_user(db, email, role)
    await login_as(client, outbox, email)


async def test_defaults_are_returned(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await _login(client, outbox, db, Role.ADMIN)
    r = await client.get("/api/settings")
    assert r.status_code == 200
    by_key = {s["key"]: s for s in r.json()}
    assert by_key["max_videos_per_cat"] == {
        "key": "max_videos_per_cat",
        "scope": "operator",
        "value": 3,
        "editable": False,
    }
    assert by_key["publish_mode"]["value"] == "auto"
    assert by_key["publish_mode"]["editable"] is True


async def test_admin_edits_org_setting(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await _login(client, outbox, db, Role.ADMIN)
    r = await client.put("/api/settings/publish_mode", json={"value": "review"})
    assert r.status_code == 200
    assert r.json()["value"] == "review"
    assert await get_value(db, "publish_mode") == "review"
    audit = (await db.execute(select(AuditLog).where(AuditLog.entity == "setting"))).scalar_one()
    assert audit.changes == {"publish_mode": ["auto", "review"]}


async def test_admin_cannot_edit_operator_setting(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await _login(client, outbox, db, Role.ADMIN)
    r = await client.put("/api/settings/max_videos_per_cat", json={"value": 10})
    assert r.status_code == 404
    assert await get_value(db, "max_videos_per_cat") == 3


async def test_operator_edits_operator_setting(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await _login(client, outbox, db, Role.OPERATOR)
    r = await client.put("/api/settings/max_videos_per_cat", json={"value": 5})
    assert r.status_code == 200
    assert await get_value(db, "max_videos_per_cat") == 5


async def test_invalid_value_is_rejected(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await _login(client, outbox, db, Role.OPERATOR)
    assert (
        await client.put("/api/settings/max_videos_per_cat", json={"value": -1})
    ).status_code == 422
    assert (
        await client.put("/api/settings/publish_mode", json={"value": "sometimes"})
    ).status_code == 422
    assert (
        await client.put("/api/settings/impressum_url", json={"value": "not a url"})
    ).status_code == 422


async def test_url_setting_round_trips_and_can_be_cleared(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await _login(client, outbox, db, Role.ADMIN)
    url = "https://www.hope-for-paws-kreta.de/impressum"
    assert (await client.put("/api/settings/impressum_url", json={"value": url})).json()[
        "value"
    ] == url
    assert (await client.put("/api/settings/impressum_url", json={"value": None})).json()[
        "value"
    ] is None


async def test_adoption_text_is_trimmed_public_and_can_be_cleared(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await _login(client, outbox, db, Role.ADMIN)
    text = "Schutzgebühr 250 Euro.\n\nDie Katze reist mit dem Flugpaten."
    saved = await client.put("/api/settings/adoption_text_de", json={"value": f"  {text}\n"})
    assert saved.json()["value"] == text
    assert (await client.get("/api/settings/public")).json()["adoption_text_de"] == text
    too_long = await client.put("/api/settings/adoption_text_en", json={"value": "x" * 4001})
    assert too_long.status_code == 422
    cleared = await client.put("/api/settings/adoption_text_de", json={"value": None})
    assert cleared.json()["value"] is None


async def test_unknown_key_is_404(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await _login(client, outbox, db, Role.OPERATOR)
    assert (await client.put("/api/settings/nope", json={"value": 1})).status_code == 404


async def test_rescuer_cannot_list_settings(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await _login(client, outbox, db, Role.RESCUER)
    assert (await client.get("/api/settings")).status_code == 404


async def test_public_settings_need_no_login(
    make_client: Callable[..., AsyncClient], settings: Settings
) -> None:
    r = await make_client(origin=None).get("/api/settings/public")
    assert r.status_code == 200
    assert r.json() == {
        "org_name": "Test Rescue",
        "source_url": None,
        "regions": settings.region_list,
        "vaccines": settings.vaccine_list,
        "impressum_url": None,
        "privacy_url": None,
        "publish_mode": "auto",
        "max_photos_per_cat": 10,
        "max_videos_per_cat": 3,
        "max_video_seconds": 30,
        "max_video_upload_mb": 200,
        "archive_video_grace_days": 30,
        "translation_enabled": False,
        "org_address": None,
        "privacy_email": None,
        "processors": [],
        "adopter_retention_days": 90,
        "session_days": 90,
        "adoption_text_de": None,
        "adoption_text_en": None,
        "translates": False,
        "translator": None,
        "analytics": None,
    }


async def test_public_cats_stay_public_when_review_starts(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await _login(client, outbox, db, Role.ADMIN)
    luna = await make_public_cat(db, None, name="Luna")
    hidden = await make_public_cat(db, None, name="Hidden", keep_hidden=True)

    async def gallery() -> list[str]:
        return [cat["name"] for cat in (await client.get("/api/gallery")).json()]

    async def switch(mode: str) -> None:
        r = await client.put("/api/settings/publish_mode", json={"value": mode})
        assert r.status_code == 200

    await switch("review")
    assert await gallery() == ["Luna"]

    maya = await make_public_cat(db, None, name="Maya")
    await switch("review")  # no change, so nothing is approved
    assert await gallery() == ["Luna"]
    assert (await client.post(f"/api/cats/{maya.id}/publish")).status_code == 200
    assert sorted(await gallery()) == ["Luna", "Maya"]

    approved = await db.execute(select(Cat.id).where(Cat.published_at.is_not(None)))
    assert set(approved.scalars()) == {luna.id, maya.id}
    assert hidden.id not in {luna.id, maya.id}


async def test_the_privacy_notice_mentions_translation_only_when_texts_are_sent(
    db: AsyncSession, settings: Settings
) -> None:
    deepl = settings.model_copy(update={"translation_provider": "deepl"})
    assert not (await public_settings(db, deepl)).translates
    await set_setting(db, "translation_enabled", True)
    assert (await public_settings(db, deepl)).translates
    assert (await public_settings(db, deepl)).translator == "deepl"
    assert not (await public_settings(db, settings)).translates
    assert (await public_settings(db, settings)).translator is None
    microsoft = settings.model_copy(update={"translation_provider": "microsoft"})
    assert (await public_settings(db, microsoft)).translator == "microsoft"


async def test_analytics_are_announced_for_the_consent_banner(
    db: AsyncSession, settings: Settings
) -> None:
    plausible = settings.model_copy(
        update={
            "analytics_provider": "plausible",
            "analytics_script_url": "https://plausible.io/js/script.js",
            "analytics_site_id": " katzen.example.org ",
        }
    )
    analytics = (await public_settings(db, plausible)).analytics
    assert analytics is not None
    assert analytics.model_dump() == {
        "provider": "plausible",
        "script_url": "https://plausible.io/js/script.js",
        "site_id": "katzen.example.org",
    }
