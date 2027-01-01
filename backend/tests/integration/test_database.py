import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from bibi.db import get_engine
from bibi.models import (
    Base,
    Fanpage,
    Product,
    ProductFanpage,
    ProductProfile,
    ProfileStatus,
    Source,
)


def make_product(session: Session, name: str = "Sản phẩm A") -> Product:
    product = Product(name=name, profile_revision=0)
    session.add(product)
    session.flush()
    return product


def make_profile(session: Session, product: Product, status: ProfileStatus, version: int | None) -> None:
    session.add(
        ProductProfile(
            product_id=product.id,
            version=version,
            status=status,
            content={},
            revision=1,
            source=Source.USER,
        )
    )


def test_second_draft_rejected(session: Session) -> None:
    product = make_product(session)
    make_profile(session, product, ProfileStatus.DRAFT, None)
    make_profile(session, product, ProfileStatus.DRAFT, None)
    with pytest.raises(IntegrityError):
        session.flush()


def test_second_active_rejected(session: Session) -> None:
    product = make_product(session)
    make_profile(session, product, ProfileStatus.ACTIVE, 1)
    make_profile(session, product, ProfileStatus.ACTIVE, 2)
    with pytest.raises(IntegrityError):
        session.flush()


def test_many_old_versions_allowed(session: Session) -> None:
    product = make_product(session)
    for version in (1, 2, 3):
        make_profile(session, product, ProfileStatus.OLD, version)
    session.flush()


def test_duplicate_version_rejected(session: Session) -> None:
    product = make_product(session)
    make_profile(session, product, ProfileStatus.OLD, 1)
    make_profile(session, product, ProfileStatus.OLD, 1)
    with pytest.raises(IntegrityError):
        session.flush()


def test_duplicate_product_fanpage_rejected(session: Session) -> None:
    product = make_product(session)
    fanpage = Fanpage(name="Fanpage A", url="https://example.com/a")
    session.add(fanpage)
    session.flush()
    for _ in range(2):
        session.add(
            ProductFanpage(product_id=product.id, fanpage_id=fanpage.id, goal="Bán hàng")
        )
    with pytest.raises(IntegrityError):
        session.flush()


def test_delete_linked_fanpage_rejected(session: Session) -> None:
    product = make_product(session)
    fanpage = Fanpage(name="Fanpage A", url="https://example.com/a")
    session.add(fanpage)
    session.flush()
    session.add(ProductFanpage(product_id=product.id, fanpage_id=fanpage.id, goal="Bán hàng"))
    session.flush()
    session.delete(fanpage)
    with pytest.raises(IntegrityError):
        session.flush()


def test_emoji_round_trip(session: Session) -> None:
    name = "Học từ vựng 🎉 Tết"
    product = make_product(session, name=name)
    session.commit()
    product_id = product.id
    session.expire_all()
    assert session.get(Product, product_id).name == name


def test_models_match_migration() -> None:
    with get_engine().connect() as connection:
        context = MigrationContext.configure(
            connection=connection, opts={"compare_type": True}
        )
        assert compare_metadata(context, Base.metadata) == []
