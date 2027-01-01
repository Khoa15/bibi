import pytest
from sqlalchemy.orm import Session

from bibi.errors import AppError
from bibi.schemas import FanpageCreate, LinkInput, ProductCreate, ProductUpdate
from bibi.services import activity, fanpages, products


def test_each_write_is_logged_with_actor(session: Session) -> None:
    product = products.create(session, ProductCreate(name="Nồi"), "mcp")
    products.update(
        session,
        product.id,
        ProductUpdate.model_validate({"name": "Nồi mới", "description": "Mô tả bí mật"}),
        "user",
    )
    page = fanpages.create(
        session, FanpageCreate(name="Trang A", url="https://facebook.com/a"), "user"
    )
    fanpages.save_link(session, product.id, page.id, LinkInput(goal="Bán hàng"), "mcp")

    oldest_first = list(reversed(activity.list_page(session).items))
    assert [(row.action, row.actor, row.entity_type) for row in oldest_first] == [
        ("product.create", "mcp", "product"),
        ("product.update", "user", "product"),
        ("fanpage.create", "user", "fanpage"),
        ("link.save", "mcp", "product"),
    ]

    update = oldest_first[1]
    assert update.details == {"name": "Nồi mới", "fields": ["description", "name"]}
    assert "Mô tả bí mật" not in str(update.details)

    link = oldest_first[3]
    assert link.entity_id == product.id
    assert link.details == {
        "name": "Nồi mới",
        "fanpage_id": page.id,
        "fanpage_name": "Trang A",
    }


def test_failed_write_logs_nothing(session: Session) -> None:
    product = products.create(session, ProductCreate(name="Nồi"), "user")
    products.archive(session, product.id, "user")
    before = len(activity.list_page(session, limit=100).items)

    with pytest.raises(AppError) as info:
        products.update(session, product.id, ProductUpdate.model_validate({"name": "X"}), "user")
    assert info.value.code == "product_archived"

    assert len(activity.list_page(session, limit=100).items) == before


def test_pages_do_not_overlap(session: Session) -> None:
    for index in range(5):
        products.create(session, ProductCreate(name=f"Sản phẩm {index}"), "user")

    first = activity.list_page(session, limit=2)
    assert len(first.items) == 2
    assert first.next_before_id == first.items[-1].id

    second = activity.list_page(session, limit=2, before_id=first.next_before_id)
    assert len(second.items) == 2
    assert second.next_before_id == second.items[-1].id

    third = activity.list_page(session, limit=2, before_id=second.next_before_id)
    assert len(third.items) == 1
    assert third.next_before_id is None

    seen = [row.id for page in (first, second, third) for row in page.items]
    assert len(set(seen)) == 5
    assert seen == sorted(seen, reverse=True)
