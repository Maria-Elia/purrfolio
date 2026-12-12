"""when somebody lost access

Revision ID: 0010
Revises: 0009
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0010"
down_revision: str | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("users", sa.Column("deactivated_at", sa.DateTime(timezone=True)))
    # Their 30 days start now, so that nobody disappears the night after the update.
    op.execute("UPDATE users SET deactivated_at = now() WHERE NOT active")


def downgrade() -> None:
    op.drop_column("users", "deactivated_at")
