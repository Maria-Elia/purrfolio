from datetime import UTC, datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.ratelimit import hit

WINDOW = timedelta(minutes=15)


async def test_allows_up_to_limit_then_blocks(db: AsyncSession) -> None:
    now = datetime(2026, 12, 10, 12, 1, tzinfo=UTC)
    results = [await hit(db, "k", limit=3, window=WINDOW, now=now) for _ in range(4)]
    assert results == [True, True, True, False]


async def test_next_window_resets(db: AsyncSession) -> None:
    now = datetime(2026, 12, 10, 12, 1, tzinfo=UTC)
    for _ in range(3):
        await hit(db, "k", limit=3, window=WINDOW, now=now)
    assert await hit(db, "k", limit=3, window=WINDOW, now=now + WINDOW) is True


async def test_keys_are_independent(db: AsyncSession) -> None:
    now = datetime(2026, 12, 10, 12, 1, tzinfo=UTC)
    for _ in range(3):
        await hit(db, "a", limit=3, window=WINDOW, now=now)
    assert await hit(db, "b", limit=3, window=WINDOW, now=now) is True
