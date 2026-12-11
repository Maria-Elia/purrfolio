"""Fill the development database with demo cats.
Run from api/: uv run python scripts/seed_dev.py

Photos: every .jpg, .png or .webp in data/stock, or drawn placeholders if there are none."""

import asyncio
import sys
import tempfile
from datetime import date, timedelta
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw
from sqlalchemy import func, select

from purrfolio.config import Settings, get_settings
from purrfolio.db import make_engine, make_sessionmaker
from purrfolio.media.files import new_key
from purrfolio.media.processing import process_photo
from purrfolio.models.cat import (
    Cat,
    CatStatus,
    DatePrecision,
    LabResult,
    Neutered,
    Sex,
    TriState,
    Vaccination,
)
from purrfolio.models.media import Media, MediaKind, MediaStatus

TODAY = date.today()
STOCK = Path("../data/stock")
# Wall and fur.
COLORS = [
    ("#cfd4d1", "#4a4744"),
    ("#d9d3ca", "#b98a5c"),
    ("#c5ced3", "#8c8f92"),
    ("#d6d2cf", "#2f2d2e"),
]

CATS: list[dict[str, Any]] = [
    {
        "name": "Luna",
        "sex": Sex.FEMALE,
        "months": 9,
        "region": "Chania",
        "neutered": Neutered.YES,
        "good_with_cats": TriState.YES,
        "energy": 3,
        "affection": 5,
        "fiv": LabResult.NEGATIVE,
        "felv": LabResult.NEGATIVE,
        "microchip": True,
        "eu_passport": True,
        "travel_ready_date": TODAY + timedelta(days=86),
        "description_lang": "de",
        "description": "Luna wurde am Hafen von Chania gefunden, allein und viel zu dünn. "
        "Heute schläft sie am liebsten auf dem Sofa, mit dem Kopf auf deinem Arm.",
    },
    {
        "name": "Nikos",
        "sex": Sex.MALE,
        "months": 26,
        "region": "Heraklion",
        "neutered": Neutered.YES,
        "good_with_cats": TriState.YES,
        "good_with_dogs": TriState.YES,
        "good_with_kids": TriState.YES,
        "energy": 2,
        "affection": 4,
        "description_lang": "en",
        "description": "Nikos gets along with everyone and loves a sunny windowsill.",
    },
    {"name": "Maya", "sex": Sex.FEMALE, "months": 4, "region": "Rethymno", "energy": 5},
    {
        "name": "Aris",
        "sex": Sex.MALE,
        "months": 14,
        "region": "Chania",
        "status": CatStatus.RESERVED,
        "affection": 2,
    },
    {
        "name": "Kalliope",
        "sex": Sex.FEMALE,
        "months": 38,
        "region": "Lasithi",
        "special_needs": "Spezialfutter für die Nieren",
        "indoor_only": TriState.YES,
    },
    {
        "name": "Filou",
        "sex": Sex.MALE,
        "months": 2,
        "region": "Chania",
        "status": CatStatus.AVAILABLE_FROM,
        "available_from": TODAY + timedelta(days=40),
        "neutered": Neutered.PLANNED,
    },
    {"name": "Zoe", "sex": Sex.FEMALE, "months": 7, "region": "Heraklion"},
    {"name": "Odysseus", "sex": Sex.MALE, "months": 60, "region": "Rethymno"},
    {"name": "Mimi", "sex": Sex.FEMALE, "months": 11, "region": "Chania"},
]


def draw_placeholder(path: Path, index: int) -> None:
    """A flat cat face. Enough to judge the layout."""
    wall, fur = COLORS[index % len(COLORS)]
    image = Image.new("RGB", (900, 1100), wall)
    draw = ImageDraw.Draw(image)
    draw.polygon([(230, 620), (260, 300), (440, 440)], fill=fur)
    draw.polygon([(670, 620), (640, 300), (460, 440)], fill=fur)
    draw.ellipse([220, 400, 680, 820], fill=fur)
    draw.ellipse([140, 760, 760, 1400], fill=fur)
    for x in (340, 560):
        draw.ellipse([x - 48, 560, x + 48, 664], fill="#c9b35e")
        draw.ellipse([x - 16, 566, x + 16, 658], fill="#1b1b24")
    draw.polygon([(426, 690), (474, 690), (450, 720)], fill="#c98f8c")
    image.save(path, quality=90)


def stock_photos() -> list[Path]:
    return sorted(p for p in STOCK.glob("*") if p.suffix.lower() in {".jpg", ".png", ".webp"})


async def seed(settings: Settings) -> None:
    engine = make_engine(settings.database_url)
    media_dir = settings.media_dir
    media_dir.mkdir(parents=True, exist_ok=True)
    photos = stock_photos()
    async with make_sessionmaker(engine)() as db:
        if await db.scalar(select(func.count()).select_from(Cat)):
            print("There are cats already. Nothing changed.")
            await engine.dispose()
            return
        with tempfile.TemporaryDirectory() as tmp:
            for index, entry in enumerate(CATS):
                fields = dict(entry)
                born = TODAY - timedelta(days=round(fields.pop("months") * 30.5))
                cat = Cat(
                    **fields,
                    birth_date=born.replace(day=1),
                    birth_date_precision=DatePrecision.MONTH,
                )
                db.add(cat)
                await db.flush()
                db.add(
                    Vaccination(
                        cat_id=cat.id, vaccine="Rabies", given_on=TODAY - timedelta(days=20)
                    )
                )
                for position in range(2 if index == 0 else 1):
                    if photos:
                        source = photos[(index + position * len(CATS)) % len(photos)]
                    else:
                        source = Path(tmp) / f"{index}-{position}.jpg"
                        draw_placeholder(source, index + position)
                    key = new_key()
                    process_photo(source, media_dir, key)
                    db.add(
                        Media(
                            cat_id=cat.id,
                            kind=MediaKind.PHOTO,
                            status=MediaStatus.READY,
                            position=position,
                            file_key=key,
                        )
                    )
        await db.commit()
    await engine.dispose()
    print(f"Added {len(CATS)} cats.")


if __name__ == "__main__":
    config = get_settings()
    if config.environment != "dev":
        sys.exit("Only for development (ENVIRONMENT=dev).")
    asyncio.run(seed(config))
