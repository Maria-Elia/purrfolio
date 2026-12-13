import smtplib
from email.message import EmailMessage
from typing import Any

import pytest
from pydantic import ValidationError

from purrfolio.config import Settings
from purrfolio.mail.sender import Email, SmtpEmailSender

COMPLETE = {
    "environment": "prod",
    "mail_backend": "smtp",
    "source_url": "https://github.com/example/purrfolio",
    "org_address": "Hauptstr. 1, 12345 Musterstadt",
    "privacy_email": "datenschutz@example.org",
}


def _production(settings: Settings, **changes: Any) -> Settings:
    return Settings.model_validate(settings.model_dump() | COMPLETE | changes)


def test_production_needs_the_source_link(settings: Settings) -> None:
    with pytest.raises(ValidationError, match="SOURCE_URL"):
        _production(settings, source_url="")
    with pytest.raises(ValidationError, match="SOURCE_URL"):
        _production(settings, source_url="http://example.org/code")
    assert _production(settings)


@pytest.mark.parametrize("missing", ["org_address", "privacy_email"])
def test_production_needs_who_is_responsible_for_the_data(settings: Settings, missing: str) -> None:
    with pytest.raises(ValidationError, match="ORG_ADDRESS and PRIVACY_EMAIL"):
        _production(settings, **{missing: "  "})


def test_processors_are_separated_by_semicolons(settings: Settings) -> None:
    changed = settings.model_copy(update={"processors": " one.com, Hosting ; ; Brevo, E-Mail;"})
    assert changed.processor_list == ["one.com, Hosting", "Brevo, E-Mail"]


class FakeSmtp:
    sent: list[EmailMessage] = []

    def __init__(self, host: str, port: int, timeout: int) -> None:
        pass

    def __enter__(self) -> "FakeSmtp":
        return self

    def __exit__(self, *args: object) -> None:
        pass

    def starttls(self, context: object) -> None:
        pass

    def login(self, user: str, password: str) -> None:
        pass

    def send_message(self, message: EmailMessage) -> None:
        self.sent.append(message)


@pytest.fixture
def smtp(monkeypatch: pytest.MonkeyPatch) -> list[EmailMessage]:
    FakeSmtp.sent = []
    monkeypatch.setattr(smtplib, "SMTP", FakeSmtp)
    return FakeSmtp.sent


async def test_answers_go_to_the_reply_to_address(
    settings: Settings, smtp: list[EmailMessage]
) -> None:
    configured = settings.model_copy(
        update={"mail_from": "Purrfolio <noreply@example.org>", "mail_reply_to": "hi@example.org"}
    )
    await SmtpEmailSender(configured).send(Email("anna@example.com", "Hallo", "Text"))

    [message] = smtp
    assert message["From"] == "Purrfolio <noreply@example.org>"
    assert message["Reply-To"] == "hi@example.org"
    assert message["To"] == "anna@example.com"


async def test_without_reply_to_there_is_none(settings: Settings, smtp: list[EmailMessage]) -> None:
    await SmtpEmailSender(settings).send(Email("anna@example.com", "Hallo", "Text"))
    assert smtp[0]["Reply-To"] is None


def test_analytics_need_a_script_and_a_site(settings: Settings) -> None:
    with pytest.raises(ValidationError, match="ANALYTICS_SCRIPT_URL"):
        settings.model_validate(settings.model_dump() | {"analytics_provider": "plausible"})
    with pytest.raises(ValidationError, match="ANALYTICS_SCRIPT_URL"):
        settings.model_validate(
            settings.model_dump()
            | {
                "analytics_provider": "umami",
                "analytics_script_url": "http://stats.example.org/script.js",
                "analytics_site_id": "abc",
            }
        )
    ok = settings.model_validate(
        settings.model_dump()
        | {
            "analytics_provider": "umami",
            "analytics_script_url": "/stats/script.js",
            "analytics_site_id": "abc",
        }
    )
    assert ok.analytics_provider == "umami"


def test_goatcounter_needs_its_count_address(settings: Settings) -> None:
    goatcounter = settings.model_dump() | {
        "analytics_provider": "goatcounter",
        "analytics_script_url": "https://gc.zgo.at/count.js",
    }
    with pytest.raises(ValidationError, match="GoatCounter"):
        settings.model_validate(goatcounter | {"analytics_site_id": "katzen"})
    ok = settings.model_validate(
        goatcounter | {"analytics_site_id": "https://katzen.goatcounter.com/count"}
    )
    assert ok.analytics_provider == "goatcounter"
