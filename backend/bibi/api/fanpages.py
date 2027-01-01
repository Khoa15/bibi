from fastapi import APIRouter, Response

from bibi.db import session_scope
from bibi.schemas import FanpageCreate, FanpageOut, FanpageUpdate, LinkInput, LinkOut
from bibi.services import fanpages

router = APIRouter(tags=["fanpages"])


@router.get(
    "/api/fanpages",
    response_model=list[FanpageOut],
    operation_id="listFanpages",
    summary="Liệt kê fanpage",
)
def list_fanpages(archived: bool = False) -> list[FanpageOut]:
    with session_scope() as session:
        return fanpages.list_all(session, archived=archived)


@router.post(
    "/api/fanpages",
    response_model=FanpageOut,
    status_code=201,
    operation_id="createFanpage",
    summary="Tạo fanpage",
)
def create_fanpage(data: FanpageCreate) -> FanpageOut:
    with session_scope() as session:
        return fanpages.create(session, data, "user")


@router.get(
    "/api/fanpages/{fanpage_id}",
    response_model=FanpageOut,
    operation_id="getFanpage",
    summary="Xem fanpage",
)
def get_fanpage(fanpage_id: int) -> FanpageOut:
    with session_scope() as session:
        return fanpages.get(session, fanpage_id)


@router.patch(
    "/api/fanpages/{fanpage_id}",
    response_model=FanpageOut,
    operation_id="updateFanpage",
    summary="Sửa fanpage",
)
def update_fanpage(fanpage_id: int, data: FanpageUpdate) -> FanpageOut:
    with session_scope() as session:
        return fanpages.update(session, fanpage_id, data, "user")


@router.post(
    "/api/fanpages/{fanpage_id}/archive",
    response_model=FanpageOut,
    operation_id="archiveFanpage",
    summary="Lưu trữ fanpage",
)
def archive_fanpage(fanpage_id: int) -> FanpageOut:
    with session_scope() as session:
        return fanpages.archive(session, fanpage_id, "user")


@router.post(
    "/api/fanpages/{fanpage_id}/restore",
    response_model=FanpageOut,
    operation_id="restoreFanpage",
    summary="Khôi phục fanpage đã lưu trữ",
)
def restore_fanpage(fanpage_id: int) -> FanpageOut:
    with session_scope() as session:
        return fanpages.restore(session, fanpage_id, "user")


@router.get(
    "/api/products/{product_id}/fanpages",
    response_model=list[LinkOut],
    operation_id="listProductFanpages",
    summary="Liệt kê fanpage và mục tiêu của sản phẩm",
)
def list_product_fanpages(product_id: int) -> list[LinkOut]:
    with session_scope() as session:
        return fanpages.list_links(session, product_id)


@router.put(
    "/api/products/{product_id}/fanpages/{fanpage_id}",
    response_model=LinkOut,
    operation_id="saveProductFanpage",
    summary="Gắn hoặc sửa mục tiêu của fanpage cho sản phẩm",
)
def save_product_fanpage(product_id: int, fanpage_id: int, data: LinkInput) -> LinkOut:
    with session_scope() as session:
        return fanpages.save_link(session, product_id, fanpage_id, data, "user")


@router.delete(
    "/api/products/{product_id}/fanpages/{fanpage_id}",
    status_code=204,
    operation_id="removeProductFanpage",
    summary="Bỏ fanpage khỏi sản phẩm",
)
def remove_product_fanpage(product_id: int, fanpage_id: int) -> Response:
    with session_scope() as session:
        fanpages.remove_link(session, product_id, fanpage_id, "user")
    return Response(status_code=204)
