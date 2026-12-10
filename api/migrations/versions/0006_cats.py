"""cats, vaccinations and media

Revision ID: 0006
Revises: 0005
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0006"
down_revision: str | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _enum(name: str, *values: str) -> postgresql.ENUM:
    # create_type=False: the types are created once, explicitly, in upgrade().
    return postgresql.ENUM(*values, name=name, create_type=False)


cat_sex = _enum("cat_sex", "female", "male", "unknown")
date_precision = _enum("date_precision", "month", "day")
cat_status = _enum("cat_status", "available", "available_from", "reserved", "adopted", "deceased")
neutered_status = _enum("neutered_status", "yes", "no", "planned", "unknown")
lab_result = _enum("lab_result", "negative", "positive", "not_tested")
tri_state = _enum("tri_state", "yes", "no", "unknown")
media_kind = _enum("media_kind", "photo", "video")
media_status = _enum("media_status", "uploading", "processing", "ready", "failed")

ENUMS = (
    cat_sex,
    date_precision,
    cat_status,
    neutered_status,
    lab_result,
    tri_state,
    media_kind,
    media_status,
)


def _timestamp(name: str) -> sa.Column[object]:
    return sa.Column(name, sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False)


def upgrade() -> None:
    bind = op.get_bind()
    for enum in ENUMS:
        enum.create(bind)

    op.create_table(
        "cats",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "rescuer_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("name", sa.String(50), nullable=True),
        sa.Column("sex", cat_sex, nullable=True),
        sa.Column("birth_date", sa.Date(), nullable=True),
        sa.Column("birth_date_precision", date_precision, nullable=True),
        sa.Column("color", sa.String(100), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("description_lang", sa.String(2), nullable=True),
        sa.Column("status", cat_status, nullable=False),
        sa.Column("available_from", sa.Date(), nullable=True),
        sa.Column("keep_hidden", sa.Boolean(), nullable=False),
        sa.Column("neutered", neutered_status, nullable=False),
        sa.Column("fiv", lab_result, nullable=False),
        sa.Column("fiv_tested_at", sa.Date(), nullable=True),
        sa.Column("felv", lab_result, nullable=False),
        sa.Column("felv_tested_at", sa.Date(), nullable=True),
        sa.Column("dewormed_at", sa.Date(), nullable=True),
        sa.Column("microchip", sa.Boolean(), nullable=True),
        sa.Column("eu_passport", sa.Boolean(), nullable=True),
        sa.Column("special_needs", sa.String(1000), nullable=True),
        sa.Column("energy", sa.SmallInteger(), nullable=True),
        sa.Column("affection", sa.SmallInteger(), nullable=True),
        sa.Column("personality", sa.Text(), nullable=True),
        sa.Column("personality_lang", sa.String(2), nullable=True),
        sa.Column("good_with_cats", tri_state, nullable=False),
        sa.Column("good_with_dogs", tri_state, nullable=False),
        sa.Column("good_with_kids", tri_state, nullable=False),
        sa.Column("indoor_only", tri_state, nullable=False),
        sa.Column("region", sa.String(50), nullable=True),
        sa.Column("travel_ready_date", sa.Date(), nullable=True),
        sa.Column("adopted_at", sa.Date(), nullable=True),
        sa.Column("deceased_at", sa.Date(), nullable=True),
        sa.Column("adoption_details", sa.Text(), nullable=True),
        _timestamp("created_at"),
        _timestamp("updated_at"),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("energy BETWEEN 1 AND 5", name="ck_cats_energy"),
        sa.CheckConstraint("affection BETWEEN 1 AND 5", name="ck_cats_affection"),
    )
    op.create_index("ix_cats_rescuer_id", "cats", ["rescuer_id"])

    op.create_table(
        "vaccinations",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "cat_id",
            sa.Uuid(),
            sa.ForeignKey("cats.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("vaccine", sa.String(50), nullable=False),
        sa.Column("given_on", sa.Date(), nullable=False),
    )
    op.create_index("ix_vaccinations_cat_id", "vaccinations", ["cat_id"])

    op.create_table(
        "media",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "cat_id",
            sa.Uuid(),
            sa.ForeignKey("cats.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("kind", media_kind, nullable=False),
        sa.Column("status", media_status, nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        _timestamp("created_at"),
    )
    op.create_index("ix_media_cat_id", "media", ["cat_id"])


def downgrade() -> None:
    op.drop_table("media")
    op.drop_table("vaccinations")
    op.drop_table("cats")
    bind = op.get_bind()
    for enum in reversed(ENUMS):
        enum.drop(bind)
