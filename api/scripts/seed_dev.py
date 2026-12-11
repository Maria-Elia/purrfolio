"""Fill the development database with demo cats.
Run from api/: uv run python scripts/seed_dev.py

Photos: every .jpg, .png or .webp in data/stock, or drawn cats if there are none."""

import asyncio
import sys
from datetime import date, timedelta
from pathlib import Path
from typing import Any

from sqlalchemy import func, select

from purrfolio.config import Settings, get_settings
from purrfolio.db import make_engine, make_sessionmaker
from purrfolio.media.files import new_key
from purrfolio.media.processing import process_photo
from purrfolio.models.cat import (
    Cat,
    CatStatus,
    DatePrecision,
    Drawing,
    LabResult,
    Neutered,
    Sex,
    TriState,
    Vaccination,
)
from purrfolio.models.media import Media, MediaKind, MediaStatus

TODAY = date.today()
STOCK = Path("../data/stock")

CATS: list[dict[str, Any]] = [
    {
        "name": "Luna",
        "drawing": Drawing.BLACK_WHITE,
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
        "drawing": Drawing.GINGER,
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
    {
        "name": "Maya",
        "drawing": Drawing.CALICO,
        "sex": Sex.FEMALE,
        "months": 4,
        "region": "Rethymno",
        "energy": 5,
    },
    {
        "name": "Aris",
        "drawing": Drawing.BLACK,
        "sex": Sex.MALE,
        "months": 14,
        "region": "Chania",
        "status": CatStatus.RESERVED,
        "affection": 2,
    },
    {
        "name": "Kalliope",
        "drawing": Drawing.WHITE,
        "sex": Sex.FEMALE,
        "months": 38,
        "region": "Lasithi",
        "special_needs": "Spezialfutter für die Nieren",
        "indoor_only": TriState.YES,
    },
    {
        "name": "Filou",
        "drawing": Drawing.TABBY,
        "sex": Sex.MALE,
        "months": 2,
        "region": "Chania",
        "status": CatStatus.AVAILABLE_FROM,
        "available_from": TODAY + timedelta(days=40),
        "neutered": Neutered.PLANNED,
    },
    {
        "name": "Zoe",
        "drawing": Drawing.TORTOISESHELL,
        "sex": Sex.FEMALE,
        "months": 7,
        "region": "Heraklion",
    },
    {
        "name": "Odysseus",
        "drawing": Drawing.GREY,
        "sex": Sex.MALE,
        "months": 60,
        "region": "Rethymno",
    },
    {
        "name": "Mimi",
        "drawing": Drawing.GINGER_WHITE,
        "sex": Sex.FEMALE,
        "months": 11,
        "region": "Chania",
    },
]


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
                Vaccination(cat_id=cat.id, vaccine="Rabies", given_on=TODAY - timedelta(days=20))
            )
            for position in range(2 if index == 0 else 1) if photos else ():
                source = photos[(index + position * len(CATS)) % len(photos)]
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
