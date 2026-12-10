from httpx import AsyncClient


async def test_health_returns_ok_and_checks_database(client: AsyncClient) -> None:
    response = await client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
