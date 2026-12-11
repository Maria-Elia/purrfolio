from datetime import UTC, datetime
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.cats.visibility import is_public
from purrfolio.models.cat import CatStatus, Drawing, Sex
from purrfolio.models.media import MediaKind, MediaStatus
from purrfolio.models.user import Role
from purrfolio.timeutil import utcnow
from tests.helpers import PUBLISHABLE, add_media, make_cat, make_public_cat, make_user, set_setting


async def test_cat_meeting_the_minimum_is_public(db: AsyncSession) -> None:
    rescuer = await make_user(db, "anna@example.com", Role.RESCUER)
    cat = await make_public_cat(db, rescuer)
    assert await is_public(db, cat.id) is True


@pytest.mark.parametrize(
    "change",
    [
        {"name": None},
        {"sex": None},
        {"birth_date": None, "birth_date_precision": None},
        {"keep_hidden": True},
        {"status": CatStatus.ADOPTED},
        {"archived_at": datetime(2026, 12, 1, tzinfo=UTC)},
    ],
    ids=["no-name", "no-sex", "no-birth-date", "kept-hidden", "adopted", "archived"],
)
async def test_cat_missing_a_requirement_is_a_draft(
    db: AsyncSession, change: dict[str, Any]
) -> None:
    cat = await make_public_cat(db, None, **change)
    assert await is_public(db, cat.id) is False


async def test_unknown_sex_is_an_answer_and_can_be_public(db: AsyncSession) -> None:
    cat = await make_public_cat(db, None, sex=Sex.UNKNOWN)
    assert await is_public(db, cat.id) is True


@pytest.mark.parametrize(
    "status", [MediaStatus.UPLOADING, MediaStatus.PROCESSING, MediaStatus.FAILED]
)
async def test_only_ready_photos_count(db: AsyncSession, status: MediaStatus) -> None:
    cat = await make_cat(db, None, **PUBLISHABLE)
    await add_media(db, cat, status=status)
    assert await is_public(db, cat.id) is False


async def test_a_ready_video_is_not_a_photo(db: AsyncSession) -> None:
    cat = await make_cat(db, None, **PUBLISHABLE)
    await add_media(db, cat, kind=MediaKind.VIDEO)
    assert await is_public(db, cat.id) is False


async def test_review_mode_requires_publishing(db: AsyncSession) -> None:
    await set_setting(db, "publish_mode", "review")
    cat = await make_public_cat(db, None)
    assert await is_public(db, cat.id) is False

    cat.published_at = utcnow()
    await db.commit()
    assert await is_public(db, cat.id) is True


async def test_a_chosen_drawing_replaces_the_photo(db: AsyncSession) -> None:
    cat = await make_cat(db, None, **PUBLISHABLE, drawing=Drawing.CALICO)
    assert await is_public(db, cat.id) is True
