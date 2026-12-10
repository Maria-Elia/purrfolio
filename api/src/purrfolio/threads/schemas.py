"""Thread input and output. Adopters never see other adopters, and only the cat's
rescuer and the admins see an adopter's contact details."""

import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, StringConstraints

from purrfolio.models.thread import MAX_MESSAGE_LENGTH

MessageText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_MESSAGE_LENGTH)
]
AuthorRole = Literal["adopter", "rescuer", "team"]


class MessageIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    body: MessageText


class AuthorOut(BaseModel):
    """Both fields are None when the author deleted their account."""

    name: str | None
    role: AuthorRole | None


class MessageOut(BaseModel):
    id: uuid.UUID
    author: AuthorOut
    mine: bool
    body: str
    created_at: datetime


class AdopterOut(BaseModel):
    id: uuid.UUID
    name: str | None
    email: str


class ThreadOut(BaseModel):
    id: uuid.UUID
    cat_id: uuid.UUID
    cat_name: str | None
    # For the cat's rescuer and the admins. None when the viewer is the adopter.
    adopter: AdopterOut | None
    created_at: datetime
    last_message_at: datetime
    # Since when the adopter waits for an answer. None = answered.
    waiting_since: datetime | None


class ThreadDetailOut(ThreadOut):
    messages: list[MessageOut]
