import logging
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, EmailStr, Field

from purrfolio.auth.codes import consume_code, issue_code
from purrfolio.auth.sessions import SESSION_COOKIE, create_session, revoke_session
from purrfolio.deps import AppSettings, CurrentUser, Db, Mailer, client_ip
from purrfolio.mail.sender import Email
from purrfolio.mail.templates import LOGIN_CODE, render
from purrfolio.models.user import Role, User
from purrfolio.ratelimit import hit
from purrfolio.timeutil import utcnow
from purrfolio.users.schemas import UserOut
from purrfolio.users.service import get_user_by_email, normalize_email

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/auth", tags=["auth"])

RATE_WINDOW = timedelta(minutes=15)
CODES_PER_EMAIL = 3
CODES_PER_IP = 10
VERIFY_PER_IP = 30
GENERIC_ANSWER = {"detail": "If this address can receive email, a code is on its way."}
INVALID_CODE = "Invalid or expired code"
TOO_MANY = "Too many requests. Please try again later."


class RequestCodeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: EmailStr
    language: Literal["de", "en"] = "de"


class VerifyCodeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: EmailStr
    code: str = Field(pattern=r"^\d{6}$")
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
        raise HTTPException(status_code=429, detail=TOO_MANY)

    user = await get_user_by_email(db, email)
    if user is not None and not user.active:
        await db.commit()
        return GENERIC_ANSWER  # same answer, no email: nothing reveals the account state

    code = await issue_code(db, email=email, settings=settings, now=now)
    await db.commit()

    # The language the page is shown in right now, not the one stored with the account:
    # the person reads this email straight after choosing it.
    subject, text = render(
        LOGIN_CODE, body.language, code=code, minutes=settings.login_code_minutes
    )
    try:
        await mailer.send(Email(to=email, subject=subject, body=text))
    except Exception:
        logger.exception("Sending the login code email failed")
    return GENERIC_ANSWER


@router.post("/verify-code")
async def verify_code(
    body: VerifyCodeIn, request: Request, response: Response, db: Db, settings: AppSettings
) -> UserOut:
    now = utcnow()
    email = normalize_email(body.email)

    ip_ok = await hit(
        db, f"verify:ip:{client_ip(request)}", limit=VERIFY_PER_IP, window=RATE_WINDOW, now=now
    )
    if not ip_ok:
        await db.commit()
        raise HTTPException(status_code=429, detail=TOO_MANY)

    if not await consume_code(db, email=email, code=body.code, settings=settings, now=now):
        await db.commit()
        raise HTTPException(status_code=400, detail=INVALID_CODE)

    user = await get_user_by_email(db, email)
    if user is None:
        # Unknown emails become adopters. Rescuers and admins exist only by invitation.
        user = User(email=email, role=Role.ADOPTER, language=body.language, active=True)
        db.add(user)
        await db.flush()
    elif not user.active:
        await db.commit()
        raise HTTPException(status_code=400, detail=INVALID_CODE)
    else:
        user.language = body.language  # later emails follow the language chosen on the page

    token = await create_session(db, user, settings=settings, now=now)
    await db.commit()

    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=settings.session_days * 24 * 60 * 60,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )
    return UserOut.model_validate(user)


@router.get("/me")
async def me(user: CurrentUser) -> UserOut:
    return UserOut.model_validate(user)


@router.post("/logout", status_code=204)
async def logout(request: Request, response: Response, db: Db) -> None:
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        await revoke_session(db, token)
        await db.commit()
    response.delete_cookie(SESSION_COOKIE, path="/")
