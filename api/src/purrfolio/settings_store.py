"""Runtime settings. Operator settings affect cost (only the operator may change them);
org settings affect content (admins may change them)."""

from dataclasses import dataclass
from enum import StrEnum
from typing import Annotated, Any, Literal

from fastapi import APIRouter, HTTPException
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    HttpUrl,
    StringConstraints,
    TypeAdapter,
    ValidationError,
)
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.audit import record_audit
from purrfolio.deps import AppSettings, CurrentUser, Db
from purrfolio.errors import not_found
from purrfolio.models.setting import Setting
from purrfolio.models.user import User
from purrfolio.policy import Action, can


class SettingScope(StrEnum):
    OPERATOR = "operator"
    ORG = "org"


@dataclass(frozen=True)
class SettingDef:
    scope: SettingScope
    default: Any
    adapter: TypeAdapter[Any]


def _setting(scope: SettingScope, default: Any, type_: Any) -> SettingDef:
    return SettingDef(scope=scope, default=default, adapter=TypeAdapter(type_))


def _int(lo: int, hi: int) -> Any:
    return Annotated[int, Field(ge=lo, le=hi)]


# A longer text by the org. Empty means: not shown.
_Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]

OP, ORG = SettingScope.OPERATOR, SettingScope.ORG

REGISTRY: dict[str, SettingDef] = {
    "max_photos_per_cat": _setting(OP, 10, _int(1, 50)),
    "max_videos_per_cat": _setting(OP, 3, _int(0, 10)),
    "max_video_seconds": _setting(OP, 30, _int(5, 120)),
    "max_video_upload_mb": _setting(OP, 200, _int(10, 2000)),
    "adopter_retention_days": _setting(OP, 90, _int(7, 730)),
    "archive_video_grace_days": _setting(OP, 30, _int(0, 365)),
    "translation_enabled": _setting(OP, False, bool),
    "translation_monthly_char_cap": _setting(OP, 400_000, _int(0, 10_000_000)),
    "publish_mode": _setting(ORG, "auto", Literal["auto", "review"]),
    "impressum_url": _setting(ORG, None, HttpUrl | None),
    "privacy_url": _setting(ORG, None, HttpUrl | None),
    "unanswered_thread_hours": _setting(ORG, 48, _int(1, 720)),
    # How an adoption works: fee, contract, travel. Shown on every cat page.
    "adoption_text_de": _setting(ORG, None, _Text | None),
    "adoption_text_en": _setting(ORG, None, _Text | None),
}

# Shown to anyone: legal links, publish mode, and the upload limits the phone
# checks before it starts an upload.
PUBLIC_KEYS = (
    "impressum_url",
    "privacy_url",
    "publish_mode",
    "max_photos_per_cat",
    "max_videos_per_cat",
    "max_video_seconds",
    "max_video_upload_mb",
    "archive_video_grace_days",
    "translation_enabled",
    "adopter_retention_days",
    "adoption_text_de",
    "adoption_text_en",
)


class UnknownSetting(KeyError):
    pass


def _definition(key: str) -> SettingDef:
    try:
        return REGISTRY[key]
    except KeyError:
        raise UnknownSetting(key) from None


async def get_value(db: AsyncSession, key: str) -> Any:
    definition = _definition(key)
    row = await db.get(Setting, key)
    return row.value if row is not None else definition.default


async def get_all(db: AsyncSession) -> dict[str, Any]:
    stored = {s.key: s.value for s in (await db.execute(select(Setting))).scalars()}
    return {key: stored.get(key, d.default) for key, d in REGISTRY.items()}


async def set_value(db: AsyncSession, key: str, raw: Any, *, actor: User) -> Any:
    """Validate and store a value. Raises UnknownSetting or ValidationError. Caller commits."""
    definition = _definition(key)
    value = definition.adapter.dump_python(definition.adapter.validate_python(raw), mode="json")
    row = await db.get(Setting, key)
    old = row.value if row is not None else definition.default
    if row is None:
        db.add(Setting(key=key, value=value))
    else:
        row.value = value
    await record_audit(
        db,
        actor=actor,
        entity="setting",
        entity_id=key,
        action="update",
        changes={key: [old, value]},
    )
    return value


def _edit_action(scope: SettingScope) -> Action:
    return (
        Action.EDIT_OPERATOR_SETTINGS
        if scope == SettingScope.OPERATOR
        else Action.EDIT_ORG_SETTINGS
    )


router = APIRouter(prefix="/api/settings", tags=["settings"])


class SettingOut(BaseModel):
    key: str
    scope: SettingScope
    value: Any
    editable: bool


class SettingIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    value: Any


@router.get("")
async def list_settings(db: Db, actor: CurrentUser) -> list[SettingOut]:
    if not can(actor, Action.VIEW_SETTINGS):
        raise not_found()
    values = await get_all(db)
    return [
        SettingOut(
            key=key, scope=d.scope, value=values[key], editable=can(actor, _edit_action(d.scope))
        )
        for key, d in REGISTRY.items()
    ]


class AnalyticsOut(BaseModel):
    provider: Literal["plausible", "umami", "goatcounter"]
    script_url: str
    site_id: str


class PublicSettingsOut(BaseModel):
    org_name: str
    # The source code of this installation (AGPL). Empty in development.
    source_url: str | None
    regions: list[str]
    vaccines: list[str]
    impressum_url: str | None
    privacy_url: str | None
    publish_mode: Literal["auto", "review"]
    max_photos_per_cat: int
    max_videos_per_cat: int
    max_video_seconds: int
    max_video_upload_mb: int
    archive_video_grace_days: int
    # The cat form warns that texts go to the translation provider.
    translation_enabled: bool
    # For the privacy notice.
    org_address: str | None
    privacy_email: str | None
    processors: list[str]
    adopter_retention_days: int
    session_days: int
    # How an adoption works, written by the org. The page falls back to the other language.
    adoption_text_de: str | None
    adoption_text_en: str | None
    # Cat texts really go to a translation service.
    translates: bool
    # Which one, for the privacy page and the hints. None: no provider set up.
    translator: Literal["deepl", "microsoft"] | None
    # Visitor statistics; the app asks for consent first. None: no banner.
    analytics: AnalyticsOut | None


@router.get("/public")
async def public_settings(db: Db, settings: AppSettings) -> PublicSettingsOut:
    values = await get_all(db)
    return PublicSettingsOut(
        org_name=settings.org_name,
        source_url=settings.source_url or None,
        regions=settings.region_list,
        vaccines=settings.vaccine_list,
        org_address=settings.org_address.strip() or None,
        privacy_email=settings.privacy_email.strip() or None,
        processors=settings.processor_list,
        session_days=settings.session_days,
        translates=settings.translation_provider != "none" and bool(values["translation_enabled"]),
        translator=None
        if settings.translation_provider == "none"
        else settings.translation_provider,
        analytics=None
        if settings.analytics_provider == "none"
        else AnalyticsOut(
            provider=settings.analytics_provider,
            script_url=settings.analytics_script_url,
            site_id=settings.analytics_site_id.strip(),
        ),
        **{key: values[key] for key in PUBLIC_KEYS},
    )


@router.put("/{key}")
async def update_setting(key: str, body: SettingIn, db: Db, actor: CurrentUser) -> SettingOut:
    definition = REGISTRY.get(key)
    if definition is None or not can(actor, _edit_action(definition.scope)):
        raise not_found()
    # Here, because visibility.py needs this module.
    from purrfolio.cats.visibility import approve_public_cats

    old = await get_value(db, key)
    try:
        value = await set_value(db, key, body.value, actor=actor)
    except ValidationError:
        raise HTTPException(status_code=422, detail="Invalid value for this setting") from None
    if key == "publish_mode" and (old, value) == ("auto", "review"):
        await approve_public_cats(db)
    await db.commit()
    return SettingOut(key=key, scope=definition.scope, value=value, editable=True)
