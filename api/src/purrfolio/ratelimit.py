from datetime import UTC, datetime, timedelta

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.models.rate_limit import RateLimit


def window_start(now: datetime, window: timedelta) -> datetime:
    seconds = int(window.total_seconds())
    epoch = int(now.timestamp())
    return datetime.fromtimestamp(epoch - epoch % seconds, tz=UTC)


async def hit(db: AsyncSession, key: str, *, limit: int, window: timedelta, now: datetime) -> bool:
    """Count one request for `key` in the current fixed window.
    Returns False once the limit is exceeded. The caller commits."""
    stmt = (
        insert(RateLimit)
        .values(key=key, window_start=window_start(now, window), count=1)
        .on_conflict_do_update(
            index_elements=[RateLimit.key, RateLimit.window_start],
            set_={"count": RateLimit.count + 1},
        )
        .returning(RateLimit.count)
    )
    count = (await db.execute(stmt)).scalar_one()
    return count <= limit
