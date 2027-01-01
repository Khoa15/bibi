import json
import logging
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

from mcp.server import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from pydantic import BaseModel, ValidationError
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from bibi.db import session_scope
from bibi.errors import AppError, from_db_error, not_found, validation_error
from bibi.schemas import (
    AssetOut,
    FanpageCreate,
    FanpageOut,
    IdeaCreate,
    IdeaOut,
    LinkInput,
    LinkOut,
    PostCreate,
    PostDetail,
    PostKind,
    PostSummary,
    ProductCreate,
    ProductOut,
    ProfileContent,
    ProfileOut,
    SeriesCreate,
    SeriesOut,
    SimilarOut,
    VariantOut,
    VariantUpdate,
    VoiceExample,
)
from bibi.services import assets, fanpages, ideas, post_insights, posts, products, profiles, series

logger = logging.getLogger(__name__)

INTERNAL_MESSAGE = "Có lỗi trong server Bibi"

INSTRUCTIONS = (
    "Bibi quản lý sản phẩm, hồ sơ sản phẩm, fanpage, ý tưởng, chuỗi bài, bài viết "
    "và kho ảnh, video cho marketing Facebook. Claude đề xuất hồ sơ nháp và viết "
    "bài nháp; chỉ người dùng mới áp dụng hồ sơ, duyệt hay bỏ duyệt bài trên website. "
    "Trước khi viết, đọc hồ sơ (get_product) và mẫu giọng văn (get_voice_examples). "
    "Mỗi fanpage một bản trong bài; đưa vài câu mở đầu (hooks) để người dùng chọn. "
    "Sản phẩm, fanpage, ý tưởng, chuỗi, bài và tài nguyên đã lưu trữ không hiển thị ở đây."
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


class PostCreated(BaseModel):
    post: PostDetail
    similar: list[SimilarOut]


class DraftSaved(BaseModel):
    variant: VariantOut
    similar: list[SimilarOut]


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


def _visible_series(session: Session, product_id: int, series_id: int) -> SeriesOut:
    found = series.get(session, series_id)
    if found.product_id != product_id or found.archived_at is not None:
        raise not_found("series", series_id)
    return found


def _visible_idea(session: Session, product_id: int, idea_id: int) -> IdeaOut:
    found = ideas.get(session, idea_id)
    if found.product_id != product_id or found.archived_at is not None:
        raise not_found("idea", idea_id)
    return found


def _visible_post(session: Session, post_id: int) -> PostDetail:
    post = posts.get(session, post_id)
    if post.archived_at is not None:
        raise not_found("post", post_id)
    _visible_product(session, post.product_id)
    return post


def _visible_variant(session: Session, variant_id: int) -> tuple[VariantOut, PostDetail]:
    variant = posts.get_variant(session, variant_id)
    return variant, _visible_post(session, variant.post_id)


def _visible_assets(session: Session, product_id: int, asset_ids: list[int]) -> None:
    active = {asset.id for asset in assets.list_all(session, product_id)}
    for asset_id in asset_ids:
        if asset_id not in active:
            raise not_found("asset", asset_id)


def _similar_for(session: Session, variant_ids: list[int]) -> list[SimilarOut]:
    found: list[SimilarOut] = []
    for variant_id in variant_ids:
        found.extend(post_insights.similar(session, variant_id))
    return found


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


@server.tool(description="Liệt kê ý tưởng của sản phẩm, không gồm ý tưởng đã lưu trữ.")
def list_ideas(product_id: int) -> list[IdeaOut]:
    with _reporting_errors(), session_scope() as session:
        _visible_product(session, product_id)
        return ideas.list_all(session, product_id)


@server.tool(description="Thêm một ý tưởng vào sản phẩm. content là bắt buộc; url không bắt buộc.")
def create_idea(product_id: int, content: str, url: str | None = None) -> IdeaOut:
    with _reporting_errors(), session_scope() as session:
        _visible_product(session, product_id)
        data = IdeaCreate(content=content, url=url)
        return ideas.create(session, product_id, data, "mcp")


@server.tool(
    description=(
        "Liệt kê chuỗi bài của sản phẩm, không gồm chuỗi đã lưu trữ. "
        "Dùng để tìm series_id trước khi tạo bài."
    )
)
def list_series(product_id: int) -> list[SeriesOut]:
    with _reporting_errors(), session_scope() as session:
        _visible_product(session, product_id)
        return series.list_all(session, product_id)


@server.tool(
    description=(
        "Tạo chuỗi bài cho sản phẩm. title là bắt buộc; event, audience, storyline "
        "không bắt buộc."
    )
)
def create_series(
    product_id: int,
    title: str,
    event: str | None = None,
    audience: str | None = None,
    storyline: str | None = None,
) -> SeriesOut:
    with _reporting_errors(), session_scope() as session:
        _visible_product(session, product_id)
        data = SeriesCreate(title=title, event=event, audience=audience, storyline=storyline)
        return series.create(session, product_id, data, "mcp")


@server.tool(
    description=(
        "Tạo bài viết nháp với mỗi fanpage một bản. Mỗi phần tử của variants có: "
        "fanpage_id (bắt buộc), type (text, photo, video hoặc reel), body, hooks (danh "
        "sách câu mở đầu để người dùng chọn), asset_ids. Fanpage phải đã gắn vào sản phẩm "
        "(xem get_product). asset_ids lấy từ list_assets. series_id và idea_id không bắt "
        "buộc; bài trong chuỗi được xếp vào cuối. Kết quả có similar: các bài có chữ giống, "
        "để kiểm tra trùng lặp. Chỉ người dùng mới duyệt được bài."
    )
)
def create_post(
    product_id: int,
    title: str,
    variants: list[dict[str, Any]],
    series_id: int | None = None,
    idea_id: int | None = None,
) -> PostCreated:
    # variants is read as plain dicts so that PostCreate reports a bad field as validation_error.
    with _reporting_errors(), session_scope() as session:
        data = PostCreate(title=title, series_id=series_id, idea_id=idea_id, variants=variants)
        _visible_product(session, product_id)
        if series_id is not None:
            _visible_series(session, product_id, series_id)
        if idea_id is not None:
            _visible_idea(session, product_id, idea_id)
        for variant in data.variants:
            _visible_fanpage(session, variant.fanpage_id)
            _visible_assets(session, product_id, variant.asset_ids)
        post = posts.create(session, product_id, data, "mcp")
        similar = _similar_for(session, [variant.id for variant in post.variants])
        return PostCreated(post=post, similar=similar)


@server.tool(
    description=(
        "Liệt kê bài viết của sản phẩm, không gồm bài đã lưu trữ. Truyền series_id để "
        "xem các bài trong chuỗi theo thứ tự."
    )
)
def list_posts(product_id: int, series_id: int | None = None) -> list[PostSummary]:
    with _reporting_errors(), session_scope() as session:
        _visible_product(session, product_id)
        if series_id is not None:
            _visible_series(session, product_id, series_id)
        return posts.list_all(session, product_id, series_id=series_id)


@server.tool(
    description=(
        "Xem một bài viết và từng bản theo fanpage. Gọi get_post trước khi sửa để lấy "
        "variant_id và revision của bản. draft_conflict nghĩa là bản đã đổi từ lúc đọc: "
        "gọi lại get_post rồi làm lại."
    )
)
def get_post(post_id: int) -> PostDetail:
    with _reporting_errors(), session_scope() as session:
        return _visible_post(session, post_id)


@server.tool(
    description=(
        "Sửa một bản nháp. Gọi get_post trước để lấy variant_id và revision; gửi đúng "
        "revision đã đọc. Trường không truyền thì giữ nguyên; truyền chuỗi rỗng hoặc "
        "danh sách rỗng để xóa. draft_conflict nghĩa là bản đã đổi: gọi get_post rồi làm "
        "lại. Bản đã duyệt không sửa được; người dùng phải bỏ duyệt trên website trước."
    )
)
def update_draft(
    variant_id: int,
    revision: int,
    body: str | None = None,
    hooks: list[str] | None = None,
    type: PostKind | None = None,
    asset_ids: list[int] | None = None,
) -> DraftSaved:
    with _reporting_errors(), session_scope() as session:
        current, post = _visible_variant(session, variant_id)
        # chosen_hook stays None: the service keeps the user's choice if it is still in hooks.
        data = VariantUpdate(
            revision=revision,
            type=current.type if type is None else type,
            body=current.body if body is None else body,
            hooks=current.hooks if hooks is None else hooks,
            chosen_hook=None,
            asset_ids=[asset.id for asset in current.assets] if asset_ids is None else asset_ids,
        )
        if asset_ids is not None:
            _visible_assets(session, post.product_id, data.asset_ids)
        saved = posts.save_variant(session, variant_id, data, "mcp")
        return DraftSaved(variant=saved, similar=post_insights.similar(session, variant_id))


@server.tool(
    description=(
        "Lấy các bản đã duyệt mới nhất của sản phẩm để bắt chước giọng văn. Đọc trước "
        "khi viết. Truyền fanpage_id để lấy đúng giọng của một fanpage."
    )
)
def get_voice_examples(product_id: int, fanpage_id: int | None = None) -> list[VoiceExample]:
    with _reporting_errors(), session_scope() as session:
        _visible_product(session, product_id)
        if fanpage_id is not None:
            _visible_fanpage(session, fanpage_id)
        return post_insights.voice_examples(session, product_id, fanpage_id)


@server.tool(
    description=(
        "Liệt kê ảnh và video của sản phẩm, không gồm tài nguyên đã lưu trữ. Dùng id "
        "trong đây làm asset_ids khi tạo hoặc sửa bản."
    )
)
def list_assets(product_id: int) -> list[AssetOut]:
    with _reporting_errors(), session_scope() as session:
        _visible_product(session, product_id)
        return assets.list_all(session, product_id)


if __name__ == "__main__":
    server.run()
