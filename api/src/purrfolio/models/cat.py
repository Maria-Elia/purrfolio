import uuid
from datetime import date, datetime
from enum import StrEnum

from sqlalchemy import CheckConstraint, Enum, ForeignKey, SmallInteger, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from purrfolio.db import Base, enum_values


class Sex(StrEnum):
    FEMALE = "female"
    MALE = "male"
    UNKNOWN = "unknown"


class DatePrecision(StrEnum):
    MONTH = "month"
    DAY = "day"


class CatStatus(StrEnum):
    AVAILABLE = "available"
    AVAILABLE_FROM = "available_from"
    RESERVED = "reserved"
    ADOPTED = "adopted"
    DECEASED = "deceased"


# Statuses rescuers and admins set directly. Adopted/deceased only via the lifecycle actions.
SETTABLE_STATUSES = frozenset({CatStatus.AVAILABLE, CatStatus.AVAILABLE_FROM, CatStatus.RESERVED})


class Neutered(StrEnum):
    YES = "yes"
    NO = "no"
    PLANNED = "planned"
    UNKNOWN = "unknown"


class LabResult(StrEnum):
    NEGATIVE = "negative"
    POSITIVE = "positive"
    NOT_TESTED = "not_tested"


class TriState(StrEnum):
    YES = "yes"
    NO = "no"
    UNKNOWN = "unknown"


class Drawing(StrEnum):
    """The drawn cat that stands in for a missing photo. web/public/drawings has the files."""

    BLACK = "black"
    BLACK_WHITE = "black_white"
    WHITE = "white"
    GREY = "grey"
    TABBY = "tabby"
    GINGER = "ginger"
    GINGER_WHITE = "ginger_white"
    CALICO = "calico"
    TORTOISESHELL = "tortoiseshell"


def _enum(enum_cls: type[StrEnum], name: str) -> Enum:
    return Enum(enum_cls, name=name, values_callable=enum_values)


# Shared column types: one Postgres enum type used by several columns.
LAB_RESULT = _enum(LabResult, "lab_result")
TRI_STATE = _enum(TriState, "tri_state")


class Cat(Base):
    __tablename__ = "cats"
    __table_args__ = (
        CheckConstraint("energy BETWEEN 1 AND 5", name="ck_cats_energy"),
        CheckConstraint("affection BETWEEN 1 AND 5", name="ck_cats_affection"),
    )
    # Load server-generated values (created_at, updated_at) with RETURNING,
    # so they never trigger a lazy load in async code.
    __mapper_args__ = {"eager_defaults": True}

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    rescuer_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True
    )

    # Basics
    name: Mapped[str | None] = mapped_column(String(50))
    # None = not filled out (blocks publishing); Sex.UNKNOWN = "we can't tell yet".
    sex: Mapped[Sex | None] = mapped_column(_enum(Sex, "cat_sex"))
    birth_date: Mapped[date | None]
    birth_date_precision: Mapped[DatePrecision | None] = mapped_column(
        _enum(DatePrecision, "date_precision")
    )
    color: Mapped[str | None] = mapped_column(String(100))
    drawing: Mapped[Drawing | None] = mapped_column(_enum(Drawing, "cat_drawing"))
    description: Mapped[str | None] = mapped_column(Text)
    description_lang: Mapped[str | None] = mapped_column(String(2))
    # Into the other language. Cleared whenever the text or its language changes.
    description_translation: Mapped[str | None] = mapped_column(Text)

    # Status
    status: Mapped[CatStatus] = mapped_column(
        _enum(CatStatus, "cat_status"), default=CatStatus.AVAILABLE
    )
    available_from: Mapped[date | None]
    keep_hidden: Mapped[bool] = mapped_column(default=False)

    # Health
    neutered: Mapped[Neutered] = mapped_column(
        _enum(Neutered, "neutered_status"), default=Neutered.UNKNOWN
    )
    fiv: Mapped[LabResult] = mapped_column(LAB_RESULT, default=LabResult.NOT_TESTED)
    fiv_tested_at: Mapped[date | None]
    felv: Mapped[LabResult] = mapped_column(LAB_RESULT, default=LabResult.NOT_TESTED)
    felv_tested_at: Mapped[date | None]
    dewormed_at: Mapped[date | None]
    microchip: Mapped[bool | None]
    eu_passport: Mapped[bool | None]
    special_needs: Mapped[str | None] = mapped_column(String(1000))

    # Personality
    energy: Mapped[int | None] = mapped_column(SmallInteger)
    affection: Mapped[int | None] = mapped_column(SmallInteger)
    personality: Mapped[str | None] = mapped_column(Text)
    personality_lang: Mapped[str | None] = mapped_column(String(2))
    personality_translation: Mapped[str | None] = mapped_column(Text)

    # Compatibility
    good_with_cats: Mapped[TriState] = mapped_column(TRI_STATE, default=TriState.UNKNOWN)
    good_with_dogs: Mapped[TriState] = mapped_column(TRI_STATE, default=TriState.UNKNOWN)
    good_with_kids: Mapped[TriState] = mapped_column(TRI_STATE, default=TriState.UNKNOWN)
    indoor_only: Mapped[TriState] = mapped_column(TRI_STATE, default=TriState.UNKNOWN)

    # Location and adoption
    region: Mapped[str | None] = mapped_column(String(50))
    travel_ready_date: Mapped[date | None]
    adopted_at: Mapped[date | None]
    deceased_at: Mapped[date | None]
    adoption_details: Mapped[str | None] = mapped_column(Text)

    # System
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())
    archived_at: Mapped[datetime | None]
    published_at: Mapped[datetime | None]


class Vaccination(Base):
    __tablename__ = "vaccinations"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    cat_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cats.id", ondelete="CASCADE"), index=True)
    # One of Settings.vaccine_list at the time of writing (checked by the API).
    vaccine: Mapped[str] = mapped_column(String(50))
    given_on: Mapped[date]
