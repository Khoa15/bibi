import pytest
from sqlalchemy.orm import Session

from bibi.errors import AppError
from bibi.schemas import IdeaCreate, IdeaUpdate, ProductCreate
from bibi.services import activity, ideas, products


def _product(session: Session, name: str = "Nồi") -> int:
    return products.create(session, ProductCreate(name=name), "user").id


def test_create_then_list_newest_first(session: Session) -> None:
    product_id = _product(session)
    first = ideas.create(session, product_id, IdeaCreate(content="Ý tưởng một"), "user")
    second = ideas.create(session, product_id, IdeaCreate(content="Ý tưởng hai"), "mcp")

    listed = ideas.list_all(session, product_id)
    assert [item.id for item in listed] == [second.id, first.id]
    assert listed[0].source == "mcp"
    assert listed[0].archived_at is None


def test_update_changes_only_sent_fields(session: Session) -> None:
    product_id = _product(session)
    created = ideas.create(
        session,
        product_id,
        IdeaCreate(content="Nội dung cũ", url="https://example.com/a"),
        "user",
    )
    updated = ideas.update(
        session,
        created.id,
        IdeaUpdate.model_validate({"content": "Nội dung mới"}),
        "user",
    )
    assert updated.content == "Nội dung mới"
    assert updated.url == "https://example.com/a"

    cleared = ideas.update(
        session, created.id, IdeaUpdate.model_validate({"url": None}), "user"
    )
    assert cleared.url is None
    assert cleared.content == "Nội dung mới"


def test_archive_logs_once_hides_and_blocks_changes(session: Session) -> None:
    product_id = _product(session)
    created = ideas.create(session, product_id, IdeaCreate(content="Ý tưởng"), "user")
    ideas.archive(session, created.id, "user")
    ideas.archive(session, created.id, "user")

    assert ideas.list_all(session, product_id) == []
    assert [item.id for item in ideas.list_all(session, product_id, archived=True)] == [
        created.id
    ]

    with pytest.raises(AppError) as info:
        ideas.update(
            session, created.id, IdeaUpdate.model_validate({"content": "X"}), "user"
        )
    assert info.value.code == "idea_archived"
    assert info.value.status == 409

    ideas.restore(session, created.id, "user")
    restored = ideas.update(
        session, created.id, IdeaUpdate.model_validate({"content": "X"}), "user"
    )
    assert restored.content == "X"

    actions = [row.action for row in reversed(activity.list_page(session).items)]
    assert actions == [
        "product.create",
        "idea.create",
        "idea.archive",
        "idea.restore",
        "idea.update",
    ]


def test_log_keeps_first_80_characters_of_content(session: Session) -> None:
    product_id = _product(session)
    long_content = "a" * 100
    created = ideas.create(session, product_id, IdeaCreate(content=long_content), "mcp")

    entry = activity.list_page(session).items[0]
    assert entry.action == "idea.create"
    assert entry.entity_id == created.id
    assert entry.details == {"name": "a" * 80, "product_id": product_id}


def test_archived_product_blocks_every_write(session: Session) -> None:
    product_id = _product(session)
    created = ideas.create(session, product_id, IdeaCreate(content="Ý tưởng"), "user")
    products.archive(session, product_id, "user")

    with pytest.raises(AppError) as info:
        ideas.create(session, product_id, IdeaCreate(content="Mới"), "user")
    assert info.value.code == "product_archived"

    with pytest.raises(AppError) as info:
        ideas.update(
            session, created.id, IdeaUpdate.model_validate({"content": "X"}), "user"
        )
    assert info.value.code == "product_archived"

    with pytest.raises(AppError) as info:
        ideas.archive(session, created.id, "user")
    assert info.value.code == "product_archived"

    with pytest.raises(AppError) as info:
        ideas.restore(session, created.id, "user")
    assert info.value.code == "product_archived"


def test_list_unknown_product_is_not_found_and_archived_product_still_lists(
    session: Session,
) -> None:
    with pytest.raises(AppError) as info:
        ideas.list_all(session, 999999)
    assert info.value.code == "not_found"

    product_id = _product(session)
    ideas.create(session, product_id, IdeaCreate(content="Ý tưởng"), "user")
    products.archive(session, product_id, "user")
    assert len(ideas.list_all(session, product_id)) == 1


def test_unknown_idea_is_not_found(session: Session) -> None:
    with pytest.raises(AppError) as info:
        ideas.get(session, 999999)
    assert info.value.code == "not_found"

    with pytest.raises(AppError) as info:
        ideas.archive(session, 999999, "user")
    assert info.value.code == "not_found"


def test_require_active_checks_product_and_archive(session: Session) -> None:
    product_id = _product(session)
    other_id = _product(session, "Bàn")
    created = ideas.create(session, product_id, IdeaCreate(content="Ý tưởng"), "user")

    assert ideas.require_active(session, product_id, created.id).id == created.id

    with pytest.raises(AppError) as info:
        ideas.require_active(session, other_id, created.id)
    assert info.value.code == "not_found"

    ideas.archive(session, created.id, "user")
    with pytest.raises(AppError) as info:
        ideas.require_active(session, product_id, created.id)
    assert info.value.code == "idea_archived"
    assert info.value.status == 409
