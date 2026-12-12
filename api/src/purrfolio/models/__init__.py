"""Import every model module so Base.metadata is complete (Alembic, tests)."""

from purrfolio.models import (
    audit,
    auth,
    cat,
    job,
    media,
    rate_limit,
    setting,
    thread,
    translation,
    user,
)

__all__ = [
    "audit",
    "auth",
    "cat",
    "job",
    "media",
    "rate_limit",
    "setting",
    "thread",
    "translation",
    "user",
]
