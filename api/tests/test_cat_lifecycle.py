import uuid
from collections.abc import Callable
from datetime import date, timedelta

from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.mail.sender import Email
from purrfolio.models.audit import AuditLog
from purrfolio.models.cat import Cat, CatStatus
from purrfolio.models.user import Role, User
from purrfolio.timeutil import today, utcnow
from tests.helpers import login_as, make_cat, make_public_cat, make_user, set_setting


async def _login(
    client: AsyncClient, outbox: list[Email], db: AsyncSession, email: str, role: Role
) -> User:
    user = await make_user(db, email, role)
    await login_as(client, outbox, email)
    return user


async def test_rescuer_marks_own_cat_adopted(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    anna = await _login(client, outbox, db, "anna@example.com", Role.RESCUER)
    cat = await make_public_cat(db, anna)

    r = await client.post(f"/api/cats/{cat.id}/adopt", json={"details": "Family Weber"})

    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "adopted"
    assert body["adopted_at"] == today().isoformat()
    assert body["adoption_details"] == "Family Weber"
    assert body["archived_at"] is not None
    assert body["is_public"] is False
    audit = (await db.execute(select(AuditLog).where(AuditLog.action == "adopt"))).scalar_one()
    assert audit.changes["status"] == ["available", "adopted"]

    assert (await client.patch(f"/api/cats/{cat.id}", json={"name": "X"})).status_code == 404
    archived = (await client.get("/api/cats", params={"archived": "true"})).json()
    assert [c["id"] for c in archived] == [str(cat.id)]


async def test_marking_deceased_with_a_date(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    anna = await _login(client, outbox, db, "anna@example.com", Role.RESCUER)
    cat = await make_cat(db, anna)

    r = await client.post(f"/api/cats/{cat.id}/deceased", json={"happened_on": "2026-12-01"})

    assert r.status_code == 200
    assert r.json()["status"] == "deceased"
    assert r.json()["deceased_at"] == "2026-12-01"
    assert r.json()["archived_at"] is not None


async def test_future_date_is_rejected_and_nothing_changes(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    anna = await _login(client, outbox, db, "anna@example.com", Role.RESCUER)
    cat = await make_cat(db, anna)
    tomorrow = (today() + timedelta(days=1)).isoformat()

    r = await client.post(f"/api/cats/{cat.id}/adopt", json={"happened_on": tomorrow})

    assert r.status_code == 422
    cat_id = cat.id  # read before expire_all(): an expired attribute can't lazy-load in async
    db.expire_all()
    refreshed = await db.get(Cat, cat_id)
    assert refreshed is not None
    assert refreshed.status == CatStatus.AVAILABLE
    assert refreshed.archived_at is None


async def test_other_rescuer_cannot_archive(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    maria = await make_user(db, "maria@example.com", Role.RESCUER)
    cat = await make_cat(db, maria)
    await _login(client, outbox, db, "anna@example.com", Role.RESCUER)
    assert (await client.post(f"/api/cats/{cat.id}/adopt", json={})).status_code == 404
    assert (await client.post(f"/api/cats/{cat.id}/deceased", json={})).status_code == 404


async def test_archived_cat_cannot_be_archived_again(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    anna = await _login(client, outbox, db, "anna@example.com", Role.RESCUER)
    cat = await make_cat(db, anna)
    assert (await client.post(f"/api/cats/{cat.id}/adopt", json={})).status_code == 200
    assert (await client.post(f"/api/cats/{cat.id}/adopt", json={})).status_code == 404


async def test_admin_restores_an_archived_cat(
    client: AsyncClient,
    outbox: list[Email],
    db: AsyncSession,
    make_client: Callable[..., AsyncClient],
) -> None:
    anna = await _login(client, outbox, db, "anna@example.com", Role.RESCUER)
    cat = await make_public_cat(
        db, anna, status=CatStatus.ADOPTED, adopted_at=date(2026, 12, 1), archived_at=utcnow()
    )
    assert (await client.post(f"/api/cats/{cat.id}/restore")).status_code == 404

    admin = make_client()
    await _login(admin, outbox, db, "admin@example.com", Role.ADMIN)
    r = await admin.post(f"/api/cats/{cat.id}/restore")

    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "available"
    assert body["archived_at"] is None
    assert body["adopted_at"] is None
    assert body["is_public"] is True


async def test_restoring_an_active_cat_is_404(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    cat = await make_cat(db, None)
    await _login(client, outbox, db, "admin@example.com", Role.ADMIN)
    assert (await client.post(f"/api/cats/{cat.id}/restore")).status_code == 404


async def test_adoption_details_visible_to_own_rescuer_and_admins_only(
    outbox: list[Email], db: AsyncSession, make_client: Callable[..., AsyncClient]
) -> None:
    anna = await make_user(db, "anna@example.com", Role.RESCUER)
    await make_user(db, "maria@example.com", Role.RESCUER)
    await make_user(db, "admin@example.com", Role.ADMIN)
    cat = await make_cat(
        db, anna, status=CatStatus.ADOPTED, adoption_details="Family Weber", archived_at=utcnow()
    )

    for email, expected in (
        ("anna@example.com", "Family Weber"),
        ("maria@example.com", None),
        ("admin@example.com", "Family Weber"),
    ):
        viewer = make_client()
        await login_as(viewer, outbox, email)
        assert (await viewer.get(f"/api/cats/{cat.id}")).json()["adoption_details"] == expected


async def test_admin_publishes_in_review_mode(
    client: AsyncClient,
    outbox: list[Email],
    db: AsyncSession,
    make_client: Callable[..., AsyncClient],
) -> None:
    await set_setting(db, "publish_mode", "review")
    anna = await _login(client, outbox, db, "anna@example.com", Role.RESCUER)
    cat = await make_public_cat(db, anna)
    assert (await client.get(f"/api/cats/{cat.id}")).json()["is_public"] is False
    assert (await client.post(f"/api/cats/{cat.id}/publish")).status_code == 404

    admin = make_client()
    await _login(admin, outbox, db, "admin@example.com", Role.ADMIN)
    r = await admin.post(f"/api/cats/{cat.id}/publish")
    assert r.status_code == 200
    assert r.json()["is_public"] is True
    assert r.json()["published_at"] is not None

    r = await admin.post(f"/api/cats/{cat.id}/unpublish")
    assert r.json()["is_public"] is False


async def test_admin_reassigns_a_cat(
    client: AsyncClient,
    outbox: list[Email],
    db: AsyncSession,
    make_client: Callable[..., AsyncClient],
) -> None:
    anna = await make_user(db, "anna@example.com", Role.RESCUER)
    maria = await make_user(db, "maria@example.com", Role.RESCUER)
    julia = await make_user(db, "julia@example.com", Role.ADOPTER)
    cat = await make_cat(db, anna)
    await _login(client, outbox, db, "admin@example.com", Role.ADMIN)

    r = await client.post(f"/api/cats/{cat.id}/reassign", json={"rescuer_id": str(maria.id)})
    assert r.status_code == 200
    assert r.json()["rescuer_id"] == str(maria.id)

    for target in (julia.id, uuid.uuid4()):
        r = await client.post(f"/api/cats/{cat.id}/reassign", json={"rescuer_id": str(target)})
        assert r.status_code == 422

    rescuer = make_client()
    await login_as(rescuer, outbox, "maria@example.com")
    r = await rescuer.post(f"/api/cats/{cat.id}/reassign", json={"rescuer_id": str(anna.id)})
    assert r.status_code == 404


async def _cat_exists(db: AsyncSession, cat_id: uuid.UUID) -> bool:
    count = await db.execute(select(func.count()).select_from(Cat).where(Cat.id == cat_id))
    return count.scalar_one() == 1


async def test_rescuer_deletes_own_draft(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    anna = await _login(client, outbox, db, "anna@example.com", Role.RESCUER)
    cat = await make_cat(db, anna, name="Duplicate")

    assert (await client.delete(f"/api/cats/{cat.id}")).status_code == 204

    assert await _cat_exists(db, cat.id) is False
    audit = (await db.execute(select(AuditLog).where(AuditLog.action == "delete"))).scalar_one()
    assert audit.entity_id == str(cat.id)
    assert audit.changes == {"name": ["Duplicate", None]}


async def test_rescuer_cannot_delete_own_public_cat(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    anna = await _login(client, outbox, db, "anna@example.com", Role.RESCUER)
    cat = await make_public_cat(db, anna)
    assert (await client.delete(f"/api/cats/{cat.id}")).status_code == 404
    assert await _cat_exists(db, cat.id) is True


async def test_other_rescuer_cannot_delete_a_draft(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    maria = await make_user(db, "maria@example.com", Role.RESCUER)
    cat = await make_cat(db, maria)
    await _login(client, outbox, db, "anna@example.com", Role.RESCUER)
    assert (await client.delete(f"/api/cats/{cat.id}")).status_code == 404


async def test_admin_deletes_an_active_public_cat(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    cat = await make_public_cat(db, None)
    await _login(client, outbox, db, "admin@example.com", Role.ADMIN)
    assert (await client.delete(f"/api/cats/{cat.id}")).status_code == 204
    assert await _cat_exists(db, cat.id) is False


async def test_archived_cats_are_never_deleted(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    cat = await make_cat(db, None, status=CatStatus.DECEASED, archived_at=utcnow())
    await _login(client, outbox, db, "admin@example.com", Role.ADMIN)
    assert (await client.delete(f"/api/cats/{cat.id}")).status_code == 404
    assert await _cat_exists(db, cat.id) is True
