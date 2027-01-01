from sqlalchemy import select
from sqlalchemy.orm import Session

from bibi.errors import conflict, not_found
from bibi.models import Fanpage, ProductFanpage, utcnow
from bibi.schemas import (
    FanpageCreate,
    FanpageOut,
    FanpageUpdate,
    LinkInput,
    LinkOut,
)
from bibi.services import apply_changes
from bibi.services.activity import Actor, record
from bibi.services.products import get as get_product
from bibi.services.products import require_active

FANPAGE_ARCHIVED = "Fanpage đã lưu trữ, hãy khôi phục trước khi dùng"
LINK_EXISTS = "Fanpage này đã có mục tiêu cho sản phẩm, hãy sửa trên website"


def _find(session: Session, id: int, lock: bool = False) -> Fanpage | None:
    statement = select(Fanpage).where(Fanpage.id == id).execution_options(populate_existing=True)
    if lock:
        statement = statement.with_for_update()
    return session.scalar(statement)


def _fanpage(session: Session, id: int, lock: bool = False) -> Fanpage:
    fanpage = _find(session, id, lock)
    if fanpage is None:
        raise not_found("fanpage", id)
    return fanpage


def _link(session: Session, product_id: int, fanpage_id: int) -> ProductFanpage | None:
    statement = (
        select(ProductFanpage)
        .where(
            ProductFanpage.product_id == product_id,
            ProductFanpage.fanpage_id == fanpage_id,
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return session.scalar(statement)


def _link_out(fanpage: Fanpage, link: ProductFanpage) -> LinkOut:
    return LinkOut(
        fanpage=FanpageOut.model_validate(fanpage),
        goal=link.goal,
        audience=link.audience,
    )


def list_all(session: Session, archived: bool = False) -> list[FanpageOut]:
    statement = select(Fanpage).order_by(Fanpage.created_at, Fanpage.id)
    if archived:
        statement = statement.where(Fanpage.archived_at.is_not(None))
    else:
        statement = statement.where(Fanpage.archived_at.is_(None))
    return [FanpageOut.model_validate(row) for row in session.scalars(statement).all()]


def get(session: Session, id: int) -> FanpageOut:
    return FanpageOut.model_validate(_fanpage(session, id))


def create(session: Session, data: FanpageCreate, actor: Actor) -> FanpageOut:
    fanpage = Fanpage(name=data.name, url=data.url, notes=data.notes)
    session.add(fanpage)
    session.flush()
    session.refresh(fanpage)
    record(session, actor, "fanpage.create", "fanpage", fanpage.id, {"name": fanpage.name})
    return FanpageOut.model_validate(fanpage)


def update(session: Session, id: int, data: FanpageUpdate, actor: Actor) -> FanpageOut:
    fanpage = _fanpage(session, id, lock=True)
    if fanpage.archived_at is not None:
        raise conflict("fanpage_archived", FANPAGE_ARCHIVED)
    changed = apply_changes(fanpage, data.model_dump(exclude_unset=True))
    if changed:
        session.flush()
        session.refresh(fanpage)
        record(
            session,
            actor,
            "fanpage.update",
            "fanpage",
            fanpage.id,
            {"name": fanpage.name, "fields": changed},
        )
    return FanpageOut.model_validate(fanpage)


def archive(session: Session, id: int, actor: Actor) -> FanpageOut:
    fanpage = _fanpage(session, id, lock=True)
    if fanpage.archived_at is None:
        fanpage.archived_at = utcnow()
        session.flush()
        session.refresh(fanpage)
        record(session, actor, "fanpage.archive", "fanpage", fanpage.id, {"name": fanpage.name})
    return FanpageOut.model_validate(fanpage)


def restore(session: Session, id: int, actor: Actor) -> FanpageOut:
    fanpage = _fanpage(session, id, lock=True)
    if fanpage.archived_at is not None:
        fanpage.archived_at = None
        session.flush()
        session.refresh(fanpage)
        record(session, actor, "fanpage.restore", "fanpage", fanpage.id, {"name": fanpage.name})
    return FanpageOut.model_validate(fanpage)


def list_links(session: Session, product_id: int) -> list[LinkOut]:
    get_product(session, product_id)
    rows = session.execute(
        select(Fanpage, ProductFanpage)
        .join(ProductFanpage, ProductFanpage.fanpage_id == Fanpage.id)
        .where(ProductFanpage.product_id == product_id)
        .order_by(Fanpage.name, Fanpage.id)
    ).all()
    return [_link_out(fanpage, link) for fanpage, link in rows]


def save_link(
    session: Session,
    product_id: int,
    fanpage_id: int,
    data: LinkInput,
    actor: Actor,
    allow_update: bool = True,
) -> LinkOut:
    product = require_active(session, product_id, lock=True)
    fanpage = _fanpage(session, fanpage_id, lock=True)
    if fanpage.archived_at is not None:
        raise conflict("fanpage_archived", FANPAGE_ARCHIVED)
    link = _link(session, product_id, fanpage_id)
    if link is not None and not allow_update:
        raise conflict("link_exists", LINK_EXISTS)

    details = {"name": product.name, "fanpage_id": fanpage.id, "fanpage_name": fanpage.name}
    if link is None:
        link = ProductFanpage(
            product_id=product_id,
            fanpage_id=fanpage_id,
            goal=data.goal,
            audience=data.audience,
        )
        session.add(link)
        session.flush()
        session.refresh(link)
        record(session, actor, "link.save", "product", product_id, details)
    elif apply_changes(link, data.model_dump()):
        session.flush()
        session.refresh(link)
        record(session, actor, "link.save", "product", product_id, details)
    return _link_out(fanpage, link)


def remove_link(session: Session, product_id: int, fanpage_id: int, actor: Actor) -> None:
    product = require_active(session, product_id, lock=True)
    fanpage = _find(session, fanpage_id, lock=True)
    link = _link(session, product_id, fanpage_id)
    if link is None:
        raise not_found("link", fanpage_id)
    session.delete(link)
    session.flush()
    record(
        session,
        actor,
        "link.remove",
        "product",
        product_id,
        {"name": product.name, "fanpage_id": fanpage_id, "fanpage_name": fanpage.name},
    )
