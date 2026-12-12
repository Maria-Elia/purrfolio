from functools import lru_cache
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from pydantic import EmailStr, Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def _split(value: str) -> list[str]:
    return [item.strip() for item in value.split(",") if item.strip()]


class Settings(BaseSettings):
    # Reads the repo-root .env when run from api/, and api/.env if present.
    model_config = SettingsConfigDict(env_file=("../.env", ".env"), extra="ignore")

    environment: Literal["dev", "test", "prod"] = "dev"
    database_url: str
    secret_key: str = Field(min_length=32)
    operator_email: EmailStr
    app_url: str = "http://localhost:5173"

    # The rescue's name, shown in the app.
    org_name: str = "Purrfolio"

    # Comma-separated option lists, local to each rescue organization.
    regions: str = "Chania,Rethymno,Heraklion,Lasithi"
    vaccines: str = "Rabies,RCP,FeLV,Other"

    # tusd forwards it as X-Hook-Secret to POST /internal/tusd-hooks. At least 32 characters.
    hook_secret: str = Field(min_length=32)
    # tusd's upload folder (originals) and the folder of processed files Caddy serves.
    # Relative paths are relative to the working directory (api/ in development).
    upload_dir: Path = Path("../data/uploads")
    media_dir: Path = Path("../data/media")
    # The built web app's index.html, served with link previews for single cats.
    web_index: Path = Path("../web/dist/index.html")

    mail_backend: Literal["console", "memory", "smtp"] = "console"
    mail_from: str = "Purrfolio <noreply@localhost>"
    # Where answers to the app's emails go, e.g. the rescue's own address.
    mail_reply_to: str = ""
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""

    # Translation of cat texts. The operator setting translation_enabled switches it on.
    translation_provider: Literal["none", "deepl"] = "none"
    deepl_api_key: str = ""
    # https://api.deepl.com for a paid plan.
    deepl_url: str = "https://api-free.deepl.com"

    # Where the source code of this installation is (AGPL section 13). Linked in the footer.
    source_url: str = ""

    session_days: int = 90
    login_code_minutes: int = 10
    login_code_max_attempts: int = 5

    @model_validator(mode="after")
    def _production_needs(self) -> "Settings":
        if self.environment == "prod" and not self.source_url.startswith("https://"):
            raise ValueError("SOURCE_URL (https://...) is required in production")
        return self

    @property
    def app_origin(self) -> str:
        parts = urlsplit(self.app_url)
        return f"{parts.scheme}://{parts.netloc}"

    @property
    def cookie_secure(self) -> bool:
        return self.app_url.startswith("https://")

    @property
    def region_list(self) -> list[str]:
        return _split(self.regions)

    @property
    def vaccine_list(self) -> list[str]:
        return _split(self.vaccines)


@lru_cache
def get_settings() -> Settings:
    return Settings()
