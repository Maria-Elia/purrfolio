"""media pipeline: media columns and jobs

Revision ID: 0007
Revises: 0006
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

job_status = postgresql.ENUM("queued", "running", "failed", name="job_status", create_type=False)


def upgrade() -> None:
    op.add_column("media", sa.Column("uploaded_by", sa.Uuid(), nullable=True))
    op.add_column("media", sa.Column("upload_id", sa.String(32), nullable=True))
    op.add_column("media", sa.Column("file_key", sa.String(32), nullable=True))
    op.add_column("media", sa.Column("duration_seconds", sa.Double(), nullable=True))
    op.create_foreign_key(
        "media_uploaded_by_fkey",
        "media",
        "users",
        ["uploaded_by"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_unique_constraint("media_upload_id_key", "media", ["upload_id"])
    op.create_unique_constraint("media_file_key_key", "media", ["file_key"])

    job_status.create(op.get_bind())
    op.create_table(
        "jobs",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("type", sa.String(50), nullable=False),
        sa.Column("payload", postgresql.JSONB(), nullable=False),
        sa.Column("status", job_status, nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column(
            "run_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column("locked_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column("dedupe_key", sa.String(100), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
    )
    op.create_index("ix_jobs_status_run_at", "jobs", ["status", "run_at"])
    op.create_index(
        "uq_jobs_dedupe_key_active",
        "jobs",
        ["dedupe_key"],
        unique=True,
        postgresql_where=sa.text("status IN ('queued', 'running')"),
    )


def downgrade() -> None:
    op.drop_table("jobs")
    job_status.drop(op.get_bind())
    op.drop_constraint("media_file_key_key", "media", type_="unique")
    op.drop_constraint("media_upload_id_key", "media", type_="unique")
    op.drop_constraint("media_uploaded_by_fkey", "media", type_="foreignkey")
    for column in ("duration_seconds", "file_key", "upload_id", "uploaded_by"):
        op.drop_column("media", column)
