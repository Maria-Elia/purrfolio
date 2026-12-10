from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.mail.sender import Email
from purrfolio.models.cat import Cat
from purrfolio.models.media import MediaKind, MediaStatus
from purrfolio.models.user import Role
from tests.helpers import add_media, login_as, make_cat, make_public_cat, make_user, set_setting

KEY = "c" * 32
PUBLIC = "public, max-age=31536000, immutable"
PRIVATE = "private, no-store"


async def _ask(client: AsyncClient, uri: str) -> tuple[int, str | None]:
    """What Caddy's forward_auth sends: a GET with the original URI in a header."""
    r = await client.get(
        "/internal/media-auth", headers={"X-Forwarded-Method": "GET", "X-Forwarded-Uri": uri}
    )
    return r.status_code, r.headers.get("X-Media-Cache-Control")


async def _with_file(db: AsyncSession, cat: Cat, **fields: Any) -> None:
    await add_media(db, cat, file_key=KEY, position=1, **fields)


async def _logged_in(
    db: AsyncSession, make_client: Callable[..., AsyncClient], outbox: list[Email], role: Role
) -> AsyncClient:
    user = await make_user(db, f"{role.value}@example.com", role)
    client = make_client()
    await login_as(client, outbox, user.email)
    return client


async def test_public_cats_files_are_cached_publicly(db: AsyncSession, client: AsyncClient) -> None:
    await _with_file(db, await make_public_cat(db, None))

    assert await _ask(client, f"/media/{KEY}-thumb.webp") == (204, PUBLIC)
    assert await _ask(client, f"/media/{KEY}-full.webp?v=1") == (204, PUBLIC)


async def test_public_cats_video_is_served(db: AsyncSession, client: AsyncClient) -> None:
    await _with_file(db, await make_public_cat(db, None), kind=MediaKind.VIDEO)

    assert await _ask(client, f"/media/{KEY}.mp4") == (204, PUBLIC)


async def test_draft_files_are_hidden_from_visitors(db: AsyncSession, client: AsyncClient) -> None:
    await _with_file(db, await make_cat(db, None, name="Draft"))

    assert await _ask(client, f"/media/{KEY}-thumb.webp") == (404, None)


async def test_draft_files_are_private_for_rescuers(
    db: AsyncSession, make_client: Callable[..., AsyncClient], outbox: list[Email]
) -> None:
    await _with_file(db, await make_cat(db, None))
    rescuer = await _logged_in(db, make_client, outbox, Role.RESCUER)

    assert await _ask(rescuer, f"/media/{KEY}-thumb.webp") == (204, PRIVATE)


async def test_adopters_cannot_see_draft_files(
    db: AsyncSession, make_client: Callable[..., AsyncClient], outbox: list[Email]
) -> None:
    await _with_file(db, await make_cat(db, None))
    adopter = await _logged_in(db, make_client, outbox, Role.ADOPTER)

    assert await _ask(adopter, f"/media/{KEY}-thumb.webp") == (404, None)


async def test_archived_cats_files_are_for_staff_only(
    db: AsyncSession,
    make_client: Callable[..., AsyncClient],
    outbox: list[Email],
    client: AsyncClient,
) -> None:
    cat = await make_public_cat(db, None, archived_at=datetime(2026, 1, 1, tzinfo=UTC))
    await _with_file(db, cat)
    admin = await _logged_in(db, make_client, outbox, Role.ADMIN)

    assert await _ask(client, f"/media/{KEY}-thumb.webp") == (404, None)
    assert await _ask(admin, f"/media/{KEY}-thumb.webp") == (204, PRIVATE)


async def test_unpublished_cat_in_review_mode_is_hidden(
    db: AsyncSession, client: AsyncClient
) -> None:
    await set_setting(db, "publish_mode", "review")
    await _with_file(db, await make_public_cat(db, None))

    assert await _ask(client, f"/media/{KEY}-thumb.webp") == (404, None)


async def test_media_that_is_not_ready_is_not_served(
    db: AsyncSession, make_client: Callable[..., AsyncClient], outbox: list[Email]
) -> None:
    await _with_file(db, await make_cat(db, None), status=MediaStatus.FAILED)
    admin = await _logged_in(db, make_client, outbox, Role.ADMIN)

    assert await _ask(admin, f"/media/{KEY}-thumb.webp") == (404, None)


@pytest.mark.parametrize(
    "uri",
    [
        f"/media/{'d' * 32}-thumb.webp",  # no such file key
        f"/media/{KEY}-huge.webp",
        f"/media/{KEY}.exe",
        "/media/../../etc/passwd",
        f"/api/{KEY}.mp4",
        "",
    ],
)
async def test_unknown_paths_are_not_found(db: AsyncSession, client: AsyncClient, uri: str) -> None:
    await _with_file(db, await make_public_cat(db, None))

    assert (await _ask(client, uri))[0] == 404
