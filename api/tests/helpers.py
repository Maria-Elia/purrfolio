import re
import subprocess
from collections.abc import Callable
from datetime import date
from pathlib import Path
from typing import Any

from httpx import AsyncClient
from PIL import Image
from sqlalchemy.ext.asyncio import AsyncSession

from purrfolio.auth.sessions import SESSION_COOKIE, create_session
from purrfolio.config import Settings
from purrfolio.mail.sender import Email
from purrfolio.models.cat import Cat, DatePrecision, Sex
from purrfolio.models.media import Media, MediaKind, MediaStatus
from purrfolio.models.setting import Setting
from purrfolio.models.thread import Message, Thread
from purrfolio.models.user import Role, User
from purrfolio.timeutil import utcnow

CODE_RE = re.compile(r"\b(\d{6})\b")
HOOK_SECRET = "test-hook-secret-that-is-long-enough-12345"

# The publish minimum, apart from the photo (see make_public_cat).
PUBLISHABLE: dict[str, Any] = {
    "name": "Luna",
    "sex": Sex.FEMALE,
    "birth_date": date(2026, 3, 1),
    "birth_date_precision": DatePrecision.MONTH,
}


async def make_user(
    db: AsyncSession,
    email: str,
    role: Role,
    *,
    name: str = "Test User",
    active: bool = True,
) -> User:
    user = User(email=email, name=name, role=role, language="de", active=active)
    db.add(user)
    await db.commit()
    return user


async def login_as(client: AsyncClient, outbox: list[Email], email: str) -> None:
    response = await client.post("/api/auth/request-code", json={"email": email})
    assert response.status_code == 202, response.text
    message = next(m for m in reversed(outbox) if m.to == email)
    match = CODE_RE.search(message.body)
    assert match is not None
    response = await client.post(
        "/api/auth/verify-code", json={"email": email, "code": match.group(1)}
    )
    assert response.status_code == 200, response.text


async def make_cat(db: AsyncSession, rescuer: User | None, **fields: Any) -> Cat:
    cat = Cat(rescuer_id=rescuer.id if rescuer else None, **fields)
    db.add(cat)
    await db.commit()
    return cat


async def add_media(
    db: AsyncSession,
    cat: Cat,
    *,
    kind: MediaKind = MediaKind.PHOTO,
    status: MediaStatus = MediaStatus.READY,
    **fields: Any,
) -> Media:
    media = Media(cat_id=cat.id, kind=kind, status=status, **fields)
    db.add(media)
    await db.commit()
    return media


async def make_public_cat(db: AsyncSession, rescuer: User | None, **fields: Any) -> Cat:
    """A cat that meets the publish minimum, with one ready photo. `fields` override."""
    cat = await make_cat(db, rescuer, **{**PUBLISHABLE, **fields})
    await add_media(db, cat)
    return cat


async def set_setting(db: AsyncSession, key: str, value: Any) -> None:
    db.add(Setting(key=key, value=value))
    await db.commit()


async def session_cookie(db: AsyncSession, user: User, settings: Settings) -> str:
    """A Cookie header value with a fresh session for `user` (what a browser would send)."""
    token = await create_session(db, user, settings=settings, now=utcnow())
    await db.commit()
    return f"{SESSION_COOKIE}={token}"


def hook_event(
    type_: str,
    *,
    cookie: str | None = None,
    origin: str | None = "http://testserver",  # tests' app origin (conftest.TEST_ORIGIN)
    metadata: dict[str, str] | None = None,
    size: int | None = 1000,
    offset: int = 0,
    upload_id: str | None = None,
    deferred: bool = False,
) -> dict[str, Any]:
    """A tusd v2 hook request body. Header holds the *browser's* request headers."""
    header: dict[str, list[str]] = {"Tus-Resumable": ["1.0.0"]}
    if origin is not None:
        header["Origin"] = [origin]
    if cookie is not None:
        header["Cookie"] = [f"theme=dark; {cookie}"]
    return {
        "Type": type_,
        "Event": {
            "Upload": {
                "ID": upload_id,
                "Size": size,
                "SizeIsDeferred": deferred,
                "Offset": offset,
                "MetaData": metadata or {},
                "IsPartial": False,
                "IsFinal": False,
                "PartialUploads": None,
                "Storage": None,
            },
            "HTTPRequest": {
                "Method": "POST",
                "URI": "/uploads/",
                "RemoteAddr": "127.0.0.1:54321",
                "Header": header,
            },
        },
    }


GPS_IFD = 0x8825


def write_jpeg(
    path: Path,
    *,
    size: tuple[int, int] = (3000, 2000),
    orientation: int | None = None,
    gps: bool = True,
) -> Path:
    """A JPEG like a phone writes it: EXIF with camera make, optional orientation and GPS."""
    image = Image.new("RGB", size, (200, 120, 50))
    exif = Image.Exif()
    exif[0x010F] = "PhoneMaker"  # Make
    if orientation is not None:
        exif[0x0112] = orientation  # Orientation
    if gps:
        exif.get_ifd(GPS_IFD).update({1: "N", 2: (35.0, 30.0, 49.7), 3: "E", 4: (24.0, 1.0, 4.8)})
    image.save(path, "JPEG", exif=exif, quality=90)
    return path


def write_video(
    path: Path, *, seconds: float, size: str = "1280x960", tags: dict[str, str] | None = None
) -> Path:
    """A test MOV video with sound. `tags` become container metadata (like a phone's GPS)."""
    args = [
        "ffmpeg", "-nostdin", "-y", "-v", "error",
        "-f", "lavfi", "-i", f"testsrc2=size={size}:rate=25:duration={seconds}",
        "-f", "lavfi", "-i", f"sine=frequency=440:duration={seconds}",
        "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-shortest",
    ]  # fmt: skip
    for key, value in (tags or {}).items():
        args += ["-metadata", f"{key}={value}"]
    args += ["-movflags", "use_metadata_tags", "-f", "mov", str(path)]
    subprocess.run(args, check=True, capture_output=True)
    return path


async def make_thread(db: AsyncSession, cat: Cat, adopter: User, **fields: Any) -> Thread:
    thread = Thread(cat_id=cat.id, adopter_id=adopter.id, **fields)
    db.add(thread)
    await db.commit()
    return thread


async def write_message(
    db: AsyncSession,
    thread: Thread,
    author: User | None,
    body: str = "Is she good with dogs?",
    **fields: Any,
) -> Message:
    """A message stored directly, without the API's side effects (waiting state, emails)."""
    message = Message(
        thread_id=thread.id, author_id=author.id if author else None, body=body, **fields
    )
    db.add(message)
    await db.commit()
    return message


async def logged_in(
    make_client: Callable[..., AsyncClient], outbox: list[Email], user: User
) -> AsyncClient:
    """A client with a session for `user`. Mind the login rate limit: at most
    10 logins per test (all test clients share one IP)."""
    client = make_client()
    await login_as(client, outbox, user.email)
    return client
