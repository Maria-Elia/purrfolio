import logging
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, EmailStr

from purrfolio.auth.codes import issue_code
from purrfolio.deps import AppSettings, Db, Mailer, client_ip
from purrfolio.mail.sender import Email
from purrfolio.mail.templates import LOGIN_CODE, render
from purrfolio.ratelimit import hit
from purrfolio.timeutil import utcnow
from purrfolio.users.service import get_user_by_email, normalize_email

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/auth", tags=["auth"])

RATE_WINDOW = timedelta(minutes=15)
CODES_PER_EMAIL = 3
CODES_PER_IP = 10
GENERIC_ANSWER = {"detail": "If this address can receive email, a code is on its way."}


class RequestCodeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: EmailStr
    language: Literal["de", "en"] = "de"


@router.post("/request-code", status_code=202)
async def request_code(
    body: RequestCodeIn, request: Request, db: Db, settings: AppSettings, mailer: Mailer
) -> dict[str, str]:
    now = utcnow()
    email = normalize_email(body.email)

    email_ok = await hit(
        db, f"code:email:{email}", limit=CODES_PER_EMAIL, window=RATE_WINDOW, now=now
    )
    ip_ok = await hit(
        db, f"code:ip:{client_ip(request)}", limit=CODES_PER_IP, window=RATE_WINDOW, now=now
    )
    if not (email_ok and ip_ok):
        await db.commit()
        raise HTTPException(status_code=429, detail="Too many requests. Please try again later.")

    user = await get_user_by_email(db, email)
    if user is not None and not user.active:
        await db.commit()
        return GENERIC_ANSWER  # same answer, no email: nothing reveals the account state

    code = await issue_code(db, email=email, settings=settings, now=now)
    await db.commit()

    language = user.language if user else body.language
    subject, text = render(LOGIN_CODE, language, code=code, minutes=settings.login_code_minutes)
    try:
        await mailer.send(Email(to=email, subject=subject, body=text))
    except Exception:
        logger.exception("Sending the login code email failed")
    return GENERIC_ANSWER
