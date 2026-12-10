from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse


def not_found() -> HTTPException:
    """Denied access looks exactly like a missing resource."""
    return HTTPException(status_code=404, detail="Not found")


class InvalidInput(ValueError):
    """Input has the right shape but breaks a domain rule. Answered with 422."""


async def invalid_input_handler(request: Request, exc: Exception) -> JSONResponse:
    return JSONResponse({"detail": str(exc)}, status_code=422)
