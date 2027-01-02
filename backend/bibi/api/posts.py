from typing import Annotated

from fastapi import APIRouter, Query, Response

from bibi.db import session_scope
from bibi.schemas import (
    PostCreate,
    PostDetail,
    PostSummary,
    PostUpdate,
    RevisionInput,
    RevisionOut,
    SimilarOut,
    VariantAdd,
    VariantOut,
    VariantUpdate,
)
from bibi.services import post_insights, posts

router = APIRouter(tags=["posts"])

Revision = Annotated[int, Query(ge=0)]


@router.get(
    "/api/products/{product_id}/posts",
    response_model=list[PostSummary],
    operation_id="listPosts",
    summary="Liệt kê bài viết của sản phẩm",
)
def list_posts(
    product_id: int, archived: bool = False, series_id: int | None = None
) -> list[PostSummary]:
    with session_scope() as session:
        return posts.list_all(session, product_id, archived=archived, series_id=series_id)


@router.post(
    "/api/products/{product_id}/posts",
    response_model=PostDetail,
    status_code=201,
    operation_id="createPost",
    summary="Tạo bài viết",
)
def create_post(product_id: int, data: PostCreate) -> PostDetail:
    with session_scope() as session:
        return posts.create(session, product_id, data, "user")


@router.get(
    "/api/posts/{post_id}",
    response_model=PostDetail,
    operation_id="getPost",
    summary="Xem bài viết và các bản theo fanpage",
)
def get_post(post_id: int) -> PostDetail:
    with session_scope() as session:
        return posts.get(session, post_id)


@router.patch(
    "/api/posts/{post_id}",
    response_model=PostDetail,
    operation_id="updatePost",
    summary="Sửa tiêu đề hoặc chuỗi của bài",
)
def update_post(post_id: int, data: PostUpdate) -> PostDetail:
    with session_scope() as session:
        return posts.update(session, post_id, data, "user")


@router.post(
    "/api/posts/{post_id}/archive",
    response_model=PostDetail,
    operation_id="archivePost",
    summary="Lưu trữ bài viết",
)
def archive_post(post_id: int) -> PostDetail:
    with session_scope() as session:
        return posts.archive(session, post_id, "user")


@router.post(
    "/api/posts/{post_id}/restore",
    response_model=PostDetail,
    operation_id="restorePost",
    summary="Khôi phục bài viết đã lưu trữ",
)
def restore_post(post_id: int) -> PostDetail:
    with session_scope() as session:
        return posts.restore(session, post_id, "user")


@router.post(
    "/api/posts/{post_id}/variants",
    response_model=VariantOut,
    status_code=201,
    operation_id="addVariant",
    summary="Thêm bản cho một fanpage",
)
def add_variant(post_id: int, data: VariantAdd) -> VariantOut:
    with session_scope() as session:
        return posts.add_variant(session, post_id, data, "user")


@router.put(
    "/api/variants/{variant_id}",
    response_model=VariantOut,
    operation_id="saveVariant",
    summary="Lưu bản của một fanpage",
)
def save_variant(variant_id: int, data: VariantUpdate) -> VariantOut:
    with session_scope() as session:
        return posts.save_variant(session, variant_id, data, "user")


@router.delete(
    "/api/variants/{variant_id}",
    status_code=204,
    operation_id="removeVariant",
    summary="Xóa bản của một fanpage",
)
def remove_variant(variant_id: int, revision: Revision) -> Response:
    with session_scope() as session:
        posts.remove_variant(session, variant_id, revision, "user")
    return Response(status_code=204)


@router.post(
    "/api/variants/{variant_id}/approve",
    response_model=VariantOut,
    operation_id="approveVariant",
    summary="Duyệt bản",
)
def approve_variant(variant_id: int, data: RevisionInput) -> VariantOut:
    with session_scope() as session:
        return posts.approve(session, variant_id, data.revision)


@router.post(
    "/api/variants/{variant_id}/unapprove",
    response_model=VariantOut,
    operation_id="unapproveVariant",
    summary="Bỏ duyệt để sửa lại bản",
)
def unapprove_variant(variant_id: int, data: RevisionInput) -> VariantOut:
    with session_scope() as session:
        return posts.unapprove(session, variant_id, data.revision)


@router.get(
    "/api/variants/{variant_id}/revisions",
    response_model=list[RevisionOut],
    operation_id="listVariantRevisions",
    summary="Lịch sử sửa của bản",
)
def list_variant_revisions(variant_id: int) -> list[RevisionOut]:
    with session_scope() as session:
        return posts.revisions(session, variant_id)


@router.get(
    "/api/variants/{variant_id}/similar",
    response_model=list[SimilarOut],
    operation_id="listVariantSimilar",
    summary="Các bài có chữ giống bản này",
)
def list_variant_similar(variant_id: int) -> list[SimilarOut]:
    with session_scope() as session:
        return post_insights.similar(session, variant_id)
