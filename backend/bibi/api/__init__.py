from fastapi import APIRouter
from sqlalchemy import text

from bibi.db import session_scope
from bibi.schemas import HealthOut

health_router = APIRouter(tags=["system"])


@health_router.get(
    "/api/health",
    response_model=HealthOut,
    operation_id="getHealth",
    summary="Kiểm tra server và kết nối database",
)
def get_health() -> HealthOut:
    with session_scope() as session:
        session.execute(text("SELECT 1"))
    return HealthOut(status="ok")
