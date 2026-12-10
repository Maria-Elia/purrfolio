"""Turning uploads into the files we serve. Pure, synchronous functions; the worker runs
them in a thread.

Anything that can never succeed raises InvalidMediaError. Its message describes what is
wrong with the file (nothing about the server) and is shown to the uploader. Server
problems (ffmpeg missing, disk full) raise other exceptions and are retried."""

import json
import shutil
import subprocess
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

PHOTO_FORMATS = frozenset({"JPEG", "PNG", "WEBP"})
MAX_PIXELS = 50_000_000
FULL_SIZE = 1600
THUMB_SIZE = 400
WEBP_QUALITY = 80
DURATION_TOLERANCE = 1.0  # seconds
PROBE_TIMEOUT = 60
CONVERT_TIMEOUT = 600
# Landscape videos become 720 px high, portrait videos 720 px wide. Never enlarged;
# sizes are even because H.264 needs that. Quotes protect the commas inside the filter.
SCALE_720 = (
    "scale='if(gte(iw,ih),-2,trunc(min(720,iw)/2)*2)':'if(gte(iw,ih),trunc(min(720,ih)/2)*2,-2)'"
)


class InvalidMediaError(Exception):
    """The file can never be processed. The message is safe to show to the uploader."""


def process_photo(source: Path, media_dir: Path, key: str) -> list[Path]:
    """Re-encode a photo upright and without any metadata as
    <key>-full.webp (max 1600 px) and <key>-thumb.webp (max 400 px)."""
    try:
        with Image.open(source) as image:
            if image.format not in PHOTO_FORMATS:
                raise InvalidMediaError("This is not a JPEG, PNG or WebP photo")
            if image.width * image.height > MAX_PIXELS:
                raise InvalidMediaError("This photo has too many pixels")
            image.load()
            upright = ImageOps.exif_transpose(image)  # a new image, usable after close
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, SyntaxError) as exc:
        raise InvalidMediaError("This photo can't be read") from exc
    return _write_stills(upright, media_dir, key, full_name=f"{key}-full.webp")


def probe_video(source: Path) -> float:
    """The length in seconds of a real video file."""
    try:
        result = subprocess.run(  # noqa: S603 (fixed arguments, no shell)
            [
                _tool("ffprobe"), "-v", "error", "-print_format", "json",
                "-show_format", "-show_streams", str(source),
            ],
            capture_output=True,
            timeout=PROBE_TIMEOUT,
            check=False,
        )  # fmt: skip
    except subprocess.TimeoutExpired as exc:
        raise InvalidMediaError("This video can't be read") from exc
    if result.returncode != 0:
        raise InvalidMediaError("This video can't be read")

    info = json.loads(result.stdout or b"{}")
    container = info.get("format", {})
    format_name = str(container.get("format_name", ""))
    is_still_image = "image2" in format_name or format_name.endswith("_pipe")
    has_video = any(s.get("codec_type") == "video" for s in info.get("streams", []))
    if is_still_image or not has_video:
        raise InvalidMediaError("This is not a video")
    try:
        duration = float(container["duration"])
    except (KeyError, TypeError, ValueError) as exc:
        raise InvalidMediaError("This video's length is unknown") from exc
    if duration <= 0:
        raise InvalidMediaError("This video's length is unknown")
    return duration


def process_video(
    source: Path, media_dir: Path, key: str, *, max_seconds: int
) -> tuple[list[Path], float]:
    """Convert to a 720p H.264/AAC MP4 with faststart and no metadata, and extract
    a poster and thumbnail still. Returns the files and the length in seconds."""
    duration = probe_video(source)
    if duration > max_seconds + DURATION_TOLERANCE:
        raise InvalidMediaError(f"This video is longer than {max_seconds} seconds")

    video = media_dir / f"{key}.mp4"
    _ffmpeg(
        [
            "-i", str(source),
            "-map", "0:v:0", "-map", "0:a:0?",
            "-map_metadata", "-1", "-map_chapters", "-1",
            "-vf", SCALE_720,
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "128k", "-ac", "2",
            "-movflags", "+faststart",
            "-t", str(max_seconds + DURATION_TOLERANCE),
            str(video),
        ],
        timeout=CONVERT_TIMEOUT,
    )  # fmt: skip

    frame = media_dir / f"{key}-frame.png"
    try:
        _ffmpeg(
            ["-ss", f"{min(1.0, duration / 2):.2f}", "-i", str(video), "-frames:v", "1",
             str(frame)],
            timeout=PROBE_TIMEOUT,
        )  # fmt: skip
        with Image.open(frame) as still:
            still.load()
            stills = _write_stills(still, media_dir, key, full_name=f"{key}-poster.webp")
    finally:
        frame.unlink(missing_ok=True)
    return [video, *stills], duration


def _write_stills(image: Image.Image, media_dir: Path, key: str, *, full_name: str) -> list[Path]:
    # A fresh image carries none of the upload's EXIF, XMP, ICC or GPS data.
    clean = Image.new("RGB", image.size)
    clean.paste(image.convert("RGB"))
    paths = []
    for name, size in ((full_name, FULL_SIZE), (f"{key}-thumb.webp", THUMB_SIZE)):
        resized = clean.copy()
        resized.thumbnail((size, size), Image.Resampling.LANCZOS)
        path = media_dir / name
        resized.save(path, "WEBP", quality=WEBP_QUALITY)
        paths.append(path)
    return paths


def _tool(name: str) -> str:
    path = shutil.which(name)
    if path is None:
        raise RuntimeError(f"{name} is not installed")  # a server problem: retried
    return path


def _ffmpeg(args: list[str], *, timeout: int) -> None:
    try:
        result = subprocess.run(  # noqa: S603 (fixed arguments, no shell)
            [_tool("ffmpeg"), "-nostdin", "-y", "-v", "error", *args],
            capture_output=True,
            timeout=timeout,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise InvalidMediaError("Converting this video took too long") from exc
    if result.returncode != 0:
        raise InvalidMediaError("This video can't be converted")
