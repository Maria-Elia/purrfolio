import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine

from purrfolio import audit, health, settings_store, share
from purrfolio.auth import routes as auth_routes
from purrfolio.cats import export as cat_export
from purrfolio.cats import gallery as cat_gallery
from purrfolio.cats import lifecycle as cat_lifecycle
from purrfolio.cats import routes as cat_routes
from purrfolio.config import Settings, get_settings
from purrfolio.db import make_engine, make_sessionmaker
from purrfolio.errors import InvalidInput, invalid_input_handler
from purrfolio.mail.sender import make_email_sender
from purrfolio.media import delivery as media_delivery
from purrfolio.media import hooks as media_hooks
from purrfolio.media import routes as media_routes
from purrfolio.origin import add_origin_check
from purrfolio.threads import routes as thread_routes
from purrfolio.users import access as user_access
from purrfolio.users import me as user_me
from purrfolio.users import routes as user_routes
from purrfolio.users.service import ensure_operator


class InternalRequestsFilter(logging.Filter):
    """Drops uvicorn's access log lines for /internal/* and the health check: Caddy's media
    checks, tusd's hooks and Docker's health checks come all the time and say nothing a
    person needs."""

    def filter(self, record: logging.LogRecord) -> bool:
        args = record.args
        if isinstance(args, tuple) and len(args) >= 3 and isinstance(args[2], str):
            path = args[2]
            return not (path.startswith("/internal/") or path == "/api/health")
        return True


def create_app(settings: Settings | None = None, engine: AsyncEngine | None = None) -> FastAPI:
    settings = settings or get_settings()
    engine = engine or make_engine(settings.database_url)
    sessionmaker = make_sessionmaker(engine)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        async with sessionmaker() as session:
            await ensure_operator(session, settings.operator_email)
        yield
        await engine.dispose()

    access_log = logging.getLogger("uvicorn.access")
    if not any(isinstance(f, InternalRequestsFilter) for f in access_log.filters):
        access_log.addFilter(InternalRequestsFilter())

    app = FastAPI(title="Purrfolio API", version="0.1.0", lifespan=lifespan)
    app.state.settings = settings
    app.state.engine = engine
    app.state.sessionmaker = sessionmaker
    app.state.email_sender = make_email_sender(settings)
    # tusd and Caddy call /internal/* server-to-server, without an Origin header.
    add_origin_check(app, settings.app_origin, exempt_prefixes=("/internal/",))
    app.add_exception_handler(InvalidInput, invalid_input_handler)

    app.include_router(health.router)
    app.include_router(auth_routes.router)
    app.include_router(user_routes.router)
    app.include_router(user_access.router)
    app.include_router(user_me.router)
    app.include_router(audit.router)
    app.include_router(settings_store.router)
    app.include_router(cat_routes.router)
    app.include_router(cat_lifecycle.router)
    app.include_router(cat_gallery.router)
    app.include_router(cat_export.router)
    app.include_router(media_hooks.router)
    app.include_router(media_routes.router)
    app.include_router(media_delivery.router)
    app.include_router(thread_routes.router)
    app.include_router(share.router)
    return app
