import hashlib
import secrets
import uuid
from datetime import datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.config import Settings
from purrfolio.models.auth import AuthSession
from purrfolio.models.user import User

SESSION_COOKIE = "purrfolio_session"
SLIDE_AFTER = timedelta(hours=1)  # extend expiry at most once per hour (fewer writes)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


async def create_session(db: AsyncSession, user: User, *, settings: Settings, now: datetime) -> str:
    """Store a new session and return the raw token for the cookie. Caller commits."""
    token = secrets.token_urlsafe(32)
    db.add(
        AuthSession(
            user_id=user.id,
            token_hash=hash_token(token),
            expires_at=now + timedelta(days=settings.session_days),
            last_used_at=now,
        )
    )
    user.last_active_at = now
    return token


async def resolve_session(
    db: AsyncSession, token: str, *, settings: Settings, now: datetime
) -> User | None:
    result = await db.execute(
        select(AuthSession, User)
        .join(User, User.id == AuthSession.user_id)
        .where(AuthSession.token_hash == hash_token(token), AuthSession.expires_at > now)
    )
    row = result.one_or_none()
    if row is None:
        return None
    session_row, user = row
    if not user.active:
        return None
    if now - session_row.last_used_at >= SLIDE_AFTER:
        session_row.last_used_at = now
        session_row.expires_at = now + timedelta(days=settings.session_days)
        user.last_active_at = now
        await db.commit()
    return user


async def revoke_session(db: AsyncSession, token: str) -> None:
    await db.execute(delete(AuthSession).where(AuthSession.token_hash == hash_token(token)))


async def revoke_user_sessions(db: AsyncSession, user_id: uuid.UUID) -> None:
    await db.execute(delete(AuthSession).where(AuthSession.user_id == user_id))
