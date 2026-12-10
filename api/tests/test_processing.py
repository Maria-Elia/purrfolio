import json
import subprocess
from pathlib import Path
from typing import Any

import pytest
from PIL import Image

from purrfolio.media.files import (
    key_from_uri,
    key_of_file,
    media_url,
    new_key,
    output_names,
    upload_of_file,
)
from purrfolio.media.processing import (
    InvalidMediaError,
    probe_video,
    process_photo,
    process_video,
)
from purrfolio.models.media import MediaKind
from tests.helpers import GPS_IFD, write_jpeg, write_video

KEY = "0123456789abcdef0123456789abcdef"


def _ffprobe(path: Path) -> dict[str, Any]:
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-print_format", "json", "-show_format", "-show_streams",
         str(path)],
        check=True,
        capture_output=True,
    )  # fmt: skip
    info: dict[str, Any] = json.loads(result.stdout)
    return info


def _tags(info: dict[str, Any]) -> set[str]:
    tags = {key.lower() for key in info["format"].get("tags", {})}
    for stream in info["streams"]:
        tags |= {key.lower() for key in stream.get("tags", {})}
    return tags


# --- names -------------------------------------------------------------------------------


def test_names_and_urls() -> None:
    assert len(new_key()) == 32
    assert output_names(MediaKind.PHOTO, KEY) == [f"{KEY}-full.webp", f"{KEY}-thumb.webp"]
    assert output_names(MediaKind.VIDEO, KEY) == [
        f"{KEY}.mp4",
        f"{KEY}-poster.webp",
        f"{KEY}-thumb.webp",
    ]
    assert media_url(f"{KEY}.mp4") == f"/media/{KEY}.mp4"


@pytest.mark.parametrize(
    ("uri", "expected"),
    [
        (f"/media/{KEY}-thumb.webp", KEY),
        (f"/media/{KEY}.mp4?v=2", KEY),
        (f"/media/{KEY}-huge.webp", None),
        (f"/media/{KEY}.exe", None),
        ("/media/../../etc/passwd", None),
        (f"/api/{KEY}.mp4", None),
        ("", None),
    ],
)
def test_key_from_uri(uri: str, expected: str | None) -> None:
    assert key_from_uri(uri) == expected


def test_file_names_on_disk() -> None:
    assert key_of_file(f"{KEY}-poster.webp") == KEY
    assert key_of_file("notes.txt") is None
    assert upload_of_file(KEY) == KEY
    assert upload_of_file(f"{KEY}.info") == KEY
    assert upload_of_file(f"{KEY}.lock") == KEY
    assert upload_of_file(f"{KEY}.exe") is None


# --- photos ------------------------------------------------------------------------------


def test_photo_becomes_webp_without_metadata(tmp_path: Path) -> None:
    source = write_jpeg(tmp_path / "upload")
    with Image.open(source) as original:
        assert original.getexif().get_ifd(GPS_IFD)  # the test photo really has GPS data

    paths = process_photo(source, tmp_path, KEY)

    assert [p.name for p in paths] == [f"{KEY}-full.webp", f"{KEY}-thumb.webp"]
    for path, longest_side in zip(paths, (1600, 400), strict=True):
        with Image.open(path) as out:
            assert out.format == "WEBP"
            assert max(out.size) == longest_side
            assert len(out.getexif()) == 0
            assert not {"exif", "xmp", "icc_profile"} & set(out.info)


def test_photo_is_turned_upright(tmp_path: Path) -> None:
    # Orientation 6: the camera stored the picture lying on its side.
    source = write_jpeg(tmp_path / "upload", size=(800, 400), orientation=6, gps=False)

    full, _ = process_photo(source, tmp_path, KEY)

    with Image.open(full) as out:
        assert out.size == (400, 800)


def test_small_photo_is_not_enlarged(tmp_path: Path) -> None:
    source = write_jpeg(tmp_path / "upload", size=(300, 200))

    full, thumb = process_photo(source, tmp_path, KEY)

    with Image.open(full) as out:
        assert out.size == (300, 200)
    with Image.open(thumb) as out:
        assert out.size == (300, 200)


def test_png_with_transparency_is_accepted(tmp_path: Path) -> None:
    source = tmp_path / "upload"
    Image.new("RGBA", (500, 500), (0, 0, 0, 0)).save(source, "PNG")

    assert len(process_photo(source, tmp_path, KEY)) == 2


@pytest.mark.parametrize("content", [b"not an image at all", b"\xff\xd8\xff\xe0broken"])
def test_unreadable_photo_is_invalid(tmp_path: Path, content: bytes) -> None:
    source = tmp_path / "upload"
    source.write_bytes(content)

    with pytest.raises(InvalidMediaError):
        process_photo(source, tmp_path, KEY)


def test_gif_is_not_a_photo_we_accept(tmp_path: Path) -> None:
    source = tmp_path / "upload"
    Image.new("P", (50, 50)).save(source, "GIF")

    with pytest.raises(InvalidMediaError):
        process_photo(source, tmp_path, KEY)
    assert not (tmp_path / f"{KEY}-full.webp").exists()


# --- videos ------------------------------------------------------------------------------


def test_video_becomes_720p_mp4_without_metadata(tmp_path: Path) -> None:
    source = write_video(
        tmp_path / "upload",
        seconds=3,
        tags={"title": "Luna at home", "location": "+35.5138+024.0180/"},
    )
    assert {"title", "location"} <= _tags(_ffprobe(source))  # the test video really has them

    paths, duration = process_video(source, tmp_path, KEY, max_seconds=30)

    assert [p.name for p in paths] == [f"{KEY}.mp4", f"{KEY}-poster.webp", f"{KEY}-thumb.webp"]
    assert 2.5 < duration < 3.5
    info = _ffprobe(paths[0])
    video = next(s for s in info["streams"] if s["codec_type"] == "video")
    assert video["codec_name"] == "h264"
    assert (video["width"], video["height"]) == (960, 720)
    assert any(s["codec_type"] == "audio" and s["codec_name"] == "aac" for s in info["streams"])
    assert not _tags(info) & {"title", "location", "com.apple.quicktime.location.iso6709"}
    with Image.open(paths[1]) as poster:
        assert poster.format == "WEBP"
        assert poster.size == (960, 720)
        assert len(poster.getexif()) == 0
    assert not (tmp_path / f"{KEY}-frame.png").exists()


def test_portrait_video_is_720_wide(tmp_path: Path) -> None:
    source = write_video(tmp_path / "upload", seconds=1, size="1080x1920")

    paths, _ = process_video(source, tmp_path, KEY, max_seconds=30)

    video = next(s for s in _ffprobe(paths[0])["streams"] if s["codec_type"] == "video")
    assert (video["width"], video["height"]) == (720, 1280)


def test_too_long_video_is_rejected(tmp_path: Path) -> None:
    source = write_video(tmp_path / "upload", seconds=35, size="160x120")

    with pytest.raises(InvalidMediaError, match="longer than 30 seconds"):
        process_video(source, tmp_path, KEY, max_seconds=30)
    assert not (tmp_path / f"{KEY}.mp4").exists()


def test_text_file_is_not_a_video(tmp_path: Path) -> None:
    source = tmp_path / "upload"
    source.write_text("hello")

    with pytest.raises(InvalidMediaError):
        probe_video(source)


def test_photo_is_not_a_video(tmp_path: Path) -> None:
    source = write_jpeg(tmp_path / "upload", size=(640, 480))

    with pytest.raises(InvalidMediaError):
        probe_video(source)
