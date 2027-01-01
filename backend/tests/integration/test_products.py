import pytest
from sqlalchemy.orm import Session

from bibi.errors import AppError
from bibi.schemas import ProductCreate, ProductUpdate
from bibi.services import products


def test_create_then_list(session: Session) -> None:
    created = products.create(
        session, ProductCreate(name="Nồi chiên 🍳", url="https://example.com/noi"), "user"
    )
    listed = products.list_all(session)
    assert [item.id for item in listed] == [created.id]
    assert listed[0].name == "Nồi chiên 🍳"
    assert listed[0].archived_at is None
    assert "profile_revision" not in created.model_dump()


def test_update_changes_only_sent_fields(session: Session) -> None:
    created = products.create(
        session,
        ProductCreate(name="Nồi", description="Mô tả cũ", url="https://example.com/a"),
        "user",
    )
    updated = products.update(
        session, created.id, ProductUpdate.model_validate({"name": "Nồi mới"}), "user"
    )
    assert updated.name == "Nồi mới"
    assert updated.description == "Mô tả cũ"
    assert updated.url == "https://example.com/a"

    cleared = products.update(
        session, created.id, ProductUpdate.model_validate({"description": None}), "user"
    )
    assert cleared.description is None
    assert cleared.name == "Nồi mới"


def test_archive_hides_and_blocks_changes(session: Session) -> None:
    created = products.create(session, ProductCreate(name="Nồi"), "user")
    products.archive(session, created.id, "user")

    assert products.list_all(session) == []
    assert [item.id for item in products.list_all(session, archived=True)] == [created.id]

    with pytest.raises(AppError) as info:
        products.update(session, created.id, ProductUpdate.model_validate({"name": "X"}), "user")
    assert info.value.code == "product_archived"
    assert info.value.status == 409

    products.restore(session, created.id, "user")
    restored = products.update(
        session, created.id, ProductUpdate.model_validate({"name": "X"}), "user"
    )
    assert restored.name == "X"


def test_get_unknown_product(session: Session) -> None:
    with pytest.raises(AppError) as info:
        products.get(session, 999999)
    assert info.value.code == "not_found"
    assert info.value.status == 404
