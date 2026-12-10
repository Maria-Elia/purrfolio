"""Manual end-to-end check: browser-style tus upload -> tusd -> hooks -> worker -> files.

Needs: Postgres and tusd from deploy/docker-compose.dev.yml, the API on port 8000
(uv run uvicorn purrfolio.main:create_app --factory --port 8000) and the worker
(uv run python -m purrfolio.worker). Run from api/: uv run python scripts/tus_smoke.py"""

import asyncio
import base64
import io
import sys

import httpx
from PIL import Image
from sqlalchemy import select

from purrfolio.auth.sessions import SESSION_COOKIE, create_session
from purrfolio.config import get_settings
from purrfolio.db import make_engine, make_sessionmaker
from purrfolio.media.files import output_names
from purrfolio.models.cat import Cat
from purrfolio.models.media import Media, MediaStatus
from purrfolio.models.user import Role, User
from purrfolio.timeutil import utcnow

TUSD = "http://127.0.0.1:1080/uploads/"


def _b64(value: str) -> str:
    return base64.b64encode(value.encode()).decode()


async def main() -> int:
    settings = get_settings()
    engine = make_engine(settings.database_url)
    sessionmaker = make_sessionmaker(engine)
    async with sessionmaker() as db:
        operator = (await db.execute(select(User).where(User.role == Role.OPERATOR))).scalar_one()
        cat = Cat(name="Smoke test", rescuer_id=operator.id)
        db.add(cat)
        token = await create_session(db, operator, settings=settings, now=utcnow())
        await db.commit()

    buffer = io.BytesIO()
    Image.new("RGB", (1200, 900), (90, 140, 200)).save(buffer, "JPEG")
    photo = buffer.getvalue()
    metadata = ",".join(
        f"{key} {_b64(value)}"
        for key, value in {
            "cat_id": str(cat.id),
            "filetype": "image/jpeg",
            "filename": "smoke.jpg",
        }.items()
    )
    headers = {
        "Tus-Resumable": "1.0.0",
        "Origin": settings.app_origin,
        "Cookie": f"{SESSION_COOKIE}={token}",
    }
    async with httpx.AsyncClient() as http:
        created = await http.post(
            TUSD,
            headers={**headers, "Upload-Length": str(len(photo)), "Upload-Metadata": metadata},
        )
        print("create:", created.status_code, created.headers.get("location"))
        if created.status_code != 201:
            print(created.text)
            return 1
        patched = await http.patch(
            created.headers["location"],
            content=photo,
            headers={
                **headers,
                "Upload-Offset": "0",
                "Content-Type": "application/offset+octet-stream",
            },
        )
        print("upload:", patched.status_code)

    for _ in range(30):
        async with sessionmaker() as db:
            media = (
                await db.execute(select(Media).where(Media.cat_id == cat.id))
            ).scalar_one_or_none()
            if media is not None and media.status in (MediaStatus.READY, MediaStatus.FAILED):
                print("media:", media.status, media.file_key)
                if media.file_key:
                    for name in output_names(media.kind, media.file_key):
                        print("  ", settings.media_dir / name, (settings.media_dir / name).exists())
                await db.delete(await db.get(Cat, cat.id))  # clean up; files go nightly
                await db.commit()
                await engine.dispose()
                return 0 if media.status == MediaStatus.READY else 1
        await asyncio.sleep(1)
    print("Timed out waiting for the worker")
    await engine.dispose()
    return 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
