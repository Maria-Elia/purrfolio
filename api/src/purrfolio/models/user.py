import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import Enum, String, func
from sqlalchemy.orm import Mapped, mapped_column

from purrfolio.db import Base, enum_values


class Role(StrEnum):
    OPERATOR = "operator"
    ADMIN = "admin"
    RESCUER = "rescuer"
    ADOPTER = "adopter"


class NotifyMode(StrEnum):
    """Which thread emails an admin gets. Only admins and the operator use it."""

    ALL = "all"  # new questions and unanswered reminders
    UNANSWERED = "unanswered"  # only unanswered reminders
    OFF = "off"


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(320), unique=True)
    name: Mapped[str | None] = mapped_column(String(100))
    role: Mapped[Role] = mapped_column(Enum(Role, name="user_role", values_callable=enum_values))
    language: Mapped[str] = mapped_column(String(2), default="de")
    active: Mapped[bool] = mapped_column(default=True)
    # When access was taken. Rescuers and admins are deleted 30 days later (nightly.py).
    deactivated_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    last_active_at: Mapped[datetime | None]
    notify_mode: Mapped[NotifyMode] = mapped_column(
        Enum(NotifyMode, name="notify_mode", values_callable=enum_values),
        default=NotifyMode.ALL,
        server_default=NotifyMode.ALL.value,
    )
    # Adopters only: a deletion date pinned by an admin. Replaces
    # "last activity + adopter_retention_days" and is not moved by activity.
    expiry_pinned_at: Mapped[datetime | None]
    # Adopters only: when the "your account will be deleted" email was queued.
    expiry_reminded_at: Mapped[datetime | None]
