from sqlalchemy import select
from sqlalchemy.orm import Session

from bibi.errors import conflict, not_found
from bibi.models import Idea, Source, utcnow
from bibi.schemas import IdeaCreate, IdeaOut, IdeaUpdate
from bibi.services import apply_changes, products
from bibi.services.activity import Actor, record

IDEA_ARCHIVED = "Ý tưởng đã lưu trữ, hãy khôi phục trước khi thay đổi"
NAME_LENGTH = 80


def _find(session: Session, id: int, lock: bool = False) -> Idea | None:
    statement = (
        select(Idea).where(Idea.id == id).execution_options(populate_existing=True)
    )
    if lock:
        statement = statement.with_for_update()
    return session.scalar(statement)


def _idea(session: Session, id: int, lock: bool = False) -> Idea:
    idea = _find(session, id, lock)
    if idea is None:
        raise not_found("idea", id)
    return idea


def _locked(session: Session, id: int) -> Idea:
    # Learn the product first, lock it, then read the idea again under the lock.
    product_id = _idea(session, id).product_id
    products.require_active(session, product_id, lock=True)
    return _idea(session, id, lock=True)


def _details(idea: Idea, **extra: object) -> dict[str, object]:
    return {"name": idea.content[:NAME_LENGTH], "product_id": idea.product_id, **extra}


def require_active(session: Session, product_id: int, id: int) -> Idea:
    idea = _idea(session, id)
    if idea.product_id != product_id:
        raise not_found("idea", id)
    if idea.archived_at is not None:
        raise conflict("idea_archived", IDEA_ARCHIVED)
    return idea


def list_all(
    session: Session, product_id: int, archived: bool = False
) -> list[IdeaOut]:
    products.get(session, product_id)
    statement = select(Idea).where(Idea.product_id == product_id)
    if archived:
        statement = statement.where(Idea.archived_at.is_not(None))
    else:
        statement = statement.where(Idea.archived_at.is_(None))
    statement = statement.order_by(Idea.created_at.desc(), Idea.id.desc())
    return [IdeaOut.model_validate(row) for row in session.scalars(statement).all()]


def get(session: Session, id: int) -> IdeaOut:
    return IdeaOut.model_validate(_idea(session, id))


def create(
    session: Session, product_id: int, data: IdeaCreate, actor: Actor
) -> IdeaOut:
    products.require_active(session, product_id, lock=True)
    idea = Idea(
        product_id=product_id,
        content=data.content,
        url=data.url,
        source=Source(actor),
    )
    session.add(idea)
    session.flush()
    session.refresh(idea)
    record(session, actor, "idea.create", "idea", idea.id, _details(idea))
    return IdeaOut.model_validate(idea)


def update(session: Session, id: int, data: IdeaUpdate, actor: Actor) -> IdeaOut:
    idea = _locked(session, id)
    if idea.archived_at is not None:
        raise conflict("idea_archived", IDEA_ARCHIVED)
    changed = apply_changes(idea, data.model_dump(exclude_unset=True))
    if changed:
        session.flush()
        session.refresh(idea)
        record(
            session,
            actor,
            "idea.update",
            "idea",
            idea.id,
            _details(idea, fields=changed),
        )
    return IdeaOut.model_validate(idea)


def archive(session: Session, id: int, actor: Actor) -> IdeaOut:
    idea = _locked(session, id)
    if idea.archived_at is None:
        idea.archived_at = utcnow()
        session.flush()
        session.refresh(idea)
        record(session, actor, "idea.archive", "idea", idea.id, _details(idea))
    return IdeaOut.model_validate(idea)


def restore(session: Session, id: int, actor: Actor) -> IdeaOut:
    idea = _locked(session, id)
    if idea.archived_at is not None:
        idea.archived_at = None
        session.flush()
        session.refresh(idea)
        record(session, actor, "idea.restore", "idea", idea.id, _details(idea))
    return IdeaOut.model_validate(idea)
