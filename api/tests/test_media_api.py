import hashlib
from collections.abc import Callable
from datetime import UTC, datetime

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.mail.sender import Email
from purrfolio.models.audit import AuditLog
from purrfolio.models.cat import Cat
from purrfolio.models.media import Media, MediaKind, MediaStatus
from purrfolio.models.user import Role, User
from tests.helpers import add_media, login_as, make_cat, make_public_cat, make_user

A, B = "a" * 32, "b" * 32


async def _rescuer_client(
    db: AsyncSession, make_client: Callable[..., AsyncClient], outbox: list[Email]
) -> tuple[User, AsyncClient]:
    rescuer = await make_user(db, "rescuer@example.com", Role.RESCUER)
    client = make_client()
    await login_as(client, outbox, rescuer.email)
    return rescuer, client


async def _media_of(db: AsyncSession, cat: Cat) -> list[Media]:
    result = await db.execute(
        select(Media)
        .where(Media.cat_id == cat.id)
        .order_by(Media.position)
        .execution_options(populate_existing=True)
    )
    return list(result.scalars())


async def test_cat_lists_its_media_in_order_with_urls(
    db: AsyncSession, make_client: Callable[..., AsyncClient], outbox: list[Email]
) -> None:
    rescuer, client = await _rescuer_client(db, make_client, outbox)
    cat = await make_cat(db, rescuer)
    video = await add_media(
        db, cat, kind=MediaKind.VIDEO, file_key=A, duration_seconds=12.5, position=1
    )
    photo = await add_media(db, cat, file_key=B, position=0)
    pending = await add_media(db, cat, status=MediaStatus.PROCESSING, position=2)

    media = (await client.get(f"/api/cats/{cat.id}")).json()["media"]

    assert [m["id"] for m in media] == [str(photo.id), str(video.id), str(pending.id)]
    assert media[0] == {
        "id": str(photo.id),
        "kind": "photo",
        "status": "ready",
        "position": 0,
        "duration_seconds": None,
        "thumb_url": f"/media/{B}-thumb.webp",
        "full_url": f"/media/{B}-full.webp",
        "video_url": None,
        "upload_ref": None,
    }
    assert media[1]["thumb_url"] == f"/media/{A}-thumb.webp"
    assert media[1]["full_url"] == f"/media/{A}-poster.webp"
    assert media[1]["video_url"] == f"/media/{A}.mp4"
    assert media[1]["duration_seconds"] == 12.5
    assert media[2]["status"] == "processing"
    assert media[2]["thumb_url"] is None


async def test_media_carry_a_hash_of_their_upload_id(
    db: AsyncSession, make_client: Callable[..., AsyncClient], outbox: list[Email]
) -> None:
    rescuer, client = await _rescuer_client(db, make_client, outbox)
    cat = await make_cat(db, rescuer)
    await add_media(db, cat, status=MediaStatus.UPLOADING, upload_id=A)

    [media] = (await client.get(f"/api/cats/{cat.id}")).json()["media"]

    assert media["upload_ref"] == hashlib.sha256(A.encode()).hexdigest()[:16]
    assert A not in str(media)


async def test_gallery_shows_only_ready_media(db: AsyncSession, client: AsyncClient) -> None:
    cat = await make_public_cat(db, None)
    await add_media(db, cat, status=MediaStatus.FAILED, position=1)
    await add_media(db, cat, status=MediaStatus.UPLOADING, position=2)

    media = (await client.get(f"/api/gallery/{cat.id}")).json()["media"]

    assert [m["status"] for m in media] == ["ready"]


async def test_rescuer_deletes_media_of_own_cat(
    db: AsyncSession, make_client: Callable[..., AsyncClient], outbox: list[Email]
) -> None:
    rescuer, client = await _rescuer_client(db, make_client, outbox)
    cat = await make_cat(db, rescuer)
    media = await add_media(db, cat, file_key=A)

    r = await client.delete(f"/api/cats/{cat.id}/media/{media.id}")

    assert r.status_code == 204
    assert await _media_of(db, cat) == []
    audit = (
        await db.execute(select(AuditLog).where(AuditLog.action == "delete_media"))
    ).scalar_one()
    assert audit.entity_id == str(cat.id)
    assert audit.actor_id == rescuer.id


async def test_other_rescuer_cannot_delete_media(
    db: AsyncSession, make_client: Callable[..., AsyncClient], outbox: list[Email]
) -> None:
    owner = await make_user(db, "owner@example.com", Role.RESCUER)
    cat = await make_cat(db, owner)
    media = await add_media(db, cat)
    _, client = await _rescuer_client(db, make_client, outbox)

    r = await client.delete(f"/api/cats/{cat.id}/media/{media.id}")

    assert r.status_code == 404
    assert len(await _media_of(db, cat)) == 1


async def test_media_must_belong_to_the_cat_in_the_url(
    db: AsyncSession, make_client: Callable[..., AsyncClient], outbox: list[Email]
) -> None:
    rescuer, client = await _rescuer_client(db, make_client, outbox)
    mine = await make_cat(db, rescuer)
    other = await make_cat(db, None)
    media = await add_media(db, other)

    r = await client.delete(f"/api/cats/{mine.id}/media/{media.id}")

    assert r.status_code == 404
    assert len(await _media_of(db, other)) == 1


async def test_archived_cats_media_cannot_be_deleted(
    db: AsyncSession, make_client: Callable[..., AsyncClient], outbox: list[Email]
) -> None:
    rescuer, client = await _rescuer_client(db, make_client, outbox)
    cat = await make_cat(db, rescuer, archived_at=datetime(2026, 1, 1, tzinfo=UTC))
    media = await add_media(db, cat)

    r = await client.delete(f"/api/cats/{cat.id}/media/{media.id}")

    assert r.status_code == 404


async def test_deleting_the_last_photo_unpublishes_the_cat(
    db: AsyncSession,
    make_client: Callable[..., AsyncClient],
    outbox: list[Email],
    client: AsyncClient,
) -> None:
    rescuer, rescuer_client = await _rescuer_client(db, make_client, outbox)
    cat = await make_public_cat(db, rescuer)
    [photo] = await _media_of(db, cat)
    assert (await client.get(f"/api/gallery/{cat.id}")).status_code == 200

    await rescuer_client.delete(f"/api/cats/{cat.id}/media/{photo.id}")

    assert (await client.get(f"/api/gallery/{cat.id}")).status_code == 404


async def test_reorder_media(
    db: AsyncSession, make_client: Callable[..., AsyncClient], outbox: list[Email]
) -> None:
    rescuer, client = await _rescuer_client(db, make_client, outbox)
    cat = await make_cat(db, rescuer)
    first = await add_media(db, cat, position=0)
    second = await add_media(db, cat, position=1)
    third = await add_media(db, cat, kind=MediaKind.VIDEO, position=2)
    new_order = [str(third.id), str(first.id), str(second.id)]

    r = await client.put(f"/api/cats/{cat.id}/media/order", json={"media_ids": new_order})

    assert r.status_code == 200
    assert [m["id"] for m in r.json()] == new_order
    assert [str(m.id) for m in await _media_of(db, cat)] == new_order
    audit = (
        await db.execute(select(AuditLog).where(AuditLog.action == "reorder_media"))
    ).scalar_one()
    assert audit.changes["order"][1] == new_order


async def test_reorder_needs_every_media_exactly_once(
    db: AsyncSession, make_client: Callable[..., AsyncClient], outbox: list[Email]
) -> None:
    rescuer, client = await _rescuer_client(db, make_client, outbox)
    cat = await make_cat(db, rescuer)
    first = await add_media(db, cat, position=0)
    second = await add_media(db, cat, position=1)
    url = f"/api/cats/{cat.id}/media/order"

    missing = await client.put(url, json={"media_ids": [str(first.id)]})
    twice = await client.put(url, json={"media_ids": [str(first.id), str(first.id)]})

    assert missing.status_code == 422
    assert twice.status_code == 422
    assert [m.id for m in await _media_of(db, cat)] == [first.id, second.id]


async def test_public_settings_include_upload_limits(client: AsyncClient) -> None:
    body = (await client.get("/api/settings/public")).json()

    assert body["max_photos_per_cat"] == 10
    assert body["max_videos_per_cat"] == 3
    assert body["max_video_seconds"] == 30
    assert body["max_video_upload_mb"] == 200
