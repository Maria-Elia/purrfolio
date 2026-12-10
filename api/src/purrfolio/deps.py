from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.config import Settings
from purrfolio.mail.sender import EmailSender


async def get_db(request: Request) -> AsyncIterator[AsyncSession]:
    # Routes commit explicitly; anything uncommitted is rolled back on close.
    async with request.app.state.sessionmaker() as session:
        yield session


def get_app_settings(request: Request) -> Settings:
    settings: Settings = request.app.state.settings
    return settings


def get_email_sender(request: Request) -> EmailSender:
    sender: EmailSender = request.app.state.email_sender
    return sender


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


Db = Annotated[AsyncSession, Depends(get_db)]
AppSettings = Annotated[Settings, Depends(get_app_settings)]
Mailer = Annotated[EmailSender, Depends(get_email_sender)]
