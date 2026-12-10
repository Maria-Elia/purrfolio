import hashlib
import hmac
import secrets
from datetime import datetime, timedelta

from sqlalchemy import select, update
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


async def consume_code(
    db: AsyncSession, *, email: str, code: str, settings: Settings, now: datetime
) -> bool:
    """True if `code` is the current, unexpired, unused code for `email`.
    Wrong guesses increase the attempt counter. Caller commits either way."""
    result = await db.execute(
        select(LoginCode)
        .where(
            LoginCode.email == email,
            LoginCode.used_at.is_(None),
            LoginCode.expires_at > now,
        )
        .order_by(LoginCode.created_at.desc())
        .limit(1)
        .with_for_update()
    )
    row = result.scalar_one_or_none()
    if row is None or row.attempts >= settings.login_code_max_attempts:
        return False
    if not hmac.compare_digest(row.code_hash, hash_code(settings.secret_key, email, code)):
        row.attempts += 1
        return False
    row.used_at = now
    return True
