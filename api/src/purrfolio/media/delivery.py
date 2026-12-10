"""Access check for media files.

Caddy serves /media/* straight from disk, but first asks this endpoint (forward_auth).
It sends a GET with the browser's cookies and the original path in X-Forwarded-Uri.
A 2xx lets Caddy serve the file; anything else is passed to the browser instead.
The access rule is the same as everywhere: public cats for everyone, drafts and
archived cats for rescuers and admins."""

from fastapi import APIRouter, Request, Response
from sqlalchemy import select

from purrfolio.cats.visibility import is_public
from purrfolio.deps import Db, OptionalUser
from purrfolio.errors import not_found
from purrfolio.media.files import key_from_uri
from purrfolio.models.media import Media, MediaStatus
from purrfolio.policy import Action, can

router = APIRouter(prefix="/internal", include_in_schema=False)

CACHE_HEADER = "X-Media-Cache-Control"
PUBLIC_CACHE = "public, max-age=31536000, immutable"  # file names are never reused
PRIVATE_CACHE = "private, no-store"


@router.get("/media-auth", status_code=204)
async def media_auth(request: Request, db: Db, viewer: OptionalUser) -> Response:
    key = key_from_uri(request.headers.get("x-forwarded-uri", ""))
    if key is None:
        raise not_found()
    cat_id = await db.scalar(
        select(Media.cat_id).where(Media.file_key == key, Media.status == MediaStatus.READY)
    )
    if cat_id is None:
        raise not_found()
    if await is_public(db, cat_id):
        cache = PUBLIC_CACHE
    elif can(viewer, Action.VIEW_CATS_INTERNAL):
        cache = PRIVATE_CACHE
    else:
        raise not_found()
    return Response(status_code=204, headers={CACHE_HEADER: cache})
