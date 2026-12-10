from fastapi import APIRouter
from sqlalchemy import text

from purrfolio.deps import Db

router = APIRouter(tags=["health"])


@router.get("/api/health")
async def health(db: Db) -> dict[str, str]:
    await db.execute(text("SELECT 1"))
    return {"status": "ok"}
