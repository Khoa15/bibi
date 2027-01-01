import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

from bibi.db import get_engine, session_scope
from bibi.errors import AppError
from bibi.schemas import FanpageCreate, FanpageUpdate, LinkInput, ProductCreate
from bibi.services import fanpages, products


def make_product(session: Session) -> int:
    return products.create(session, ProductCreate(name="Nồi chiên"), "user").id


def make_fanpage(session: Session, name: str) -> int:
    return fanpages.create(
        session, FanpageCreate(name=name, url="https://facebook.com/trang"), "user"
    ).id


def test_one_product_two_pages_two_goals(session: Session) -> None:
    product_id = make_product(session)
    page_a = make_fanpage(session, "Trang A")
    page_b = make_fanpage(session, "Trang B")
    fanpages.save_link(
        session, product_id, page_a, LinkInput(goal="Bán hàng", audience="Nội trợ"), "user"
    )
    fanpages.save_link(session, product_id, page_b, LinkInput(goal="Nhận biết thương hiệu"), "user")

    links = {link.fanpage.id: link for link in fanpages.list_links(session, product_id)}
    assert links[page_a].goal == "Bán hàng"
    assert links[page_a].audience == "Nội trợ"
    assert links[page_b].goal == "Nhận biết thương hiệu"
    assert links[page_b].audience is None


def test_save_link_twice_updates_goal(session: Session) -> None:
    product_id = make_product(session)
    page = make_fanpage(session, "Trang A")
    fanpages.save_link(session, product_id, page, LinkInput(goal="Bán hàng"), "user")
    fanpages.save_link(session, product_id, page, LinkInput(goal="Tăng tương tác"), "mcp")

    links = fanpages.list_links(session, product_id)
    assert [link.goal for link in links] == ["Tăng tương tác"]


def test_link_exists_when_update_not_allowed(session: Session) -> None:
    product_id = make_product(session)
    page = make_fanpage(session, "Trang A")
    fanpages.save_link(session, product_id, page, LinkInput(goal="Bán hàng"), "user")

    with pytest.raises(AppError) as info:
        fanpages.save_link(
            session, product_id, page, LinkInput(goal="Tăng tương tác"), "user", allow_update=False
        )
    assert info.value.code == "link_exists"
    assert info.value.status == 409


def test_archived_fanpage_cannot_be_linked(session: Session) -> None:
    product_id = make_product(session)
    page = make_fanpage(session, "Trang A")
    fanpages.archive(session, page, "user")

    with pytest.raises(AppError) as info:
        fanpages.save_link(session, product_id, page, LinkInput(goal="Bán hàng"), "user")
    assert info.value.code == "fanpage_archived"


def test_archived_fanpage_cannot_be_updated(session: Session) -> None:
    page = make_fanpage(session, "Trang A")
    fanpages.archive(session, page, "user")

    with pytest.raises(AppError) as info:
        fanpages.update(session, page, FanpageUpdate.model_validate({"name": "Trang B"}), "user")
    assert info.value.code == "fanpage_archived"


def test_archived_product_cannot_be_linked(session: Session) -> None:
    product_id = make_product(session)
    page = make_fanpage(session, "Trang A")
    products.archive(session, product_id, "user")

    with pytest.raises(AppError) as info:
        fanpages.save_link(session, product_id, page, LinkInput(goal="Bán hàng"), "user")
    assert info.value.code == "product_archived"


def test_list_links_includes_archived_fanpage(session: Session) -> None:
    product_id = make_product(session)
    page = make_fanpage(session, "Trang A")
    fanpages.save_link(session, product_id, page, LinkInput(goal="Bán hàng"), "user")
    fanpages.archive(session, page, "user")

    links = fanpages.list_links(session, product_id)
    assert len(links) == 1
    assert links[0].fanpage.archived_at is not None


def test_remove_link_keeps_product_and_fanpage(session: Session) -> None:
    product_id = make_product(session)
    page = make_fanpage(session, "Trang A")
    fanpages.save_link(session, product_id, page, LinkInput(goal="Bán hàng"), "user")

    assert fanpages.remove_link(session, product_id, page, "user") is None
    assert fanpages.list_links(session, product_id) == []
    assert products.get(session, product_id).id == product_id
    assert fanpages.get(session, page).id == page


def test_remove_link_of_archived_fanpage_works(session: Session) -> None:
    product_id = make_product(session)
    page = make_fanpage(session, "Trang A")
    fanpages.save_link(session, product_id, page, LinkInput(goal="Bán hàng"), "user")
    fanpages.archive(session, page, "user")

    fanpages.remove_link(session, product_id, page, "user")
    assert fanpages.list_links(session, product_id) == []


def test_remove_missing_link_not_found(session: Session) -> None:
    product_id = make_product(session)
    page = make_fanpage(session, "Trang A")

    with pytest.raises(AppError) as info:
        fanpages.remove_link(session, product_id, page, "user")
    assert info.value.code == "not_found"
    assert info.value.details == {"entity": "link", "id": page}


def test_linking_one_product_does_not_block_another() -> None:
    with session_scope() as setup:
        older = products.create(setup, ProductCreate(name="Nồi cũ"), "user").id
        newer = products.create(setup, ProductCreate(name="Nồi mới"), "user").id
        page_a = fanpages.create(
            setup, FanpageCreate(name="Trang A", url="https://facebook.com/a"), "user"
        ).id
        page_b = fanpages.create(
            setup, FanpageCreate(name="Trang B", url="https://facebook.com/b"), "user"
        ).id

    writer = Session(get_engine())
    other = Session(get_engine())
    try:
        fanpages.save_link(writer, newer, page_a, LinkInput(goal="Bán hàng"), "user")
        other.execute(text("SET SESSION innodb_lock_wait_timeout = 1"))
        fanpages.save_link(other, older, page_b, LinkInput(goal="Bán hàng"), "mcp")
    finally:
        writer.rollback()
        writer.close()
        other.rollback()
        other.execute(text("SET SESSION innodb_lock_wait_timeout = DEFAULT"))
        other.close()
