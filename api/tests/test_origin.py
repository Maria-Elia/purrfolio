from collections.abc import Callable

from httpx import AsyncClient


async def test_write_without_origin_is_rejected(make_client: Callable[..., AsyncClient]) -> None:
    client = make_client(origin=None)
    r = await client.post("/api/auth/request-code", json={"email": "a@example.com"})
    assert r.status_code == 403


async def test_write_from_foreign_origin_is_rejected(
    make_client: Callable[..., AsyncClient],
) -> None:
    client = make_client(origin="https://evil.example")
    r = await client.post("/api/auth/request-code", json={"email": "a@example.com"})
    assert r.status_code == 403


async def test_reads_need_no_origin(make_client: Callable[..., AsyncClient]) -> None:
    client = make_client(origin=None)
    assert (await client.get("/api/health")).status_code == 200
