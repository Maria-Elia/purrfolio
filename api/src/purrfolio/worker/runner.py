"""Runs jobs one at a time. NOTIFY wakes the runner at once; a poll every POLL_SECONDS
picks up retries and scheduled jobs, whose time comes without any NOTIFY."""

import asyncio
import contextlib
import logging
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from purrfolio.jobs import (
    PermanentJobError,
    claim,
    complete,
    ensure_hourly,
    ensure_nightly,
    fail,
    listen,
)
from purrfolio.timeutil import utcnow

log = logging.getLogger("purrfolio.worker")

POLL_SECONDS = 60

Step = Callable[[AsyncSession, dict[str, Any]], Awaitable[None]]


@dataclass(frozen=True)
class JobHandler:
    run: Step
    # Called once after the last failed try, in a fresh transaction (e.g. mark media failed).
    give_up: Step | None = None


async def run_once(
    sessionmaker: async_sessionmaker[AsyncSession],
    handlers: Mapping[str, JobHandler],
    *,
    now: Callable[[], datetime] = utcnow,
) -> bool:
    """Run the next due job, if any. Returns False when there was nothing to do."""
    async with sessionmaker() as db:
        job = await claim(db, now=now())
        if job is None:
            return False
        # Plain values: after a rollback the ORM object can't be read without a query.
        job_id, job_type, payload = job.id, job.type, dict(job.payload)
        handler = handlers.get(job_type)
        try:
            if handler is None:
                raise PermanentJobError(f"No handler for job type {job_type!r}")
            await handler.run(db, payload)
            await complete(db, job_id)
            await db.commit()
        except Exception as exc:
            await db.rollback()
            permanent = isinstance(exc, PermanentJobError)
            log.warning("Job %s (%s) failed: %s", job_id, job_type, exc, exc_info=not permanent)
            gave_up = await fail(db, job_id, str(exc), permanent=permanent, now=now())
            if gave_up and handler is not None and handler.give_up is not None:
                await handler.give_up(db, payload)
            await db.commit()
    return True


async def run_forever(
    sessionmaker: async_sessionmaker[AsyncSession],
    handlers: Mapping[str, JobHandler],
    database_url: str,
) -> None:
    wake = asyncio.Event()
    listener = await listen(database_url, wake)
    log.info("Worker started")
    try:
        while True:
            wake.clear()  # before working: a NOTIFY during the work wakes the next wait
            async with sessionmaker() as db:
                await ensure_nightly(db, now=utcnow())
                await ensure_hourly(db, now=utcnow())
                await db.commit()
            while await run_once(sessionmaker, handlers):
                pass
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(wake.wait(), timeout=POLL_SECONDS)
    finally:
        await listener.close()
