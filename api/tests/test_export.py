import csv
import io

from httpx import AsyncClient
from openpyxl import load_workbook
from openpyxl.worksheet.worksheet import Worksheet
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.cats.export import COLUMNS
from purrfolio.mail.sender import Email
from purrfolio.models.user import Role
from tests.helpers import login_as, make_cat, make_public_cat, make_user


async def _login(client: AsyncClient, outbox: list[Email], db: AsyncSession, role: Role) -> None:
    email = f"{role.value}@example.com"
    await make_user(db, email, role, name="Anna")
    await login_as(client, outbox, email)


def _csv_rows(content: bytes) -> list[list[str]]:
    return list(csv.reader(io.StringIO(content.decode("utf-8-sig"))))


async def test_admin_exports_csv_with_profile_links(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await _login(client, outbox, db, Role.ADMIN)
    cat = await make_public_cat(db, None, name="Luna", region="Chania")

    r = await client.get("/api/export/cats")

    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/csv")
    assert "attachment" in r.headers["content-disposition"]
    rows = _csv_rows(r.content)
    assert tuple(rows[0]) == COLUMNS
    row = dict(zip(COLUMNS, rows[1], strict=True))
    assert row["id"] == str(cat.id)
    assert row["name"] == "Luna"
    assert row["region"] == "Chania"
    assert row["public"] == "yes"
    assert row["profile_url"] == f"http://testserver/cats/{cat.id}"


async def test_formulas_are_neutralised(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await _login(client, outbox, db, Role.ADMIN)
    await make_cat(db, None, name="=HYPERLINK(1)")

    rows = _csv_rows((await client.get("/api/export/cats")).content)

    assert rows[1][COLUMNS.index("name")] == "'=HYPERLINK(1)"


async def test_admin_exports_xlsx(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await _login(client, outbox, db, Role.ADMIN)
    await make_public_cat(db, None, name="Luna")

    r = await client.get("/api/export/cats", params={"format": "xlsx"})

    assert r.status_code == 200
    assert r.headers["content-type"].startswith("application/vnd.openxmlformats")
    sheet = load_workbook(io.BytesIO(r.content)).active
    assert isinstance(sheet, Worksheet)
    rows = list(sheet.iter_rows(values_only=True))
    assert rows[0] == COLUMNS
    assert rows[1][COLUMNS.index("name")] == "Luna"


async def test_rescuers_cannot_export(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await _login(client, outbox, db, Role.RESCUER)
    assert (await client.get("/api/export/cats")).status_code == 404


async def test_unknown_format_is_rejected(
    client: AsyncClient, outbox: list[Email], db: AsyncSession
) -> None:
    await _login(client, outbox, db, Role.ADMIN)
    assert (await client.get("/api/export/cats", params={"format": "pdf"})).status_code == 422
