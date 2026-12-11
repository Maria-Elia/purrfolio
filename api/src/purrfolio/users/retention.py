"""When adopter accounts are deleted. Computed, never stored: the pinned date if an
admin set one, otherwise the last activity plus adopter_retention_days."""

from datetime import datetime, timedelta

from sqlalchemy import ColumnElement, func

from purrfolio.models.user import Role, User

REMINDER_BEFORE = timedelta(days=7)


def adopter_expiry(user: User, retention_days: int) -> datetime | None:
    """None for everyone but adopters."""
    if user.role != Role.ADOPTER:
        return None
    if user.expiry_pinned_at is not None:
        return user.expiry_pinned_at
    return (user.last_active_at or user.created_at) + timedelta(days=retention_days)


def expiry_clause(retention_days: int) -> ColumnElement[datetime | None]:
    """adopter_expiry() as SQL. Only meaningful for adopters: filter by role too."""
    return func.coalesce(
        User.expiry_pinned_at,
        func.coalesce(User.last_active_at, User.created_at) + timedelta(days=retention_days),
    )
