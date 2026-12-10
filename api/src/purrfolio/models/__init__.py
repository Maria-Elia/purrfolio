"""Import every model module so Base.metadata is complete (Alembic, tests)."""

from purrfolio.models import audit, auth, cat, media, rate_limit, setting, user

__all__ = ["audit", "auth", "cat", "media", "rate_limit", "setting", "user"]
