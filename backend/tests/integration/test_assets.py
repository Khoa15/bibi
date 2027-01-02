import os
import subprocess
import sys
from pathlib import Path

import pytest
from PIL import Image
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from bibi.config import get_settings
from bibi.db import get_engine, session_scope
from bibi.errors import AppError
from bibi.media import ffmpeg
from bibi.models import Asset
from bibi.schemas import AssetUpdate, ProductCreate
from bibi.services import activity, assets, products

BACKEND_DIR = Path(__file__).resolve().parents[2]
MAX_IMAGE_BYTES = assets.MAX_IMAGE_BYTES


def _ffmpeg(*args: str) -> None:
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", *args],
        check=True,
        stdin=subprocess.DEVNULL,
        timeout=60,
    )


@pytest.fixture(scope="module")
def media(tmp_path_factory: pytest.TempPathFactory) -> dict[str, Path]:
    folder = tmp_path_factory.mktemp("media")
    still = ["-f", "lavfi", "-i", "testsrc=size=320x240", "-frames:v", "1"]
    clip = ["-f", "lavfi", "-i", "testsrc=size=320x240:rate=10", "-t", "1", "-pix_fmt", "yuv420p"]
    files = {name: folder / name for name in ["still.jpg", "still.png", "still.gif", "clip.mp4", "clip.mov", "rotated.mp4", "cover_only.mp4", "sound.mp3", "still.webp", "big.jpg"]}
    _ffmpeg(*still, str(files["still.jpg"]))
    _ffmpeg(*still, str(files["still.png"]))
    _ffmpeg("-f", "lavfi", "-i", "testsrc=size=320x240:rate=10", "-t", "1", str(files["still.gif"]))
    _ffmpeg(*clip, str(files["clip.mp4"]))
    _ffmpeg(*clip, str(files["clip.mov"]))
    _ffmpeg("-display_rotation", "90", "-i", str(files["clip.mp4"]), "-c", "copy", str(files["rotated.mp4"]))
    _ffmpeg(
        "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono",
        "-i", str(files["still.jpg"]),
        "-map", "0:a", "-map", "1:v", "-c:a", "aac", "-c:v", "mjpeg",
        "-disposition:v:0", "attached_pic", "-t", "1",
        str(files["cover_only.mp4"]),
    )
    _ffmpeg("-f", "lavfi", "-i", "sine=frequency=440:duration=1", str(files["sound.mp3"]))
    Image.new("RGB", (320, 240), (200, 30, 30)).save(files["still.webp"], "WEBP")
    padding = MAX_IMAGE_BYTES + 1 - files["still.jpg"].stat().st_size
    files["big.jpg"].write_bytes(files["still.jpg"].read_bytes() + b"\0" * padding)
    return files


@pytest.fixture
def bad_files(tmp_path: Path, media: dict[str, Path]) -> dict[str, Path]:
    text = tmp_path / "text.jpg"
    text.write_text("Xin chào, đây là chữ")
    empty = tmp_path / "empty.jpg"
    empty.write_bytes(b"")
    truncated = tmp_path / "truncated.jpg"
    truncated.write_bytes(media["still.jpg"].read_bytes()[200:])
    return {
        "text": text,
        "empty": empty,
        "truncated": truncated,
        "gif": media["still.gif"],
        "mp3": media["sound.mp3"],
        "cover_only": media["cover_only.mp4"],
    }


def _product(session: Session, name: str = "Nồi") -> int:
    return products.create(session, ProductCreate(name=name), "user").id


def _upload(
    session: Session, product_id: int, path: Path, name: str | None = None, actor: str = "user"
):
    with path.open("rb") as stream:
        return assets.create(session, product_id, name or path.name, stream, actor)


def _stored_files() -> set[Path]:
    root = get_settings().storage_dir
    return {path for path in root.rglob("*") if path.is_file()}


def _asset_count(session: Session) -> int:
    return session.scalar(select(func.count(Asset.id))) or 0


def _file_path(session: Session, id: int) -> str:
    return session.get(Asset, id).file_path


def test_reads_size_and_duration_of_each_accepted_format(
    session: Session, media: dict[str, Path]
) -> None:
    product_id = _product(session)
    still = _upload(session, product_id, media["still.jpg"])
    assert (still.type, still.mime, still.width, still.height) == ("image", "image/jpeg", 320, 240)
    assert still.duration_ms is None
    assert _file_path(session, still.id).startswith("images/")
    assert _file_path(session, still.id).endswith(".jpg")

    png = _upload(session, product_id, media["still.png"])
    assert (png.type, png.mime) == ("image", "image/png")

    webp = _upload(session, product_id, media["still.webp"])
    assert (webp.type, webp.mime, webp.width, webp.height) == ("image", "image/webp", 320, 240)

    mp4 = _upload(session, product_id, media["clip.mp4"])
    assert (mp4.type, mp4.mime, mp4.width, mp4.height) == ("video", "video/mp4", 320, 240)
    assert mp4.duration_ms == pytest.approx(1000, abs=100)
    assert _file_path(session, mp4.id).startswith("videos/")
    assert _file_path(session, mp4.id).endswith(".mp4")

    mov = _upload(session, product_id, media["clip.mov"])
    assert (mov.type, mov.mime) == ("video", "video/quicktime")
    assert _file_path(session, mov.id).endswith(".mov")


def test_stored_name_is_random_hex_and_file_is_on_disk(
    session: Session, media: dict[str, Path]
) -> None:
    product_id = _product(session)
    created = _upload(session, product_id, media["still.jpg"])
    relative = _file_path(session, created.id)
    stem = Path(relative).stem
    assert len(stem) == 32 and set(stem) <= set("0123456789abcdef")
    assert (get_settings().storage_dir / relative).is_file()


def test_rotated_video_swaps_width_and_height(session: Session, media: dict[str, Path]) -> None:
    product_id = _product(session)
    rotated = _upload(session, product_id, media["rotated.mp4"])
    assert (rotated.width, rotated.height) == (240, 320)


def test_content_decides_not_the_file_name(
    session: Session, media: dict[str, Path], tmp_path: Path
) -> None:
    product_id = _product(session)
    disguised = tmp_path / "disguised.mp4"
    disguised.write_bytes(media["still.jpg"].read_bytes())
    created = _upload(session, product_id, disguised)
    assert (created.type, created.mime) == ("image", "image/jpeg")
    assert _file_path(session, created.id).endswith(".jpg")


def test_original_name_keeps_only_the_last_segment(
    session: Session, media: dict[str, Path]
) -> None:
    product_id = _product(session)
    cases = {
        "../../Ảnh Tết 🎉.jpg": "Ảnh Tết 🎉.jpg",
        "C:\\Users\\mac\\bìa.png": "bìa.png",
        "   ": "Không tên",
    }
    for raw, expected in cases.items():
        created = _upload(session, product_id, media["still.jpg"], name=raw)
        assert created.original_name == expected
    first = session.scalars(select(Asset).order_by(Asset.id)).first()
    path, _ = assets.file_of(session, first.id)
    assert path.is_relative_to(get_settings().storage_dir.resolve())


@pytest.mark.parametrize("case", ["text", "empty", "truncated", "gif", "mp3", "cover_only"])
def test_unsupported_content_is_refused_and_leaves_no_file(
    session: Session, bad_files: dict[str, Path], case: str
) -> None:
    product_id = _product(session)
    before_files = _stored_files()
    before_rows = _asset_count(session)
    with pytest.raises(AppError) as info:
        _upload(session, product_id, bad_files[case], name="bài.jpg")
    assert info.value.code == "unsupported_media"
    assert info.value.status == 422
    assert all(name in info.value.message for name in ["JPG", "PNG", "WebP", "MP4", "MOV"])
    assert _stored_files() == before_files
    assert _asset_count(session) == before_rows


def test_image_over_30_mb_is_refused_with_limit(session: Session, media: dict[str, Path]) -> None:
    product_id = _product(session)
    before_files = _stored_files()
    with pytest.raises(AppError) as info:
        _upload(session, product_id, media["big.jpg"])
    assert info.value.code == "file_too_large"
    assert info.value.details == {"max_mb": 30}
    assert _stored_files() == before_files
    assert _asset_count(session) == 0


def test_archived_product_refuses_upload_before_copying(
    session: Session, media: dict[str, Path]
) -> None:
    product_id = _product(session)
    products.archive(session, product_id, "user")
    before_files = _stored_files()
    with pytest.raises(AppError) as info:
        _upload(session, product_id, media["still.jpg"])
    assert info.value.code == "product_archived"
    assert _stored_files() == before_files


def test_missing_ffprobe_is_503(media: dict[str, Path]) -> None:
    script = (
        "import sys\n"
        "from pathlib import Path\n"
        "from bibi.errors import AppError\n"
        "from bibi.media.ffmpeg import probe\n"
        "try:\n"
        "    probe(Path(sys.argv[1]))\n"
        "except AppError as error:\n"
        "    print(error.code, error.status)\n"
    )
    result = subprocess.run(
        [sys.executable, "-c", script, str(media["still.jpg"])],
        cwd=BACKEND_DIR,
        env={"PATH": ""},
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert result.stdout.strip() == "ffprobe_missing 503", result.stderr


def test_probe_gives_up_after_twenty_seconds(tmp_path: Path) -> None:
    pipe = tmp_path / "pipe.jpg"
    os.mkfifo(pipe)
    with pytest.raises(AppError) as info:
        ffmpeg.probe(pipe)
    assert info.value.code == "unsupported_media"


def test_tags_filter_list_and_update(session: Session, media: dict[str, Path]) -> None:
    product_id = _product(session)
    still = _upload(session, product_id, media["still.jpg"])
    clip = _upload(session, product_id, media["clip.mp4"])
    assets.update(session, still.id, AssetUpdate.model_validate({"tags": ["Tết", "bìa"]}), "user")

    assert [item.id for item in assets.list_all(session, product_id, tag="Tết")] == [still.id]
    assert [item.id for item in assets.list_all(session, product_id, tag="Tế")] == []
    assert [item.id for item in assets.list_all(session, product_id, type="video")] == [clip.id]
    listed = assets.list_all(session, product_id)
    assert [item.id for item in listed] == [clip.id, still.id]
    assert listed[1].tags == ["Tết", "bìa"]


def test_archived_asset_is_hidden_refuses_update_and_stays_readable(
    session: Session, media: dict[str, Path]
) -> None:
    product_id = _product(session)
    still = _upload(session, product_id, media["still.jpg"], name="bìa.jpg")
    assets.archive(session, still.id, "user")
    assets.archive(session, still.id, "user")

    assert assets.list_all(session, product_id) == []
    assert [item.id for item in assets.list_all(session, product_id, archived=True)] == [still.id]

    with pytest.raises(AppError) as info:
        assets.update(session, still.id, AssetUpdate.model_validate({"tags": ["x"]}), "user")
    assert info.value.code == "asset_archived"
    assert info.value.status == 409

    path, mime = assets.file_of(session, still.id)
    assert path.is_file() and mime == "image/jpeg"

    assets.restore(session, still.id, "user")
    restored = assets.update(session, still.id, AssetUpdate.model_validate({"tags": ["x"]}), "user")
    assert restored.tags == ["x"]

    actions = [row.action for row in reversed(activity.list_page(session).items)]
    assert actions == [
        "product.create",
        "asset.create",
        "asset.archive",
        "asset.restore",
        "asset.update",
    ]
    created = activity.list_page(session).items[-2]
    assert created.details == {"name": "bìa.jpg", "product_id": product_id}


def test_file_missing_from_disk_is_not_found(session: Session, media: dict[str, Path]) -> None:
    product_id = _product(session)
    still = _upload(session, product_id, media["still.jpg"])
    (get_settings().storage_dir / _file_path(session, still.id)).unlink()
    with pytest.raises(AppError) as info:
        assets.file_of(session, still.id)
    assert info.value.code == "not_found"
    assert info.value.status == 404
    assert info.value.details == {"entity": "asset", "id": still.id}


class _ArchivingStream:
    """Reads a real file; its last read archives the product from another session."""

    def __init__(self, path: Path, product_id: int) -> None:
        self._file = path.open("rb")
        self._product_id = product_id

    def read(self, size: int = -1) -> bytes:
        chunk = self._file.read(size)
        if not chunk:
            with session_scope() as other:
                products.archive(other, self._product_id, "user")
        return chunk

    def close(self) -> None:
        self._file.close()


def test_product_archived_during_upload_leaves_no_file(
    session: Session, media: dict[str, Path]
) -> None:
    with session_scope() as setup:
        product_id = products.create(setup, ProductCreate(name="Nồi chiên"), "user").id
    before_files = _stored_files()
    stream = _ArchivingStream(media["still.jpg"], product_id)
    try:
        with pytest.raises(AppError) as info:
            assets.create(session, product_id, "bìa.jpg", stream, "user")
    finally:
        stream.close()
    assert info.value.code == "product_archived"
    assert _stored_files() == before_files
    with Session(get_engine()) as check:
        assert _asset_count(check) == 0
