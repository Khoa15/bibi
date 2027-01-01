from fastapi import APIRouter

from bibi.db import session_scope
from bibi.schemas import IdeaCreate, IdeaOut, IdeaUpdate
from bibi.services import ideas

router = APIRouter(tags=["ideas"])


@router.get(
    "/api/products/{product_id}/ideas",
    response_model=list[IdeaOut],
    operation_id="listIdeas",
    summary="Liệt kê ý tưởng của sản phẩm",
)
def list_ideas(product_id: int, archived: bool = False) -> list[IdeaOut]:
    with session_scope() as session:
        return ideas.list_all(session, product_id, archived=archived)


@router.post(
    "/api/products/{product_id}/ideas",
    response_model=IdeaOut,
    status_code=201,
    operation_id="createIdea",
    summary="Thêm ý tưởng",
)
def create_idea(product_id: int, data: IdeaCreate) -> IdeaOut:
    with session_scope() as session:
        return ideas.create(session, product_id, data, "user")


@router.patch(
    "/api/ideas/{idea_id}",
    response_model=IdeaOut,
    operation_id="updateIdea",
    summary="Sửa ý tưởng",
)
def update_idea(idea_id: int, data: IdeaUpdate) -> IdeaOut:
    with session_scope() as session:
        return ideas.update(session, idea_id, data, "user")


@router.post(
    "/api/ideas/{idea_id}/archive",
    response_model=IdeaOut,
    operation_id="archiveIdea",
    summary="Lưu trữ ý tưởng",
)
def archive_idea(idea_id: int) -> IdeaOut:
    with session_scope() as session:
        return ideas.archive(session, idea_id, "user")


@router.post(
    "/api/ideas/{idea_id}/restore",
    response_model=IdeaOut,
    operation_id="restoreIdea",
    summary="Khôi phục ý tưởng đã lưu trữ",
)
def restore_idea(idea_id: int) -> IdeaOut:
    with session_scope() as session:
        return ideas.restore(session, idea_id, "user")
