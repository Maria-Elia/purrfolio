"""translated cat texts and monthly usage

Revision ID: 0011
Revises: 0010
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0011"
down_revision: str | None = "0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("cats", sa.Column("description_translation", sa.Text()))
    op.add_column("cats", sa.Column("personality_translation", sa.Text()))
    op.create_table(
        "translation_usage",
        sa.Column("month", sa.String(7), primary_key=True),
        sa.Column("characters", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("cap_notified", sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade() -> None:
    op.drop_table("translation_usage")
    op.drop_column("cats", "personality_translation")
    op.drop_column("cats", "description_translation")
