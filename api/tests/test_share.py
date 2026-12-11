"""Links to a cat show a preview in messengers. Only public cats get one."""

from collections.abc import Callable

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.config import Settings
from tests.helpers import add_media, make_cat, make_public_cat

INDEX = (
    "<!doctype html><html><head><title>Purrfolio</title></head>"
    '<body><div id="root"></div></body></html>'
)
KEY = "a" * 32


@pytest.fixture(autouse=True)
def index_file(settings: Settings) -> None:
    settings.web_index.write_text(INDEX, encoding="utf-8")


async def test_public_cat_has_a_preview(
    db: AsyncSession, make_client: Callable[..., AsyncClient]
) -> None:
    cat = await make_public_cat(db, None, description="Found at the harbour.")
    await add_media(db, cat, file_key=KEY)

    r = await make_client(origin=None).get(f"/cats/{cat.id}")

    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/html")
    assert "<title>Luna | Test Rescue</title>" in r.text
    assert '<meta property="og:title" content="Luna | Test Rescue">' in r.text
    assert '<meta property="og:description" content="Found at the harbour.">' in r.text
    assert f'content="http://testserver/media/{KEY}-full.webp"' in r.text
    assert f'content="http://testserver/cats/{cat.id}"' in r.text
    assert '<div id="root">' in r.text


async def test_cat_text_cannot_break_out_of_the_tags(
    db: AsyncSession, make_client: Callable[..., AsyncClient]
) -> None:
    evil = '"><script>alert(1)</script></head>\\1'
    cat = await make_public_cat(db, None, name=evil, description=evil)

    r = await make_client(origin=None).get(f"/cats/{cat.id}")

    assert r.status_code == 200
    assert "<script>" not in r.text
    assert "&quot;&gt;&lt;script&gt;" in r.text


async def test_long_descriptions_are_shortened(
    db: AsyncSession, make_client: Callable[..., AsyncClient]
) -> None:
    cat = await make_public_cat(db, None, description="Meow " * 200)
    r = await make_client(origin=None).get(f"/cats/{cat.id}")
    assert "Meow " * 100 not in r.text


async def test_hidden_cats_reveal_nothing(
    db: AsyncSession, make_client: Callable[..., AsyncClient]
) -> None:
    hidden = await make_public_cat(db, None, name="Secret", keep_hidden=True)
    draft = await make_cat(db, None, name="Secret")
    client = make_client(origin=None)
    for path in (f"/cats/{hidden.id}", f"/cats/{draft.id}", "/cats/nonsense"):
        r = await client.get(path)
        assert r.status_code == 404
        assert r.text == INDEX  # the app then shows its own "not found" page


async def test_without_a_built_app_there_is_no_page(
    db: AsyncSession, make_client: Callable[..., AsyncClient], settings: Settings
) -> None:
    settings.web_index = settings.web_index.with_name("missing.html")
    cat = await make_public_cat(db, None)
    r = await make_client(origin=None).get(f"/cats/{cat.id}")
    assert r.status_code == 404
