import json
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

from bibi.errors import AppError, invalid

PROBE_TIMEOUT_SECONDS = 20
FFPROBE_MISSING = "Chưa có ffprobe, hãy cài bằng: brew install ffmpeg"
UNSUPPORTED = "Chỉ nhận ảnh JPG, PNG, WebP hoặc video MP4, MOV"

# codec_name -> (mime, extension). ffprobe names the image container by content, so the
# file's own name (or none, as in the temp file) does not change the result.
STILL_CODECS = {
    "mjpeg": ("image/jpeg", "jpg"),
    "png": ("image/png", "png"),
    "webp": ("image/webp", "webp"),
}
STILL_FORMATS = {"image2", "image2pipe", "jpeg_pipe", "png_pipe", "webp_pipe"}
VIDEO_FORMATS = {"mov", "mp4"}


@dataclass(frozen=True)
class MediaInfo:
    type: Literal["image", "video"]
    mime: str
    extension: str
    width: int
    height: int
    duration_ms: int | None


def _unsupported() -> AppError:
    return invalid("unsupported_media", UNSUPPORTED)


def _ffprobe(path: Path) -> dict[str, Any]:
    binary = shutil.which("ffprobe")
    if binary is None:
        raise AppError("ffprobe_missing", FFPROBE_MISSING, 503)
    command = [
        str(Path(binary).resolve()),
        "-v", "error",
        "-protocol_whitelist", "file",
        "-show_format", "-show_streams",
        "-of", "json",
        str(path.resolve()),
    ]
    try:
        result = subprocess.run(
            command,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            timeout=PROBE_TIMEOUT_SECONDS,
            check=False,
        )
    except subprocess.TimeoutExpired:
        raise _unsupported() from None
    if result.returncode != 0:
        raise _unsupported()
    try:
        return json.loads(result.stdout)
    except json.JSONDecodeError:
        raise _unsupported() from None


def _rotation(stream: dict[str, Any]) -> int:
    for side_data in stream.get("side_data_list") or []:
        if "rotation" in side_data:
            return int(side_data["rotation"])
    return int((stream.get("tags") or {}).get("rotate") or 0)


def probe(path: Path) -> MediaInfo:
    data = _ffprobe(path)
    container = data.get("format") or {}
    streams = data.get("streams") or []
    real = [
        s
        for s in streams
        if s.get("codec_type") == "video" and not (s.get("disposition") or {}).get("attached_pic")
    ]
    if not real:
        raise _unsupported()
    stream = real[0]
    width, height = int(stream.get("width") or 0), int(stream.get("height") or 0)
    if width <= 0 or height <= 0:
        raise _unsupported()

    names = set((container.get("format_name") or "").split(","))
    still = STILL_CODECS.get(stream.get("codec_name") or "")
    if still is not None and names & STILL_FORMATS:
        mime, extension = still
        return MediaInfo("image", mime, extension, width, height, None)

    if not names & VIDEO_FORMATS:
        raise _unsupported()
    duration = container.get("duration") or stream.get("duration")
    if duration is None or float(duration) <= 0:
        raise _unsupported()
    if _rotation(stream) % 180 == 90:
        width, height = height, width
    brand = (container.get("tags") or {}).get("major_brand", "")
    if brand.strip() == "qt":
        mime, extension = "video/quicktime", "mov"
    else:
        mime, extension = "video/mp4", "mp4"
    return MediaInfo("video", mime, extension, width, height, round(float(duration) * 1000))
