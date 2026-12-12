"""The worker process. Run from api/: uv run python -m purrfolio.worker"""

import asyncio
import logging
import os

from purrfolio.config import get_settings
from purrfolio.db import make_engine, make_sessionmaker
from purrfolio.mail.sender import make_email_sender
from purrfolio.translation.client import make_translator
from purrfolio.worker.handlers import make_handlers
from purrfolio.worker.runner import run_forever


async def main() -> None:
    settings = get_settings()
    settings.upload_dir.mkdir(parents=True, exist_ok=True)
    settings.media_dir.mkdir(parents=True, exist_ok=True)
    engine = make_engine(settings.database_url)
    try:
        await run_forever(
            make_sessionmaker(engine),
            make_handlers(settings, make_email_sender(settings), make_translator(settings)),
            settings.database_url,
        )
    finally:
        await engine.dispose()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    if hasattr(os, "nice"):
        os.nice(10)  # media processing must not slow the API down on a shared server
    asyncio.run(main())
