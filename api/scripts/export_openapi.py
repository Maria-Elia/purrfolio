"""Write the API's OpenAPI document for the frontend's types.
Run from api/: uv run python scripts/export_openapi.py"""

import json
from pathlib import Path

from purrfolio.config import Settings
from purrfolio.main import create_app

TARGET = Path(__file__).resolve().parents[2] / "web" / "openapi.json"

# Nothing connects anywhere: the values only satisfy validation.
app = create_app(
    Settings(
        database_url="postgresql+asyncpg://localhost/unused",
        secret_key="x" * 32,
        hook_secret="x" * 32,
        operator_email="operator@example.org",
    )
)
TARGET.parent.mkdir(exist_ok=True)
text = json.dumps(app.openapi(), indent=2, ensure_ascii=False)
TARGET.write_text(text + "\n", encoding="utf-8", newline="\n")
