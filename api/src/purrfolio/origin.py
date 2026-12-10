from collections.abc import Awaitable, Callable

from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse

SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


def add_origin_check(
    app: FastAPI, allowed_origin: str, exempt_prefixes: tuple[str, ...] = ()
) -> None:
    """Reject state-changing requests whose Origin isn't the app's own (CSRF defence
    on top of SameSite cookies). Server-to-server hooks can be exempted by path prefix."""

    @app.middleware("http")
    async def check_origin(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        if request.method not in SAFE_METHODS and not request.url.path.startswith(exempt_prefixes):
            if request.headers.get("origin") != allowed_origin:
                return JSONResponse({"detail": "Origin not allowed"}, status_code=403)
        return await call_next(request)
