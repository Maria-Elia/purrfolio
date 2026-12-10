import hashlib
import hmac
import secrets
from datetime import datetime, timedelta

from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.config import Settings
from purrfolio.models.auth import LoginCode


def generate_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def hash_code(secret: str, email: str, code: str) -> str:
    """HMAC with the server secret: a leaked database alone can't be brute-forced."""
    return hmac.new(secret.encode(), f"{email}:{code}".encode(), hashlib.sha256).hexdigest()


async def issue_code(db: AsyncSession, *, email: str, settings: Settings, now: datetime) -> str:
    """Invalidate older unused codes for this email and store a new one. Caller commits."""
    await db.execute(
        update(LoginCode)
        .where(LoginCode.email == email, LoginCode.used_at.is_(None))
        .values(used_at=now)
    )
    code = generate_code()
    db.add(
        LoginCode(
            email=email,
            code_hash=hash_code(settings.secret_key, email, code),
            expires_at=now + timedelta(minutes=settings.login_code_minutes),
            attempts=0,
        )
    )
    return code
