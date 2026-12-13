import uuid
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from purrfolio.models.cat import (
    SETTABLE_STATUSES,
    CatStatus,
    DatePrecision,
    Drawing,
    LabResult,
    Neutered,
    Sex,
    TriState,
)
from purrfolio.models.media import MediaKind, MediaStatus

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]
ShortText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
MediumText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]
LongText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
Language = Literal["de", "en"]
Score = Annotated[int, Field(ge=1, le=5)]


class CatWrite(BaseModel):
    """Fields rescuers and admins edit. Defaults equal the database defaults:
    create applies every field, PATCH applies only the fields that were sent."""

    model_config = ConfigDict(extra="forbid")

    name: Name | None = None
    sex: Sex | None = None
    birth_date: date | None = None
    birth_date_precision: DatePrecision | None = None
    color: ShortText | None = None
    drawing: Drawing | None = None
    description: LongText | None = None
    description_lang: Language | None = None
    status: CatStatus = CatStatus.AVAILABLE
    available_from: date | None = None
    keep_hidden: bool = False
    neutered: Neutered = Neutered.UNKNOWN
    fiv: LabResult = LabResult.NOT_TESTED
    fiv_tested_at: date | None = None
    felv: LabResult = LabResult.NOT_TESTED
    felv_tested_at: date | None = None
    dewormed_at: date | None = None
    microchip: bool | None = None
    eu_passport: bool | None = None
    special_needs: MediumText | None = None
    energy: Score | None = None
    affection: Score | None = None
    personality: LongText | None = None
    personality_lang: Language | None = None
    good_with_cats: TriState = TriState.UNKNOWN
    good_with_dogs: TriState = TriState.UNKNOWN
    good_with_kids: TriState = TriState.UNKNOWN
    indoor_only: TriState = TriState.UNKNOWN
    region: Name | None = None
    travel_ready_date: date | None = None

    @field_validator("status")
    @classmethod
    def _settable_status(cls, value: CatStatus) -> CatStatus:
        if value not in SETTABLE_STATUSES:
            raise ValueError("Use 'Mark as adopted' or 'Mark as deceased' for this status")
        return value


EDITABLE_FIELDS: tuple[str, ...] = tuple(CatWrite.model_fields)


class VaccinationIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    vaccine: Name  # must be in Settings.vaccine_list; the route checks
    given_on: date


class VaccinationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    vaccine: str
    given_on: date


class MediaOut(BaseModel):
    """A photo or video. URLs are set once it is ready. For a photo `full_url` is the
    large photo; for a video it is the poster still."""

    id: uuid.UUID
    kind: MediaKind
    status: MediaStatus
    position: int
    duration_seconds: float | None
    thumb_url: str | None
    full_url: str | None
    video_url: str | None
    # See purrfolio.media.files.upload_ref.
    upload_ref: str | None = None


class MediaOrderIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    media_ids: list[uuid.UUID] = Field(max_length=100)


class GalleryCatOut(BaseModel):
    """What anyone may see about a public cat. No rescuer, no adoption details,
    no internal flags."""

    id: uuid.UUID
    name: str | None
    sex: Sex | None
    birth_date: date | None
    birth_date_precision: DatePrecision | None
    color: str | None
    drawing: Drawing | None
    description: str | None
    description_lang: str | None
    # Into the other language, once the worker has done it.
    description_translation: str | None
    status: CatStatus
    available_from: date | None
    neutered: Neutered
    fiv: LabResult
    fiv_tested_at: date | None
    felv: LabResult
    felv_tested_at: date | None
    dewormed_at: date | None
    microchip: bool | None
    eu_passport: bool | None
    special_needs: str | None
    energy: int | None
    affection: int | None
    personality: str | None
    personality_lang: str | None
    personality_translation: str | None
    good_with_cats: TriState
    good_with_dogs: TriState
    good_with_kids: TriState
    indoor_only: TriState
    region: str | None
    travel_ready_date: date | None
    vaccinations: list[VaccinationOut]
    media: list[MediaOut]


class CatOut(GalleryCatOut):
    """The full internal view for rescuers and admins."""

    rescuer_id: uuid.UUID | None
    rescuer_name: str | None
    keep_hidden: bool
    adopted_at: date | None
    deceased_at: date | None
    adoption_details: str | None  # None unless the viewer may see it
    created_at: datetime
    updated_at: datetime
    archived_at: datetime | None
    published_at: datetime | None
    is_public: bool
    completeness: int
    missing: list[str]
