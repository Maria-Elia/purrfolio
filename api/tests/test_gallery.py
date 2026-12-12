import uuid
from collections.abc import Callable

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.mail.sender import Email
from purrfolio.models.cat import CatStatus, Sex, TriState
from purrfolio.models.media import MediaStatus
from purrfolio.models.user import Role
from purrfolio.timeutil import utcnow
from tests.helpers import (
    PUBLISHABLE,
    add_media,
    login_as,
    make_cat,
    make_public_cat,
    make_user,
    set_setting,
)


async def _names(client: AsyncClient, **params: str) -> list[str]:
    r = await client.get("/api/gallery", params=params)
    assert r.status_code == 200
    return sorted(c["name"] for c in r.json())


async def test_anonymous_sees_only_public_cats(
    db: AsyncSession, make_client: Callable[..., AsyncClient]
) -> None:
    await make_public_cat(db, None, name="Luna")
    await make_cat(db, None, name="Draft")
    await make_public_cat(db, None, name="Hidden", keep_hidden=True)
    await make_public_cat(db, None, name="Gone", status=CatStatus.ADOPTED, archived_at=utcnow())
    processing = await make_cat(db, None, **{**PUBLISHABLE, "name": "Processing"})
    await add_media(db, processing, status=MediaStatus.PROCESSING)

    assert await _names(make_client(origin=None)) == ["Luna"]


async def test_gallery_hides_internal_fields(
    db: AsyncSession, make_client: Callable[..., AsyncClient]
) -> None:
    rescuer = await make_user(db, "anna@example.com", Role.RESCUER, name="Anna Private")
    cat = await make_public_cat(db, rescuer, adoption_details="private")

    r = await make_client(origin=None).get(f"/api/gallery/{cat.id}")

    assert r.status_code == 200
    body = r.json()
    assert body["name"] == "Luna"
    assert "Anna Private" not in r.text
    for key in (
        "rescuer_id",
        "rescuer_name",
        "adoption_details",
        "keep_hidden",
        "completeness",
        "missing",
        "published_at",
        "archived_at",
        "is_public",
    ):
        assert key not in body


async def test_drafts_and_unknown_cats_are_404(
    db: AsyncSession, make_client: Callable[..., AsyncClient]
) -> None:
    draft = await make_cat(db, None, name="Draft")
    client = make_client(origin=None)
    assert (await client.get(f"/api/gallery/{draft.id}")).status_code == 404
    assert (await client.get(f"/api/gallery/{uuid.uuid4()}")).status_code == 404


async def test_filters(db: AsyncSession, make_client: Callable[..., AsyncClient]) -> None:
    await make_public_cat(
        db, None, name="Luna", sex=Sex.FEMALE, region="Chania", good_with_kids=TriState.YES
    )
    await make_public_cat(
        db, None, name="Milo", sex=Sex.MALE, region="Heraklion", status=CatStatus.RESERVED
    )
    client = make_client(origin=None)

    assert await _names(client) == ["Luna", "Milo"]
    assert await _names(client, sex="female") == ["Luna"]
    assert await _names(client, region="Heraklion") == ["Milo"]
    assert await _names(client, status="reserved") == ["Milo"]
    assert await _names(client, good_with_kids="true") == ["Luna"]


async def test_review_mode_hides_unpublished_cats(
    db: AsyncSession, make_client: Callable[..., AsyncClient]
) -> None:
    await set_setting(db, "publish_mode", "review")
    await make_public_cat(db, None, name="Luna")
    await make_public_cat(db, None, name="Milo", published_at=utcnow())

    assert await _names(make_client(origin=None)) == ["Milo"]


async def test_staff_see_the_same_public_gallery(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await make_user(db, "admin@example.com", Role.ADMIN)
    await login_as(client, outbox, "admin@example.com")
    await make_public_cat(db, None, name="Luna")
    await make_cat(db, None, name="Draft")

    assert await _names(client) == ["Luna"]


async def test_shuffled_pages_fit_together(
    db: AsyncSession, make_client: Callable[..., AsyncClient]
) -> None:
    names = [f"Cat{n}" for n in range(8)]
    for name in names:
        await make_public_cat(db, None, name=name)
    client = make_client(origin=None)

    async def order(shuffle: int) -> list[str]:
        found: list[str] = []
        for offset in (0, 3, 6):
            r = await client.get(
                "/api/gallery", params={"shuffle": shuffle, "limit": 3, "offset": offset}
            )
            found += [cat["name"] for cat in r.json()]
        return found

    first = await order(1)
    assert sorted(first) == names
    assert await order(1) == first
    # Every cat gets its turn at the top.
    assert len({(await order(n))[0] for n in range(60)}) == len(names)


async def test_shuffle_still_hides_drafts(
    db: AsyncSession, make_client: Callable[..., AsyncClient]
) -> None:
    await make_public_cat(db, None, name="Luna")
    await make_cat(db, None, name="Draft")
    assert await _names(make_client(origin=None), shuffle="7") == ["Luna"]
