import asyncio
import logging
import smtplib
import ssl
from dataclasses import dataclass
from email.message import EmailMessage
from typing import Protocol

from purrfolio.config import Settings

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Email:
    to: str
    subject: str
    body: str


class EmailSender(Protocol):
    async def send(self, email: Email) -> None: ...


class MemoryEmailSender:
    """Keeps emails in a list. For tests."""

    def __init__(self) -> None:
        self.outbox: list[Email] = []

    async def send(self, email: Email) -> None:
        self.outbox.append(email)


class ConsoleEmailSender:
    """Logs emails instead of sending them. For local development."""

    async def send(self, email: Email) -> None:
        logger.warning("EMAIL to %s | %s\n%s", email.to, email.subject, email.body)


class SmtpEmailSender:
    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    async def send(self, email: Email) -> None:
        await asyncio.to_thread(self._send_sync, email)

    def _send_sync(self, email: Email) -> None:
        s = self._settings
        message = EmailMessage()
        message["From"] = s.mail_from
        message["To"] = email.to
        message["Subject"] = email.subject
        if s.mail_reply_to:
            message["Reply-To"] = s.mail_reply_to
        message.set_content(email.body)
        with smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=15) as smtp:
            smtp.starttls(context=ssl.create_default_context())
            if s.smtp_user:
                smtp.login(s.smtp_user, s.smtp_password)
            smtp.send_message(message)


def make_email_sender(settings: Settings) -> EmailSender:
    if settings.environment == "prod" and settings.mail_backend != "smtp":
        raise RuntimeError("MAIL_BACKEND must be 'smtp' in production")
    match settings.mail_backend:
        case "memory":
            return MemoryEmailSender()
        case "console":
            return ConsoleEmailSender()
        case "smtp":
            return SmtpEmailSender(settings)
