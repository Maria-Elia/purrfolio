from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends, HTTPException, Request
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.auth.sessions import SESSION_COOKIE, resolve_session
from purrfolio.config import Settings
from purrfolio.mail.sender import EmailSender
from purrfolio.models.user import User
from purrfolio.timeutil import utcnow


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


async def get_current_user_optional(request: Request, db: Db, settings: AppSettings) -> User | None:
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        return None
    return await resolve_session(db, token, settings=settings, now=utcnow())


OptionalUser = Annotated[User | None, Depends(get_current_user_optional)]


async def get_current_user(user: OptionalUser) -> User:
    if user is None:
        raise HTTPException(status_code=401, detail="Not logged in")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]
