"""CSV and XLSX export of all cats for admins, with a link to each profile."""

import csv
import io
import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Query, Response
from openpyxl import Workbook
from openpyxl.worksheet.worksheet import Worksheet
from sqlalchemy import select

from purrfolio.cats.rules import completeness
from purrfolio.cats.views import CatRow, load_cats
from purrfolio.deps import AppSettings, CurrentUser, Db
from purrfolio.errors import not_found
from purrfolio.models.user import User
from purrfolio.policy import Action, can
from purrfolio.timeutil import today

router = APIRouter(prefix="/api/export", tags=["export"])

COLUMNS: tuple[str, ...] = (
    "id",
    "name",
    "status",
    "sex",
    "birth_date",
    "region",
    "rescuer",
    "neutered",
    "fiv",
    "felv",
    "completeness",
    "public",
    "adopted_at",
    "archived_at",
    "profile_url",
)

# A cell starting with one of these is run as a formula by Excel/LibreOffice.
FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")
XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def _safe(value: object) -> object:
    if isinstance(value, str) and value.startswith(FORMULA_PREFIXES):
        return "'" + value
    return value


def _rows(
    cats: list[CatRow], rescuers: dict[uuid.UUID, str | None], app_url: str
) -> list[list[object]]:
    rows: list[list[object]] = []
    for row in cats:
        cat = row.cat
        score = completeness(cat, has_photo=row.has_photo, has_vaccination=bool(row.vaccinations))
        rescuer = rescuers.get(cat.rescuer_id) if cat.rescuer_id else None
        rows.append(
            [
                str(cat.id),
                cat.name,
                cat.status.value,
                cat.sex.value if cat.sex else None,
                cat.birth_date,
                cat.region,
                rescuer,
                cat.neutered.value,
                cat.fiv.value,
                cat.felv.value,
                score.percent,
                "yes" if row.is_public else "no",
                cat.adopted_at,
                cat.archived_at.date() if cat.archived_at else None,
                f"{app_url}/cats/{cat.id}",
            ]
        )
    return rows


def _csv(rows: list[list[object]]) -> bytes:
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(COLUMNS)
    for row in rows:
        writer.writerow(["" if value is None else _safe(value) for value in row])
    return buffer.getvalue().encode("utf-8-sig")  # BOM, so Excel reads umlauts correctly


def _xlsx(rows: list[list[object]]) -> bytes:
    workbook = Workbook()
    sheet = workbook.active
    if not isinstance(sheet, Worksheet):
        raise RuntimeError("New workbook has no worksheet")
    sheet.title = "Cats"
    sheet.append(list(COLUMNS))
    for row in rows:
        sheet.append([_safe(value) for value in row])
    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


@router.get("/cats")
async def export_cats(
    db: Db,
    actor: CurrentUser,
    settings: AppSettings,
    file_format: Annotated[Literal["csv", "xlsx"], Query(alias="format")] = "csv",
) -> Response:
    if not can(actor, Action.EXPORT_CATS):
        raise not_found()
    result = await db.execute(select(User.id, User.name))
    rescuers = {user_id: name for user_id, name in result.all()}
    rows = _rows(await load_cats(db), rescuers, settings.app_url)

    filename = f"purrfolio-cats-{today().isoformat()}.{file_format}"
    headers = {"Content-Disposition": f'attachment; filename="{filename}"'}
    if file_format == "xlsx":
        return Response(_xlsx(rows), media_type=XLSX_TYPE, headers=headers)
    return Response(_csv(rows), media_type="text/csv; charset=utf-8", headers=headers)
