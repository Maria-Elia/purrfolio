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


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(320), unique=True)
    name: Mapped[str | None] = mapped_column(String(100))
    role: Mapped[Role] = mapped_column(Enum(Role, name="user_role", values_callable=enum_values))
    language: Mapped[str] = mapped_column(String(2), default="de")
    active: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    last_active_at: Mapped[datetime | None]
