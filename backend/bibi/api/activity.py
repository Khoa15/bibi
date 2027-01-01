from typing import Annotated

from fastapi import APIRouter, Query

from bibi.db import session_scope
from bibi.schemas import ActivityPage
from bibi.services import activity

router = APIRouter(tags=["activity"])


@router.get(
    "/api/activity",
    response_model=ActivityPage,
    operation_id="listActivity",
    summary="Xem nhật ký hoạt động, mới nhất trước",
)
def list_activity(
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    before_id: Annotated[int | None, Query(ge=1)] = None,
) -> ActivityPage:
    with session_scope() as session:
        return activity.list_page(session, limit=limit, before_id=before_id)
