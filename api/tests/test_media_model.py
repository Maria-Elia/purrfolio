import pytest
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.models.job import Job, JobStatus
from purrfolio.models.media import Media, MediaKind, MediaStatus
from purrfolio.models.user import Role
from tests.helpers import add_media, make_cat, make_user


async def test_media_has_pipeline_columns(db: AsyncSession) -> None:
    rescuer = await make_user(db, "rescuer@example.com", Role.RESCUER)
    cat = await make_cat(db, rescuer)

    media = await add_media(
        db, cat, status=MediaStatus.UPLOADING, uploaded_by=rescuer.id, upload_id="a" * 32
    )

    assert media.uploaded_by == rescuer.id
    assert media.upload_id == "a" * 32
    assert media.file_key is None
    assert media.duration_seconds is None


async def test_upload_ids_are_unique(db: AsyncSession) -> None:
    cat = await make_cat(db, None)
    await add_media(db, cat, upload_id="b" * 32)

    db.add(
        Media(
            cat_id=cat.id,
            kind=MediaKind.PHOTO,
            status=MediaStatus.UPLOADING,
            upload_id="b" * 32,
        )
    )
    with pytest.raises(IntegrityError):
        await db.commit()


async def test_deleting_the_uploader_keeps_the_media(db: AsyncSession) -> None:
    rescuer = await make_user(db, "rescuer@example.com", Role.RESCUER)
    cat = await make_cat(db, None)
    media = await add_media(db, cat, uploaded_by=rescuer.id)

    await db.delete(rescuer)
    await db.commit()
    await db.refresh(media)

    assert media.uploaded_by is None


async def test_new_job_defaults(db: AsyncSession) -> None:
    job = Job(type="nightly")
    db.add(job)
    await db.commit()

    assert job.status == JobStatus.QUEUED
    assert job.attempts == 0
    assert job.payload == {}
    assert job.run_at is not None
    assert job.locked_until is None


async def test_only_one_active_job_per_dedupe_key(db: AsyncSession) -> None:
    db.add(Job(type="nightly", dedupe_key="nightly"))
    await db.commit()

    db.add(Job(type="nightly", dedupe_key="nightly"))
    with pytest.raises(IntegrityError):
        await db.commit()


async def test_failed_job_does_not_block_its_dedupe_key(db: AsyncSession) -> None:
    db.add(Job(type="nightly", dedupe_key="nightly", status=JobStatus.FAILED))
    await db.commit()

    db.add(Job(type="nightly", dedupe_key="nightly"))
    await db.commit()

    assert await db.scalar(select(func.count()).select_from(Job)) == 2
