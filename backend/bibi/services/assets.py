import os
import re
from pathlib import Path
from typing import BinaryIO
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from bibi.config import get_settings
from bibi.errors import conflict, invalid, not_found
from bibi.media import ffmpeg
from bibi.models import Asset, AssetType, utcnow
from bibi.schemas import AssetOut, AssetUpdate
from bibi.services import apply_changes, products
from bibi.services.activity import Actor, record

MAX_IMAGE_BYTES = 30 * 1024**2
MAX_VIDEO_BYTES = 2 * 1024**3
COPY_CHUNK_BYTES = 1024**2
NAME_LIMIT = 255
UNNAMED = "Không tên"
ASSET_ARCHIVED = "Tài nguyên đã lưu trữ, hãy khôi phục trước khi thay đổi"
FOLDERS = {AssetType.IMAGE: "images", AssetType.VIDEO: "videos"}


def _asset(session: Session, id: int, lock: bool = False) -> Asset:
    statement = select(Asset).where(Asset.id == id).execution_options(populate_existing=True)
    if lock:
        statement = statement.with_for_update()
    asset = session.scalar(statement)
    if asset is None:
        raise not_found("asset", id)
    return asset


def _locked(session: Session, id: int) -> Asset:
    # Learn the product first, lock it, then read the asset again under the lock.
    products.require_active(session, _asset(session, id).product_id, lock=True)
    return _asset(session, id, lock=True)


def _details(asset: Asset) -> dict[str, object]:
    return {"name": asset.original_name, "product_id": asset.product_id}


def _clean_name(original_name: str) -> str:
    name = re.split(r"[/\\]", original_name)[-1].strip()[:NAME_LIMIT]
    return name or UNNAMED


def _copy_in(stream: BinaryIO, target: Path) -> None:
    written = 0
    with target.open("wb") as out:
        while chunk := stream.read(COPY_CHUNK_BYTES):
            written += len(chunk)
            if written > MAX_VIDEO_BYTES:
                raise invalid("file_too_large", "File vượt quá 2 GB", max_mb=2048)
            out.write(chunk)


def create(
    session: Session, product_id: int, original_name: str, stream: BinaryIO, actor: Actor
) -> AssetOut:
    products.require_active(session, product_id)
    storage = get_settings().storage_dir
    tmp = storage / "tmp" / uuid4().hex
    tmp.parent.mkdir(parents=True, exist_ok=True)
    final: Path | None = None
    try:
        _copy_in(stream, tmp)
        info = ffmpeg.probe(tmp)
        size = tmp.stat().st_size
        if info.type == "image" and size > MAX_IMAGE_BYTES:
            raise invalid("file_too_large", "Ảnh vượt quá 30 MB", max_mb=30)
        asset_type = AssetType(info.type)
        relative = f"{FOLDERS[asset_type]}/{uuid4().hex}.{info.extension}"
        final = storage / relative
        final.parent.mkdir(parents=True, exist_ok=True)
        os.replace(tmp, final)

        products.require_active(session, product_id, lock=True)
        asset = Asset(
            product_id=product_id,
            type=asset_type,
            file_path=relative,
            original_name=_clean_name(original_name),
            mime=info.mime,
            size_bytes=size,
            width=info.width,
            height=info.height,
            duration_ms=info.duration_ms,
            tags=[],
        )
        session.add(asset)
        session.flush()
        session.refresh(asset)
        record(session, actor, "asset.create", "asset", asset.id, _details(asset))
        return AssetOut.model_validate(asset)
    except BaseException:
        tmp.unlink(missing_ok=True)
        if final is not None:
            final.unlink(missing_ok=True)
        raise


def list_all(
    session: Session,
    product_id: int,
    archived: bool = False,
    type: AssetType | None = None,
    tag: str | None = None,
) -> list[AssetOut]:
    products.get(session, product_id)
    statement = select(Asset).where(Asset.product_id == product_id)
    if archived:
        statement = statement.where(Asset.archived_at.is_not(None))
    else:
        statement = statement.where(Asset.archived_at.is_(None))
    if type is not None:
        statement = statement.where(Asset.type == type)
    statement = statement.order_by(Asset.created_at.desc(), Asset.id.desc())
    rows = session.scalars(statement).all()
    if tag is not None:
        rows = [row for row in rows if tag in row.tags]
    return [AssetOut.model_validate(row) for row in rows]


def update(session: Session, id: int, data: AssetUpdate, actor: Actor) -> AssetOut:
    asset = _locked(session, id)
    if asset.archived_at is not None:
        raise conflict("asset_archived", ASSET_ARCHIVED)
    changed = apply_changes(asset, data.model_dump(exclude_unset=True))
    if changed:
        session.flush()
        session.refresh(asset)
        record(
            session,
            actor,
            "asset.update",
            "asset",
            asset.id,
            {**_details(asset), "fields": changed},
        )
    return AssetOut.model_validate(asset)


def archive(session: Session, id: int, actor: Actor) -> AssetOut:
    asset = _locked(session, id)
    if asset.archived_at is None:
        asset.archived_at = utcnow()
        session.flush()
        session.refresh(asset)
        record(session, actor, "asset.archive", "asset", asset.id, _details(asset))
    return AssetOut.model_validate(asset)


def restore(session: Session, id: int, actor: Actor) -> AssetOut:
    asset = _locked(session, id)
    if asset.archived_at is not None:
        asset.archived_at = None
        session.flush()
        session.refresh(asset)
        record(session, actor, "asset.restore", "asset", asset.id, _details(asset))
    return AssetOut.model_validate(asset)


def file_of(session: Session, id: int) -> tuple[Path, str]:
    # Archived assets stay readable: old posts still show them.
    asset = _asset(session, id)
    storage = get_settings().storage_dir.resolve()
    path = (storage / asset.file_path).resolve()
    if not path.is_relative_to(storage) or not path.is_file():
        raise not_found("asset", id)
    return path, asset.mime
