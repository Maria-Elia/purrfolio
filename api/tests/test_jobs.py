import asyncio
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from purrfolio.db import make_sessionmaker
from purrfolio.jobs import (
    LEASE,
    JobType,
    claim,
    complete,
    enqueue,
    ensure_nightly,
    fail,
    listen,
    next_nightly,
)
from purrfolio.models.job import Job, JobStatus

NOW = datetime(2026, 12, 10, 12, 0, tzinfo=UTC)


async def _job(db: AsyncSession, job_id: uuid.UUID) -> Job:
    job = await db.get(Job, job_id, populate_existing=True)
    assert job is not None
    return job


async def _count(db: AsyncSession) -> int:
    return await db.scalar(select(func.count()).select_from(Job)) or 0


async def test_enqueued_job_is_claimed_once(db: AsyncSession) -> None:
    await enqueue(db, JobType.PROCESS_MEDIA, {"media_id": "abc"}, run_at=NOW)
    await db.commit()

    job = await claim(db, now=NOW)

    assert job is not None
    assert job.type == "process_media"
    assert job.payload == {"media_id": "abc"}
    assert job.status == JobStatus.RUNNING
    assert job.attempts == 1
    assert job.locked_until == NOW + LEASE
    assert await claim(db, now=NOW) is None


async def test_job_is_not_claimed_before_run_at(db: AsyncSession) -> None:
    await enqueue(db, JobType.NIGHTLY, run_at=NOW + timedelta(minutes=1))
    await db.commit()

    assert await claim(db, now=NOW) is None
    assert await claim(db, now=NOW + timedelta(minutes=1)) is not None


async def test_running_job_is_taken_again_when_its_lease_ran_out(db: AsyncSession) -> None:
    await enqueue(db, JobType.PROCESS_MEDIA, run_at=NOW)
    await db.commit()
    first = await claim(db, now=NOW)
    assert first is not None

    assert await claim(db, now=NOW + LEASE - timedelta(seconds=1)) is None
    again = await claim(db, now=NOW + LEASE + timedelta(seconds=1))

    assert again is not None
    assert again.id == first.id
    assert again.attempts == 2


async def test_locked_job_is_skipped(engine: AsyncEngine, db: AsyncSession) -> None:
    await enqueue(db, JobType.PROCESS_MEDIA, run_at=NOW)
    await enqueue(db, JobType.PROCESS_MEDIA, run_at=NOW + timedelta(seconds=1))
    await db.commit()

    async with make_sessionmaker(engine)() as other:
        locked = (
            await other.execute(select(Job).order_by(Job.run_at).limit(1).with_for_update())
        ).scalar_one()

        job = await claim(db, now=NOW + timedelta(seconds=5))

        assert job is not None
        assert job.id != locked.id
        await other.rollback()


async def test_parallel_claims_get_different_jobs(engine: AsyncEngine) -> None:
    sessionmaker = make_sessionmaker(engine)
    async with sessionmaker() as db:
        for _ in range(2):
            await enqueue(db, JobType.PROCESS_MEDIA, run_at=NOW)
        await db.commit()

    async def take() -> uuid.UUID | None:
        async with sessionmaker() as session:
            job = await claim(session, now=NOW)
            return job.id if job else None

    first, second = await asyncio.gather(take(), take())

    assert first is not None
    assert second is not None
    assert first != second


async def test_failed_job_is_retried_after_1_5_and_30_minutes(db: AsyncSession) -> None:
    await enqueue(db, JobType.PROCESS_MEDIA, run_at=NOW)
    await db.commit()
    now = NOW

    for minutes in (1, 5, 30):
        job = await claim(db, now=now)
        assert job is not None
        assert await fail(db, job.id, "boom", permanent=False, now=now) is False
        await db.commit()
        retried = await _job(db, job.id)
        assert retried.status == JobStatus.QUEUED
        assert retried.run_at == now + timedelta(minutes=minutes)
        assert retried.last_error == "boom"
        assert retried.locked_until is None
        now = retried.run_at

    job = await claim(db, now=now)
    assert job is not None
    assert await fail(db, job.id, "boom", permanent=False, now=now) is True
    await db.commit()

    final = await _job(db, job.id)
    assert final.status == JobStatus.FAILED
    assert final.attempts == 4


async def test_permanent_error_fails_at_once(db: AsyncSession) -> None:
    await enqueue(db, JobType.PROCESS_MEDIA, run_at=NOW)
    await db.commit()
    job = await claim(db, now=NOW)
    assert job is not None

    assert await fail(db, job.id, "not a video", permanent=True, now=NOW) is True
    await db.commit()

    failed = await _job(db, job.id)
    assert failed.status == JobStatus.FAILED
    assert failed.attempts == 1


async def test_completed_job_is_deleted(db: AsyncSession) -> None:
    await enqueue(db, JobType.PROCESS_MEDIA, run_at=NOW)
    await db.commit()
    job = await claim(db, now=NOW)
    assert job is not None

    await complete(db, job.id)
    await db.commit()

    assert await _count(db) == 0


async def test_dedupe_key_keeps_one_active_job(db: AsyncSession) -> None:
    await enqueue(db, JobType.NIGHTLY, run_at=NOW, dedupe_key="nightly")
    await enqueue(db, JobType.NIGHTLY, run_at=NOW, dedupe_key="nightly")
    await db.commit()

    assert await _count(db) == 1


def test_next_nightly_is_the_next_1_am_utc() -> None:
    assert next_nightly(datetime(2026, 12, 10, 0, 30, tzinfo=UTC)) == datetime(
        2026, 12, 10, 1, 0, tzinfo=UTC
    )
    assert next_nightly(datetime(2026, 12, 10, 1, 0, tzinfo=UTC)) == datetime(
        2026, 12, 11, 1, 0, tzinfo=UTC
    )


async def test_ensure_nightly_queues_one_run(db: AsyncSession) -> None:
    await ensure_nightly(db, now=NOW)
    await ensure_nightly(db, now=NOW)
    await db.commit()

    jobs = list((await db.execute(select(Job))).scalars())
    assert len(jobs) == 1
    assert jobs[0].type == "nightly"
    assert jobs[0].run_at == datetime(2026, 12, 11, 1, 0, tzinfo=UTC)


async def test_notify_wakes_the_listener_after_commit(db: AsyncSession, database_url: str) -> None:
    wake = asyncio.Event()
    connection = await listen(database_url, wake)
    try:
        await enqueue(db, JobType.PROCESS_MEDIA, run_at=NOW)
        await asyncio.sleep(0.2)
        assert not wake.is_set()  # NOTIFY is delivered on commit, not before

        await db.commit()
        await asyncio.wait_for(wake.wait(), timeout=5)
    finally:
        await connection.close()
