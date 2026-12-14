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
    # The privacy notice names the rescue as controller (GDPR Art. 13): its postal
    # address (comma-separated lines), an email for privacy questions, and the
    # processors that receive personal data, separated by semicolons.
    org_address: str = ""
    privacy_email: str = ""
    processors: str = ""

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
    translation_provider: Literal["none", "deepl", "microsoft"] = "none"
    deepl_api_key: str = ""
    # https://api.deepl.com for a paid plan.
    deepl_url: str = "https://api-free.deepl.com"
    # Microsoft Translator (Azure). A resource behind a firewall needs its own address:
    # https://<name>.cognitiveservices.azure.com/translator/text/v3.0/translate
    microsoft_translator_key: str = ""
    microsoft_translator_region: str = ""
    microsoft_translator_url: str = "https://api.cognitive.microsofttranslator.com/translate"

    # Where the source code of this installation is (AGPL section 13). Linked in the footer.
    source_url: str = ""

    # Visitor statistics, loaded only after a visitor agrees in the consent banner.
    # plausible: the script URL and the site's domain. umami: the script URL and the
    # website id. The script's origin also has to be in the CSP (see deploy/).
    analytics_provider: Literal["none", "plausible", "umami", "goatcounter"] = "none"
    analytics_script_url: str = ""
    analytics_site_id: str = ""

    session_days: int = 90
    login_code_minutes: int = 10
    login_code_max_attempts: int = 5

    @model_validator(mode="after")
    def _production_needs(self) -> "Settings":
        if self.analytics_provider != "none":
            url = self.analytics_script_url
            if not (url.startswith(("https://", "/")) and self.analytics_site_id.strip()):
                raise ValueError(
                    "ANALYTICS_SCRIPT_URL (https://... or /path) and ANALYTICS_SITE_ID are "
                    "required when ANALYTICS_PROVIDER is set"
                )
            # GoatCounter's site is the address it counts at, e.g. https://code.goatcounter.com/count.
            if self.analytics_provider == "goatcounter" and not self.analytics_site_id.startswith(
                "https://"
            ):
                raise ValueError("ANALYTICS_SITE_ID is GoatCounter's https://.../count address")
        if self.environment != "prod":
            return self
        if not self.source_url.startswith("https://"):
            raise ValueError("SOURCE_URL (https://...) is required in production")
        if not self.org_address.strip() or not self.privacy_email.strip():
            raise ValueError("ORG_ADDRESS and PRIVACY_EMAIL are required in production")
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

    @property
    def processor_list(self) -> list[str]:
        return [line.strip() for line in self.processors.split(";") if line.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
