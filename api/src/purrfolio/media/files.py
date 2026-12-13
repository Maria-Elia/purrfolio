"""Names and URLs of media files. Pure functions, shared by the API and the worker.

Every name is built from a 32-character hex key we generated ourselves. Names coming
from a URL or from disk are checked against a strict pattern before use, so no request
data ever becomes part of a path."""

import hashlib
import re
import secrets

from purrfolio.models.media import MediaKind

MEDIA_URL_PREFIX = "/media/"
_OUTPUT_RE = re.compile(r"(?P<key>[0-9a-f]{32})(?:-(?:full|thumb|poster))?\.(?:webp|mp4)")
_UPLOAD_RE = re.compile(r"(?P<key>[0-9a-f]{32})(?:\.(?:info|lock))?")


def new_key() -> str:
    return secrets.token_hex(16)


def output_names(kind: MediaKind, key: str) -> list[str]:
    """The files served for one media item. Photos: full and thumbnail.
    Videos: the video, a poster still and a thumbnail still."""
    if kind == MediaKind.PHOTO:
        return [f"{key}-full.webp", f"{key}-thumb.webp"]
    return [f"{key}.mp4", f"{key}-poster.webp", f"{key}-thumb.webp"]


def media_url(name: str) -> str:
    return MEDIA_URL_PREFIX + name


def upload_ref(upload_id: str) -> str:
    """Lets the phone that sent a file find it among the cat's media, so it can keep showing
    its own copy until the server's is ready. The phone knows the upload id from tusd's
    address; everyone else only sees this hash, which can't be turned back into the id."""
    return hashlib.sha256(upload_id.encode()).hexdigest()[:16]


def key_from_uri(uri: str) -> str | None:
    """The file key of a /media/... URI (query string ignored), or None."""
    path = uri.split("?", 1)[0]
    if not path.startswith(MEDIA_URL_PREFIX):
        return None
    return key_of_file(path.removeprefix(MEDIA_URL_PREFIX))


def key_of_file(name: str) -> str | None:
    """The key of a processed file's name, or None if the name isn't one of ours."""
    match = _OUTPUT_RE.fullmatch(name)
    return match["key"] if match else None


def upload_of_file(name: str) -> str | None:
    """The upload id of a file in tusd's folder (<id>, <id>.info or <id>.lock), or None."""
    match = _UPLOAD_RE.fullmatch(name)
    return match["key"] if match else None
