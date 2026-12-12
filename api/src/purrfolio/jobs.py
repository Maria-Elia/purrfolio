"""A job queue in Postgres.

Producers call enqueue() inside their own transaction, so a job exists exactly when the
change that caused it commits, and the NOTIFY reaches the worker only after that commit.
The worker claims jobs with FOR UPDATE SKIP LOCKED, so two workers never take the same
job. A lease (`locked_until`) hands a job to the next worker if the one running it dies."""

import asyncio
import uuid
from datetime import datetime, timedelta
from enum import StrEnum
from typing import Any

import asyncpg
from sqlalchemy import and_, delete, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from purrfolio.models.job import ACTIVE_JOB, Job, JobStatus
from purrfolio.timeutil import utcnow

CHANNEL = "purrfolio_jobs"
LEASE = timedelta(minutes=15)
RETRY_DELAYS = (timedelta(minutes=1), timedelta(minutes=5), timedelta(minutes=30))
NIGHTLY_HOUR_UTC = 1  # 03:00 or 04:00 on Crete
MAX_ERROR_LENGTH = 2000


class JobType(StrEnum):
    PROCESS_MEDIA = "process_media"
    NIGHTLY = "nightly"
    SEND_EMAIL = "send_email"
    HOURLY = "hourly"
    TRANSLATE = "translate"


class PermanentJobError(Exception):
    """The job can never succeed (for example a fake video file): fail without retries."""


async def enqueue(
    db: AsyncSession,
    type_: JobType,
    payload: dict[str, Any] | None = None,
    *,
    run_at: datetime | None = None,
    dedupe_key: str | None = None,
    notify: bool = True,
) -> None:
    """Add a job. With a dedupe_key nothing is added while an active job with that key
    exists. The caller commits."""
    stmt = insert(Job).values(
        type=type_.value,
        payload=payload or {},
        run_at=run_at or utcnow(),
        dedupe_key=dedupe_key,
    )
    if dedupe_key is not None:
        stmt = stmt.on_conflict_do_nothing(index_elements=[Job.dedupe_key], index_where=ACTIVE_JOB)
    await db.execute(stmt)
    if notify:
        await db.execute(select(func.pg_notify(CHANNEL, type_.value)))


async def claim(db: AsyncSession, *, now: datetime) -> Job | None:
    """Lock and return the next due job, or a running one whose lease ran out. Commits,
    so the claim is visible to other workers before the job runs."""
    pending = aliased(Job)  # an alias, so the subquery isn't correlated with the UPDATE
    next_id = (
        select(pending.id)
        .where(
            or_(
                and_(pending.status == JobStatus.QUEUED, pending.run_at <= now),
                and_(pending.status == JobStatus.RUNNING, pending.locked_until < now),
            )
        )
        .order_by(pending.run_at)
        .limit(1)
        .with_for_update(skip_locked=True)
        .scalar_subquery()
    )
    stmt = (
        update(Job)
        .where(Job.id == next_id)
        .values(status=JobStatus.RUNNING, attempts=Job.attempts + 1, locked_until=now + LEASE)
        .returning(Job)
        # populate_existing: a job already in this session's identity map gets fresh values.
        .execution_options(synchronize_session=False, populate_existing=True)
    )
    job = (await db.execute(stmt)).scalar_one_or_none()
    await db.commit()
    return job


async def complete(db: AsyncSession, job_id: uuid.UUID) -> None:
    """Finished jobs are deleted. The caller commits."""
    await db.execute(delete(Job).where(Job.id == job_id))


async def fail(
    db: AsyncSession, job_id: uuid.UUID, error: str, *, permanent: bool, now: datetime
) -> bool:
    """Schedule the next try, or give up. Returns True when the job failed for good.
    The caller commits."""
    job = await db.get(Job, job_id, populate_existing=True)
    if job is None:
        return True
    retries_used = job.attempts - 1
    job.last_error = error[:MAX_ERROR_LENGTH]
    job.locked_until = None
    if permanent or retries_used >= len(RETRY_DELAYS):
        job.status = JobStatus.FAILED
        return True
    job.status = JobStatus.QUEUED
    job.run_at = now + RETRY_DELAYS[retries_used]
    return False


def next_nightly(now: datetime) -> datetime:
    run = now.replace(hour=NIGHTLY_HOUR_UTC, minute=0, second=0, microsecond=0)
    return run if run > now else run + timedelta(days=1)


async def ensure_nightly(db: AsyncSession, *, now: datetime) -> None:
    """Make sure the next nightly run is queued. Cheap and idempotent; no NOTIFY, because
    the job lies in the future. The caller commits."""
    await enqueue(
        db,
        JobType.NIGHTLY,
        run_at=next_nightly(now),
        dedupe_key=JobType.NIGHTLY.value,
        notify=False,
    )


def next_hour(now: datetime) -> datetime:
    return now.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)


async def ensure_hourly(db: AsyncSession, *, now: datetime) -> None:
    """Make sure the next hourly run is queued, like ensure_nightly. The caller commits."""
    await enqueue(
        db,
        JobType.HOURLY,
        run_at=next_hour(now),
        dedupe_key=JobType.HOURLY.value,
        notify=False,
    )


async def listen(database_url: str, wake: asyncio.Event) -> Any:
    """Open a dedicated connection that sets `wake` on every job NOTIFY.
    Returns the asyncpg connection; the caller closes it."""
    dsn = make_url(database_url).set(drivername="postgresql").render_as_string(hide_password=False)
    connection = await asyncpg.connect(dsn)
    await connection.add_listener(CHANNEL, lambda *_: wake.set())
    return connection
