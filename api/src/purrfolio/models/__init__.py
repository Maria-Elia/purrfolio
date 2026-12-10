"""Import every model module so Base.metadata is complete (Alembic, tests)."""

from purrfolio.models import user

__all__ = ["user"]
