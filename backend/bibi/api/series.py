from fastapi import APIRouter, Response

from bibi.db import session_scope
from bibi.schemas import OrderInput, SeriesCreate, SeriesOut, SeriesUpdate
from bibi.services import series

router = APIRouter(tags=["series"])


@router.get(
    "/api/products/{product_id}/series",
    response_model=list[SeriesOut],
    operation_id="listSeries",
    summary="Liệt kê chuỗi bài của sản phẩm",
)
def list_series(product_id: int, archived: bool = False) -> list[SeriesOut]:
    with session_scope() as session:
        return series.list_all(session, product_id, archived=archived)


@router.post(
    "/api/products/{product_id}/series",
    response_model=SeriesOut,
    status_code=201,
    operation_id="createSeries",
    summary="Tạo chuỗi bài",
)
def create_series(product_id: int, data: SeriesCreate) -> SeriesOut:
    with session_scope() as session:
        return series.create(session, product_id, data, "user")


@router.patch(
    "/api/series/{series_id}",
    response_model=SeriesOut,
    operation_id="updateSeries",
    summary="Sửa chuỗi bài",
)
def update_series(series_id: int, data: SeriesUpdate) -> SeriesOut:
    with session_scope() as session:
        return series.update(session, series_id, data, "user")


@router.post(
    "/api/series/{series_id}/archive",
    response_model=SeriesOut,
    operation_id="archiveSeries",
    summary="Lưu trữ chuỗi bài",
)
def archive_series(series_id: int) -> SeriesOut:
    with session_scope() as session:
        return series.archive(session, series_id, "user")


@router.post(
    "/api/series/{series_id}/restore",
    response_model=SeriesOut,
    operation_id="restoreSeries",
    summary="Khôi phục chuỗi bài đã lưu trữ",
)
def restore_series(series_id: int) -> SeriesOut:
    with session_scope() as session:
        return series.restore(session, series_id, "user")


@router.put(
    "/api/series/{series_id}/order",
    status_code=204,
    operation_id="reorderSeries",
    summary="Sắp xếp lại thứ tự bài trong chuỗi",
)
def reorder_series(series_id: int, data: OrderInput) -> Response:
    with session_scope() as session:
        series.reorder(session, series_id, data.post_ids, "user")
    return Response(status_code=204)
