from sqlalchemy import select
from sqlalchemy.orm import Session

from bibi.errors import conflict, not_found
from bibi.models import Product, utcnow
from bibi.schemas import ProductCreate, ProductOut, ProductUpdate
from bibi.services import apply_changes
from bibi.services.activity import Actor, record

PRODUCT_ARCHIVED = "Sản phẩm đã lưu trữ, hãy khôi phục trước khi thay đổi"


def _find(session: Session, id: int, lock: bool = False) -> Product | None:
    statement = select(Product).where(Product.id == id).execution_options(populate_existing=True)
    if lock:
        statement = statement.with_for_update()
    return session.scalar(statement)


def _product(session: Session, id: int, lock: bool = False) -> Product:
    product = _find(session, id, lock)
    if product is None:
        raise not_found("product", id)
    return product


def require_active(session: Session, id: int, lock: bool = False) -> Product:
    product = _product(session, id, lock)
    if product.archived_at is not None:
        raise conflict("product_archived", PRODUCT_ARCHIVED)
    return product


def list_all(session: Session, archived: bool = False) -> list[ProductOut]:
    statement = select(Product).order_by(Product.created_at, Product.id)
    if archived:
        statement = statement.where(Product.archived_at.is_not(None))
    else:
        statement = statement.where(Product.archived_at.is_(None))
    return [ProductOut.model_validate(row) for row in session.scalars(statement).all()]


def get(session: Session, id: int) -> ProductOut:
    return ProductOut.model_validate(_product(session, id))


def create(session: Session, data: ProductCreate, actor: Actor) -> ProductOut:
    product = Product(
        name=data.name,
        description=data.description,
        url=data.url,
        profile_revision=0,
    )
    session.add(product)
    session.flush()
    session.refresh(product)
    record(session, actor, "product.create", "product", product.id, {"name": product.name})
    return ProductOut.model_validate(product)


def update(session: Session, id: int, data: ProductUpdate, actor: Actor) -> ProductOut:
    product = require_active(session, id, lock=True)
    changed = apply_changes(product, data.model_dump(exclude_unset=True))
    if changed:
        session.flush()
        session.refresh(product)
        record(
            session,
            actor,
            "product.update",
            "product",
            product.id,
            {"name": product.name, "fields": changed},
        )
    return ProductOut.model_validate(product)


def archive(session: Session, id: int, actor: Actor) -> ProductOut:
    product = _product(session, id, lock=True)
    if product.archived_at is None:
        product.archived_at = utcnow()
        session.flush()
        session.refresh(product)
        record(session, actor, "product.archive", "product", product.id, {"name": product.name})
    return ProductOut.model_validate(product)


def restore(session: Session, id: int, actor: Actor) -> ProductOut:
    product = _product(session, id, lock=True)
    if product.archived_at is not None:
        product.archived_at = None
        session.flush()
        session.refresh(product)
        record(session, actor, "product.restore", "product", product.id, {"name": product.name})
    return ProductOut.model_validate(product)
