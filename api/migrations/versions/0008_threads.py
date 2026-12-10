"""threads, messages, user notification and expiry columns

Revision ID: 0008
Revises: 0007
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0008"
down_revision: str | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

notify_mode = postgresql.ENUM("all", "unanswered", "off", name="notify_mode", create_type=False)


def upgrade() -> None:
    notify_mode.create(op.get_bind())
    op.add_column(
        "users", sa.Column("notify_mode", notify_mode, server_default="all", nullable=False)
    )
    op.add_column("users", sa.Column("expiry_pinned_at", sa.DateTime(timezone=True)))
    op.add_column("users", sa.Column("expiry_reminded_at", sa.DateTime(timezone=True)))

    op.create_table(
        "threads",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "cat_id", sa.Uuid(), sa.ForeignKey("cats.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "adopter_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "last_message_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("waiting_since", sa.DateTime(timezone=True)),
        sa.Column("reminded_at", sa.DateTime(timezone=True)),
        sa.UniqueConstraint("cat_id", "adopter_id", name="threads_cat_id_adopter_id_key"),
    )
    op.create_index("ix_threads_adopter_id", "threads", ["adopter_id"])

    op.create_table(
        "messages",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "thread_id",
            sa.Uuid(),
            sa.ForeignKey("threads.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("author_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint("char_length(body) BETWEEN 1 AND 1000", name="ck_messages_body_length"),
    )
    op.create_index("ix_messages_thread_id_created_at", "messages", ["thread_id", "created_at"])


def downgrade() -> None:
    op.drop_table("messages")
    op.drop_table("threads")
    for column in ("expiry_reminded_at", "expiry_pinned_at", "notify_mode"):
        op.drop_column("users", column)
    notify_mode.drop(op.get_bind())
