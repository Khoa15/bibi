from fastapi import APIRouter

from bibi.db import session_scope
from bibi.schemas import ProductCreate, ProductOut, ProductUpdate
from bibi.services import products

router = APIRouter(tags=["products"])


@router.get(
    "/api/products",
    response_model=list[ProductOut],
    operation_id="listProducts",
    summary="Liệt kê sản phẩm",
)
def list_products(archived: bool = False) -> list[ProductOut]:
    with session_scope() as session:
        return products.list_all(session, archived=archived)


@router.post(
    "/api/products",
    response_model=ProductOut,
    status_code=201,
    operation_id="createProduct",
    summary="Tạo sản phẩm",
)
def create_product(data: ProductCreate) -> ProductOut:
    with session_scope() as session:
        return products.create(session, data, "user")


@router.get(
    "/api/products/{product_id}",
    response_model=ProductOut,
    operation_id="getProduct",
    summary="Xem sản phẩm",
)
def get_product(product_id: int) -> ProductOut:
    with session_scope() as session:
        return products.get(session, product_id)


@router.patch(
    "/api/products/{product_id}",
    response_model=ProductOut,
    operation_id="updateProduct",
    summary="Sửa sản phẩm",
)
def update_product(product_id: int, data: ProductUpdate) -> ProductOut:
    with session_scope() as session:
        return products.update(session, product_id, data, "user")


@router.post(
    "/api/products/{product_id}/archive",
    response_model=ProductOut,
    operation_id="archiveProduct",
    summary="Lưu trữ sản phẩm",
)
def archive_product(product_id: int) -> ProductOut:
    with session_scope() as session:
        return products.archive(session, product_id, "user")


@router.post(
    "/api/products/{product_id}/restore",
    response_model=ProductOut,
    operation_id="restoreProduct",
    summary="Khôi phục sản phẩm đã lưu trữ",
)
def restore_product(product_id: int) -> ProductOut:
    with session_scope() as session:
        return products.restore(session, product_id, "user")
