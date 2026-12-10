import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import Double, Enum, ForeignKey, String, func
from sqlalchemy.orm import Mapped, mapped_column

from purrfolio.db import Base, enum_values


class MediaKind(StrEnum):
    PHOTO = "photo"
    VIDEO = "video"


class MediaStatus(StrEnum):
    UPLOADING = "uploading"
    PROCESSING = "processing"
    READY = "ready"
    FAILED = "failed"


class Media(Base):
    """A photo or video of a cat.

    `upload_id` names the original upload in tusd's folder. It is a secret (whoever knows
    it can append to an unfinished upload), so it never appears in API output.
    `file_key` names the processed files that are served (see purrfolio.media.files)."""

    __tablename__ = "media"
    __mapper_args__ = {"eager_defaults": True}

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    cat_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cats.id", ondelete="CASCADE"), index=True)
    kind: Mapped[MediaKind] = mapped_column(
        Enum(MediaKind, name="media_kind", values_callable=enum_values)
    )
    status: Mapped[MediaStatus] = mapped_column(
        Enum(MediaStatus, name="media_status", values_callable=enum_values)
    )
    position: Mapped[int] = mapped_column(default=0)
    uploaded_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    upload_id: Mapped[str | None] = mapped_column(String(32), unique=True)
    file_key: Mapped[str | None] = mapped_column(String(32), unique=True)
    duration_seconds: Mapped[float | None] = mapped_column(Double)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
