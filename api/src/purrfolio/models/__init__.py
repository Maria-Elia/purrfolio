"""Import every model module so Base.metadata is complete (Alembic, tests)."""

from purrfolio.models import audit, user

__all__ = ["audit", "user"]
