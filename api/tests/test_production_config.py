from email.message import EmailMessage
from typing import Any

import pytest
from pydantic import ValidationError

from purrfolio.config import Settings
from purrfolio.mail import sender
from purrfolio.mail.sender import Email, SmtpEmailSender


def _production(settings: Settings, **changes: Any) -> Settings:
    values = settings.model_dump() | {"environment": "prod", "mail_backend": "smtp"} | changes
    return Settings.model_validate(values)


def test_production_needs_the_source_link(settings: Settings) -> None:
    with pytest.raises(ValidationError, match="SOURCE_URL"):
        _production(settings, source_url="")
    with pytest.raises(ValidationError, match="SOURCE_URL"):
        _production(settings, source_url="http://example.org/code")
    assert _production(settings, source_url="https://github.com/example/purrfolio")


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
    monkeypatch.setattr(sender.smtplib, "SMTP", FakeSmtp)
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
