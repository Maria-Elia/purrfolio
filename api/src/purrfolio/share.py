"""The page behind a shared link to a cat: the web app's own index.html, plus tags that
let messengers show a preview. Their robots don't run JavaScript, so the app can't do it."""

import asyncio
import re
import uuid
from html import escape
from pathlib import Path

from fastapi import APIRouter
from fastapi.responses import HTMLResponse
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.cats.schemas import GalleryCatOut
from purrfolio.cats.views import load_cats, to_gallery_out
from purrfolio.cats.visibility import public_clause, publish_mode
from purrfolio.config import Settings
from purrfolio.deps import AppSettings, Db
from purrfolio.errors import not_found
from purrfolio.models.cat import Cat
from purrfolio.models.media import MediaKind

router = APIRouter(tags=["share"])

DESCRIPTION_LENGTH = 200
TITLE_RE = re.compile(r"<title>.*?</title>", re.S)


async def _public_cat(db: AsyncSession, raw_id: str) -> GalleryCatOut | None:
    try:
        cat_id = uuid.UUID(raw_id)
    except ValueError:
        return None
    rows = await load_cats(db, Cat.id == cat_id, public_clause(await publish_mode(db)))
    return to_gallery_out(rows[0]) if rows else None


def _shorten(text: str) -> str:
    text = " ".join(text.split())
    if len(text) <= DESCRIPTION_LENGTH:
        return text
    return text[:DESCRIPTION_LENGTH].rsplit(" ", 1)[0] + "..."


def _head(cat: GalleryCatOut, settings: Settings) -> str:
    """<title> and Open Graph tags. Everything in them is escaped: rescuers wrote it."""
    title = f"{cat.name} | {settings.org_name}"
    properties = {
        "og:type": "website",
        "og:site_name": "Purrfolio",
        "og:title": title,
        "og:description": _shorten(cat.description or settings.org_name),
        "og:url": f"{settings.app_origin}/cats/{cat.id}",
    }
    photo = next((m.full_url for m in cat.media if m.kind == MediaKind.PHOTO and m.full_url), None)
    if photo:
        properties["og:image"] = settings.app_origin + photo
    tags = [
        f'<meta property="{name}" content="{escape(value)}">' for name, value in properties.items()
    ]
    return "".join([f"<title>{escape(title)}</title>", *tags])


def _read(path: Path) -> str | None:
    try:
        return path.read_text(encoding="utf-8")
    except FileNotFoundError:
        return None


@router.get("/cats/{cat_id}", include_in_schema=False)
async def share_page(cat_id: str, db: Db, settings: AppSettings) -> HTMLResponse:
    page = await asyncio.to_thread(_read, settings.web_index)
    if page is None:
        raise not_found()
    cat = await _public_cat(db, cat_id)
    if cat is None:
        return HTMLResponse(page, status_code=404)
    head = _head(cat, settings)
    # A function as replacement: in a string, a backslash in the name would be special.
    return HTMLResponse(TITLE_RE.sub(lambda _: head, page, count=1))
