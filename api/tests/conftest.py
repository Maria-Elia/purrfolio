import os
from collections.abc import AsyncIterator, Callable
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, create_async_engine
from sqlalchemy.pool import NullPool

import purrfolio.models  # noqa: F401
from purrfolio.config import Settings
from purrfolio.db import Base, make_sessionmaker
from purrfolio.mail.sender import Email, MemoryEmailSender
from purrfolio.main import create_app
from tests.helpers import HOOK_SECRET

API_DIR = Path(__file__).resolve().parents[1]
TEST_DATABASE_URL = os.environ.get(
    "TEST_DATABASE_URL",
    # 127.0.0.1, not localhost: on Windows "localhost" tries IPv6 first and stalls.
    "postgresql+asyncpg://purrfolio:purrfolio@127.0.0.1:5433/purrfolio_test",
)
TEST_ORIGIN = "http://testserver"


@pytest.fixture(scope="session")
def database_url() -> str:
    """Rebuild the test schema from migrations once per test run."""
    cfg = Config(str(API_DIR / "alembic.ini"))
    cfg.set_main_option("sqlalchemy.url", TEST_DATABASE_URL)
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")
    return TEST_DATABASE_URL


@pytest.fixture
def settings(database_url: str, tmp_path: Path) -> Settings:
    upload_dir = tmp_path / "uploads"
    media_dir = tmp_path / "media"
    upload_dir.mkdir()
    media_dir.mkdir()
    return Settings(
        environment="test",
        database_url=database_url,
        secret_key="test-secret-key-that-is-long-enough-123",
        operator_email="operator@example.com",
        app_url=TEST_ORIGIN,
        org_name="Test Rescue",
        mail_backend="memory",
        hook_secret=HOOK_SECRET,
        upload_dir=upload_dir,
        media_dir=media_dir,
        web_index=tmp_path / "index.html",
    )


@pytest.fixture
async def engine(database_url: str) -> AsyncIterator[AsyncEngine]:
    # NullPool: every test runs in its own event loop; never reuse connections across loops.
    eng = create_async_engine(database_url, poolclass=NullPool)
    yield eng
    tables = ", ".join(f'"{t.name}"' for t in Base.metadata.sorted_tables)
    async with eng.begin() as conn:
        await conn.execute(text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))
    await eng.dispose()


@pytest.fixture
async def db(engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    async with make_sessionmaker(engine)() as session:
        yield session


@pytest.fixture
def app(settings: Settings, engine: AsyncEngine) -> FastAPI:
    return create_app(settings, engine=engine)


@pytest.fixture
async def make_client(app: FastAPI) -> AsyncIterator[Callable[..., AsyncClient]]:
    """Create extra clients, e.g. one per logged-in user. Pass origin=None to omit Origin."""
    clients: list[AsyncClient] = []

    def factory(origin: str | None = TEST_ORIGIN) -> AsyncClient:
        headers = {"Origin": origin} if origin else {}
        c = AsyncClient(transport=ASGITransport(app=app), base_url=TEST_ORIGIN, headers=headers)
        clients.append(c)
        return c

    yield factory
    for c in clients:
        await c.aclose()


@pytest.fixture
def client(make_client: Callable[..., AsyncClient]) -> AsyncClient:
    return make_client()


@pytest.fixture
def outbox(app: FastAPI) -> list[Email]:
    sender = app.state.email_sender
    assert isinstance(sender, MemoryEmailSender)
    return sender.outbox
