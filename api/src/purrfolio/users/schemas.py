import uuid

from pydantic import BaseModel, ConfigDict

from purrfolio.models.user import Role


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    name: str | None
    role: Role
    language: str
