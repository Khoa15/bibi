import json
import logging
from collections.abc import Iterator
from contextlib import contextmanager

from mcp.server import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from pydantic import BaseModel, ValidationError
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from bibi.db import session_scope
from bibi.errors import AppError, from_db_error, not_found, validation_error
from bibi.schemas import (
    FanpageCreate,
    FanpageOut,
    LinkInput,
    LinkOut,
    ProductCreate,
    ProductOut,
    ProfileContent,
    ProfileOut,
)
from bibi.services import fanpages, products, profiles

logger = logging.getLogger(__name__)

INTERNAL_MESSAGE = "Có lỗi trong server Bibi"

INSTRUCTIONS = (
    "Bibi quản lý sản phẩm, hồ sơ sản phẩm và fanpage cho marketing Facebook. "
    "Claude chỉ đọc dữ liệu và đề xuất hồ sơ nháp; chỉ người dùng mới áp dụng "
    "nháp trên website. Sản phẩm và fanpage đã lưu trữ không hiển thị ở đây."
)

PROPOSE_DESCRIPTION = (
    "Lưu một bản nháp hồ sơ cho sản phẩm. "
    "(1) Gọi get_product trước để đọc draft_revision hiện tại. "
    "(2) Gửi lại đúng số đó vào revision; nếu báo draft_conflict thì đọc lại và làm lại. "
    "(3) Ghi vào needs_confirmation những điều chưa chắc chắn, để người dùng kiểm tra. "
    "(4) Chỉ người dùng mới áp dụng được bản nháp này trên website; Claude không áp dụng được."
)

server = MCPServer(name="bibi", instructions=INSTRUCTIONS)


class ProductDetail(BaseModel):
    product: ProductOut
    active: ProfileOut | None
    draft: ProfileOut | None
    draft_revision: int
    fanpages: list[LinkOut]


def _format(error: AppError) -> str:
    text = f"{error.code}: {error.message}"
    if error.details is not None:
        text += " " + json.dumps(error.details, ensure_ascii=False)
    return text


@contextmanager
def _reporting_errors() -> Iterator[None]:
    """Turn every failure into a ToolError whose text names the code and the reason."""
    try:
        yield
    except AppError as exc:
        raise _tool_error(exc) from exc
    except DBAPIError as exc:
        app_error = from_db_error(exc)
        if app_error.status == 500:
            logger.error("Lỗi database không xử lý được", exc_info=exc)
        raise _tool_error(app_error) from exc
    except ValidationError as exc:
        raise _tool_error(validation_error(exc.errors(), drop_location=False)) from exc
    except Exception as exc:
        logger.error("Lỗi không xử lý được", exc_info=exc)
        raise _tool_error(AppError("internal_error", INTERNAL_MESSAGE, 500)) from exc


def _tool_error(error: AppError) -> ToolError:
    return ToolError(_format(error))


def _visible_product(session: Session, product_id: int) -> ProductOut:
    product = products.get(session, product_id)
    if product.archived_at is not None:
        raise not_found("product", product_id)
    return product


def _visible_fanpage(session: Session, fanpage_id: int) -> FanpageOut:
    fanpage = fanpages.get(session, fanpage_id)
    if fanpage.archived_at is not None:
        raise not_found("fanpage", fanpage_id)
    return fanpage


@server.tool(description="Liệt kê sản phẩm đang dùng, không gồm sản phẩm đã lưu trữ.")
def list_products() -> list[ProductOut]:
    with _reporting_errors(), session_scope() as session:
        return products.list_all(session)


@server.tool(
    description=(
        "Xem một sản phẩm: hồ sơ đang dùng (active), nháp (draft), draft_revision "
        "(0 khi không có nháp), và các fanpage đã liên kết kèm mục tiêu."
    )
)
def get_product(product_id: int) -> ProductDetail:
    with _reporting_errors(), session_scope() as session:
        product = _visible_product(session, product_id)
        state = profiles.state(session, product_id)
        links = [
            link
            for link in fanpages.list_links(session, product_id)
            if link.fanpage.archived_at is None
        ]
        return ProductDetail(
            product=product,
            active=state.active,
            draft=state.draft,
            draft_revision=state.draft.revision if state.draft is not None else 0,
            fanpages=links,
        )


@server.tool(description="Liệt kê fanpage đang dùng, không gồm fanpage đã lưu trữ.")
def list_fanpages() -> list[FanpageOut]:
    with _reporting_errors(), session_scope() as session:
        return fanpages.list_all(session)


@server.tool(description="Tạo sản phẩm mới. name là bắt buộc; description và url không bắt buộc.")
def create_product(name: str, description: str | None = None, url: str | None = None) -> ProductOut:
    with _reporting_errors(), session_scope() as session:
        data = ProductCreate(name=name, description=description, url=url)
        return products.create(session, data, "mcp")


@server.tool(description="Tạo fanpage mới. name và url là bắt buộc; notes không bắt buộc.")
def create_fanpage(name: str, url: str, notes: str | None = None) -> FanpageOut:
    with _reporting_errors(), session_scope() as session:
        data = FanpageCreate(name=name, url=url, notes=notes)
        return fanpages.create(session, data, "mcp")


@server.tool(
    description=(
        "Gắn một fanpage vào sản phẩm với mục tiêu (goal) và đối tượng (audience, "
        "không bắt buộc). Mỗi cặp sản phẩm và fanpage chỉ có một liên kết; nếu đã có "
        "thì người dùng cần sửa trên website."
    )
)
def link_product_fanpage(
    product_id: int, fanpage_id: int, goal: str, audience: str | None = None
) -> LinkOut:
    with _reporting_errors(), session_scope() as session:
        _visible_product(session, product_id)
        _visible_fanpage(session, fanpage_id)
        data = LinkInput(goal=goal, audience=audience)
        return fanpages.save_link(session, product_id, fanpage_id, data, "mcp", allow_update=False)


@server.tool(description=PROPOSE_DESCRIPTION)
def propose_product_profile(product_id: int, content: ProfileContent, revision: int) -> ProfileOut:
    with _reporting_errors(), session_scope() as session:
        _visible_product(session, product_id)
        return profiles.save_draft(session, product_id, content, revision, "mcp")


if __name__ == "__main__":
    server.run()
