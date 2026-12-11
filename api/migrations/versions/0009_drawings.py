"""a drawn cat instead of a photo

Revision ID: 0009
Revises: 0008
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0009"
down_revision: str | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

cat_drawing = postgresql.ENUM(
    "black",
    "black_white",
    "white",
    "grey",
    "tabby",
    "ginger",
    "ginger_white",
    "calico",
    "tortoiseshell",
    name="cat_drawing",
    create_type=False,
)


def upgrade() -> None:
    cat_drawing.create(op.get_bind())
    op.add_column("cats", sa.Column("drawing", cat_drawing))


def downgrade() -> None:
    op.drop_column("cats", "drawing")
    cat_drawing.drop(op.get_bind())
