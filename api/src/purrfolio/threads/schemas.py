"""Thread input and output. Adopters never see other adopters, and only the cat's
rescuer and the admins see an adopter's contact details."""

import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, StringConstraints

from purrfolio.models.cat import Drawing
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


class LastMessageOut(BaseModel):
    """The newest message, for the list. `body` is shortened to PREVIEW_LENGTH."""

    author: AuthorOut
    mine: bool
    body: str


class ThreadOut(BaseModel):
    id: uuid.UUID
    cat_id: uuid.UUID
    cat_name: str | None
    # The cat's first photo, or its drawing when it has none.
    cat_thumb_url: str | None
    cat_drawing: Drawing | None
    # For the cat's rescuer and the admins. None when the viewer is the adopter.
    adopter: AdopterOut | None
    created_at: datetime
    last_message_at: datetime
    # Since when the adopter waits for an answer. None = answered.
    waiting_since: datetime | None
    last_message: LastMessageOut | None
    # A message by someone else that the viewer hasn't opened yet.
    unread: bool


class ThreadDetailOut(ThreadOut):
    messages: list[MessageOut]
