from typing import Annotated

from fastapi import APIRouter, Query, Response

from bibi.db import session_scope
from bibi.schemas import DraftInput, ProfileOut, ProfileState, RevisionInput
from bibi.services import profiles

router = APIRouter(tags=["profiles"])

Revision = Annotated[int, Query(ge=0)]


@router.get(
    "/api/products/{product_id}/profile",
    response_model=ProfileState,
    operation_id="getProfile",
    summary="Xem hồ sơ nháp và hồ sơ đang dùng",
)
def get_profile(product_id: int) -> ProfileState:
    with session_scope() as session:
        return profiles.state(session, product_id)


@router.put(
    "/api/products/{product_id}/profile/draft",
    response_model=ProfileOut,
    operation_id="saveProfileDraft",
    summary="Lưu nháp hồ sơ",
)
def save_profile_draft(product_id: int, data: DraftInput) -> ProfileOut:
    with session_scope() as session:
        return profiles.save_draft(session, product_id, data.content, data.revision, "user")


@router.delete(
    "/api/products/{product_id}/profile/draft",
    status_code=204,
    operation_id="discardProfileDraft",
    summary="Bỏ nháp hồ sơ",
)
def discard_profile_draft(product_id: int, revision: Revision) -> Response:
    with session_scope() as session:
        profiles.discard_draft(session, product_id, revision, "user")
    return Response(status_code=204)


@router.post(
    "/api/products/{product_id}/profile/draft/apply",
    response_model=ProfileOut,
    operation_id="applyProfileDraft",
    summary="Áp dụng nháp thành phiên bản mới",
)
def apply_profile_draft(product_id: int, data: RevisionInput) -> ProfileOut:
    with session_scope() as session:
        return profiles.apply_draft(session, product_id, data.revision, "user")


@router.get(
    "/api/products/{product_id}/profile/versions",
    response_model=list[ProfileOut],
    operation_id="listProfileVersions",
    summary="Liệt kê các phiên bản hồ sơ",
)
def list_profile_versions(product_id: int) -> list[ProfileOut]:
    with session_scope() as session:
        return profiles.versions(session, product_id)


@router.post(
    "/api/products/{product_id}/profile/versions/{version}/restore",
    response_model=ProfileOut,
    operation_id="restoreProfileVersion",
    summary="Khôi phục một phiên bản hồ sơ cũ",
)
def restore_profile_version(product_id: int, version: int) -> ProfileOut:
    with session_scope() as session:
        return profiles.restore_version(session, product_id, version, "user")
