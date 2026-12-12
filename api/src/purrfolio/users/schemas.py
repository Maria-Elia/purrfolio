import uuid
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, StringConstraints

from purrfolio.models.user import NotifyMode, Role

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    name: str | None
    role: Role
    language: str
    notify_mode: NotifyMode


class MeOut(UserOut):
    # Adopters: when the account will be deleted unless they come back. Others: None.
    expires_at: datetime | None


class UserAdminOut(BaseModel):
    id: uuid.UUID
    email: str
    name: str | None
    role: Role
    language: str
    active: bool
    created_at: datetime
    last_active_at: datetime | None
    expires_at: datetime | None
    expiry_pinned: bool
    # Rescuers and admins without access: when the account will be deleted.
    deletes_at: datetime | None
    # Cats they look after. Archived ones don't count.
    cat_count: int


class InviteOut(UserOut):
    mail_sent: bool


class ProfileIn(BaseModel):
    """Every field is optional; a field that is sent must not be null."""

    model_config = ConfigDict(extra="forbid")
    name: Name | None = None
    language: Literal["de", "en"] | None = None
    notify_mode: NotifyMode | None = None


class ExpiryIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    # The account is deleted in the first nightly run on or after this day.
    # None removes the pin.
    expires_on: date | None
