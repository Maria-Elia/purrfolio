"""Everything the end-to-end tests need behind the web app: an empty database, the API
on port 8001, the worker and a tusd. Playwright starts it (web/playwright.config.ts).

It deletes and recreates its database, so the name has to end in _e2e.
Emails, and with them the login codes, end up in data/e2e/mail.log."""

import asyncio
import os
import secrets
import shutil
import subprocess
import sys
from pathlib import Path

import asyncpg

REPO = Path(__file__).resolve().parents[2]
DATA = REPO / "data" / "e2e"
COMPOSE = REPO / "deploy" / "docker-compose.e2e.yml"
DATABASE = os.environ.get(
    "E2E_DATABASE_URL", "postgresql://purrfolio:purrfolio@127.0.0.1:5433/purrfolio_e2e"
)


async def recreate_database() -> None:
    server, name = DATABASE.rsplit("/", 1)
    if not name.endswith("_e2e") or not name.replace("_", "").isalnum():
        sys.exit(f"Refusing to delete the database {name}: the name has to end in _e2e")
    connection = await asyncpg.connect(f"{server}/postgres")
    await connection.execute(f"DROP DATABASE IF EXISTS {name} WITH (FORCE)")
    await connection.execute(f"CREATE DATABASE {name}")
    await connection.close()


def main() -> None:
    shutil.rmtree(DATA, ignore_errors=True)
    for folder in ("uploads", "media"):
        (DATA / folder).mkdir(parents=True, exist_ok=True)
        (DATA / folder).chmod(0o777)  # tusd runs as another user

    os.environ.update(
        ENVIRONMENT="test",
        DATABASE_URL=DATABASE.replace("postgresql://", "postgresql+asyncpg://", 1),
        SECRET_KEY=secrets.token_urlsafe(48),
        # playwright.config.ts hands the same one to Vite, which adds it for tusd.
        HOOK_SECRET=os.environ.get("HOOK_SECRET") or secrets.token_urlsafe(48),
        OPERATOR_EMAIL="operator@example.org",
        APP_URL="http://localhost:5174",
        ORG_NAME="Test Rescue",
        MAIL_BACKEND="console",
        UPLOAD_DIR=str(DATA / "uploads"),
        MEDIA_DIR=str(DATA / "media"),
        PYTHONUTF8="1",
        PYTHONUNBUFFERED="1",
    )
    asyncio.run(recreate_database())

    python = sys.executable
    subprocess.run([python, "-m", "alembic", "upgrade", "head"], check=True)
    subprocess.run(
        ["docker", "compose", "-f", str(COMPOSE), "up", "-d", "--force-recreate"], check=True
    )
    host = os.environ.get("E2E_API_HOST", "127.0.0.1")
    with (DATA / "mail.log").open("w", encoding="utf-8") as log:
        worker = subprocess.Popen([python, "-m", "purrfolio.worker"], stdout=log, stderr=log)
        try:
            subprocess.run(
                [python, "-m", "uvicorn", "--factory", "purrfolio.main:create_app"]
                + ["--host", host, "--port", "8001"],
                stdout=log,
                stderr=log,
                check=False,
            )
        finally:
            worker.kill()


if __name__ == "__main__":
    main()
