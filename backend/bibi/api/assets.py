from typing import Annotated, Literal

from fastapi import APIRouter, Query, UploadFile
from fastapi.responses import FileResponse

from bibi.db import session_scope
from bibi.models import AssetType
from bibi.schemas import AssetOut, AssetUpdate
from bibi.services import assets

router = APIRouter(tags=["assets"])

AssetKind = Annotated[Literal["image", "video"] | None, Query(alias="type")]
FILE_RESPONSE = {
    200: {
        "description": "File gốc, trả về đúng mime đã lưu và hiển thị ngay trong trình duyệt",
        "content": {"application/octet-stream": {"schema": {"type": "string", "format": "binary"}}},
    }
}


@router.get(
    "/api/products/{product_id}/assets",
    response_model=list[AssetOut],
    operation_id="listAssets",
    summary="Liệt kê ảnh và video của sản phẩm",
)
def list_assets(
    product_id: int,
    archived: bool = False,
    asset_type: AssetKind = None,
    tag: str | None = None,
) -> list[AssetOut]:
    with session_scope() as session:
        return assets.list_all(
            session,
            product_id,
            archived=archived,
            type=AssetType(asset_type) if asset_type is not None else None,
            tag=tag,
        )


@router.post(
    "/api/products/{product_id}/assets",
    response_model=AssetOut,
    status_code=201,
    operation_id="uploadAsset",
    summary="Tải ảnh hoặc video lên",
)
def upload_asset(product_id: int, file: UploadFile) -> AssetOut:
    with session_scope() as session:
        return assets.create(session, product_id, file.filename or "", file.file, "user")


@router.patch(
    "/api/assets/{asset_id}",
    response_model=AssetOut,
    operation_id="updateAsset",
    summary="Sửa thẻ của tài nguyên",
)
def update_asset(asset_id: int, data: AssetUpdate) -> AssetOut:
    with session_scope() as session:
        return assets.update(session, asset_id, data, "user")


@router.post(
    "/api/assets/{asset_id}/archive",
    response_model=AssetOut,
    operation_id="archiveAsset",
    summary="Lưu trữ tài nguyên",
)
def archive_asset(asset_id: int) -> AssetOut:
    with session_scope() as session:
        return assets.archive(session, asset_id, "user")


@router.post(
    "/api/assets/{asset_id}/restore",
    response_model=AssetOut,
    operation_id="restoreAsset",
    summary="Khôi phục tài nguyên đã lưu trữ",
)
def restore_asset(asset_id: int) -> AssetOut:
    with session_scope() as session:
        return assets.restore(session, asset_id, "user")


@router.get(
    "/api/assets/{asset_id}/file",
    response_class=FileResponse,
    responses=FILE_RESPONSE,
    operation_id="downloadAssetFile",
    summary="Tải file gốc của tài nguyên",
)
def download_asset_file(asset_id: int) -> FileResponse:
    with session_scope() as session:
        path, mime = assets.file_of(session, asset_id)
    return FileResponse(path, media_type=mime, headers={"X-Content-Type-Options": "nosniff"})
