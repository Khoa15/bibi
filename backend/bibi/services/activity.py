from typing import Any, Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from bibi.models import ActivityLog, Source, utcnow
from bibi.schemas import ActivityOut, ActivityPage

Actor = Literal["user", "mcp"]

MAX_PAGE_SIZE = 100


def record(
    session: Session,
    actor: Actor,
    action: str,
    entity_type: str,
    entity_id: int,
    details: dict[str, Any] | None = None,
) -> None:
    session.add(
        ActivityLog(
            actor=Source(actor),
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            details=details,
            created_at=utcnow(),
        )
    )
    session.flush()


def list_page(session: Session, limit: int = 50, before_id: int | None = None) -> ActivityPage:
    limit = min(max(limit, 1), MAX_PAGE_SIZE)
    statement = select(ActivityLog).order_by(ActivityLog.id.desc()).limit(limit + 1)
    if before_id is not None:
        statement = statement.where(ActivityLog.id < before_id)
    rows = session.scalars(statement).all()
    has_more = len(rows) > limit
    items = rows[:limit]
    return ActivityPage(
        items=[ActivityOut.model_validate(row) for row in items],
        next_before_id=items[-1].id if has_more else None,
    )
