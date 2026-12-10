from fastapi import HTTPException


def not_found() -> HTTPException:
    """Denied access looks exactly like a missing resource."""
    return HTTPException(status_code=404, detail="Not found")
