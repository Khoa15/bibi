import pytest
from sqlalchemy import event
from sqlalchemy.orm import Session

from bibi.db import get_engine
from bibi.errors import AppError
from bibi.models import Post, Source, utcnow
from bibi.schemas import ProductCreate, SeriesCreate, SeriesUpdate
from bibi.services import activity, products, series


def _product(session: Session, name: str = "Nồi") -> int:
    return products.create(session, ProductCreate(name=name), "user").id


def _post(
    session: Session,
    product_id: int,
    series_id: int,
    title: str,
    archived: bool = False,
) -> int:
    post = Post(
        product_id=product_id,
        series_id=series_id,
        title=title,
        source=Source.USER,
        archived_at=utcnow() if archived else None,
    )
    session.add(post)
    session.flush()
    return post.id


def _order(session: Session, series_id: int) -> list[int]:
    session.expire_all()
    rows = session.query(Post).filter(
        Post.series_id == series_id, Post.archived_at.is_(None)
    )
    return [post.id for post in sorted(rows, key=lambda post: (post.position, post.id))]


def test_create_then_list_newest_first_with_post_count(session: Session) -> None:
    product_id = _product(session)
    first = series.create(session, product_id, SeriesCreate(title="Chuỗi một"), "user")
    second = series.create(session, product_id, SeriesCreate(title="Chuỗi hai"), "mcp")
    _post(session, product_id, first.id, "Bài 1")
    _post(session, product_id, first.id, "Bài 2")
    _post(session, product_id, first.id, "Bài cũ", archived=True)

    listed = series.list_all(session, product_id)
    assert [item.id for item in listed] == [second.id, first.id]
    assert listed[0].source == "mcp"
    assert listed[0].post_count == 0
    assert listed[1].post_count == 2


def test_list_counts_with_one_grouped_query(session: Session) -> None:
    product_id = _product(session)
    ids = [
        series.create(session, product_id, SeriesCreate(title=f"Chuỗi {i}"), "user").id
        for i in range(5)
    ]
    for series_id in ids:
        _post(session, product_id, series_id, "Bài")

    statements: list[str] = []

    def record_statement(
        conn, cursor, statement, parameters, context, executemany
    ) -> None:  # type: ignore[no-untyped-def]
        if "FROM series" in statement or "FROM posts" in statement:
            statements.append(statement)

    engine = get_engine()
    event.listen(engine, "before_cursor_execute", record_statement)
    try:
        listed = series.list_all(session, product_id)
    finally:
        event.remove(engine, "before_cursor_execute", record_statement)

    assert [item.post_count for item in listed] == [1, 1, 1, 1, 1]
    assert len([s for s in statements if "FROM posts" in s]) == 1


def test_update_changes_only_sent_fields(session: Session) -> None:
    product_id = _product(session)
    created = series.create(
        session,
        product_id,
        SeriesCreate(title="Chuỗi", event="Tết", audience="Mẹ bỉm"),
        "user",
    )
    updated = series.update(
        session, created.id, SeriesUpdate.model_validate({"title": "Chuỗi mới"}), "user"
    )
    assert updated.title == "Chuỗi mới"
    assert updated.event == "Tết"
    assert updated.audience == "Mẹ bỉm"

    cleared = series.update(
        session, created.id, SeriesUpdate.model_validate({"event": None}), "user"
    )
    assert cleared.event is None
    assert cleared.title == "Chuỗi mới"


def test_archive_logs_once_hides_and_blocks_changes(session: Session) -> None:
    product_id = _product(session)
    created = series.create(session, product_id, SeriesCreate(title="Chuỗi"), "user")
    series.archive(session, created.id, "user")
    series.archive(session, created.id, "user")

    assert series.list_all(session, product_id) == []
    assert [
        item.id for item in series.list_all(session, product_id, archived=True)
    ] == [created.id]

    with pytest.raises(AppError) as info:
        series.update(
            session, created.id, SeriesUpdate.model_validate({"title": "X"}), "user"
        )
    assert info.value.code == "series_archived"
    assert info.value.status == 409

    series.restore(session, created.id, "user")
    restored = series.update(
        session, created.id, SeriesUpdate.model_validate({"title": "X"}), "user"
    )
    assert restored.title == "X"

    actions = [row.action for row in reversed(activity.list_page(session).items)]
    assert actions == [
        "product.create",
        "series.create",
        "series.archive",
        "series.restore",
        "series.update",
    ]


def test_archived_product_blocks_every_write(session: Session) -> None:
    product_id = _product(session)
    created = series.create(session, product_id, SeriesCreate(title="Chuỗi"), "user")
    products.archive(session, product_id, "user")

    with pytest.raises(AppError) as info:
        series.create(session, product_id, SeriesCreate(title="Mới"), "user")
    assert info.value.code == "product_archived"

    with pytest.raises(AppError) as info:
        series.update(
            session, created.id, SeriesUpdate.model_validate({"title": "X"}), "user"
        )
    assert info.value.code == "product_archived"

    with pytest.raises(AppError) as info:
        series.archive(session, created.id, "user")
    assert info.value.code == "product_archived"

    with pytest.raises(AppError) as info:
        series.restore(session, created.id, "user")
    assert info.value.code == "product_archived"

    with pytest.raises(AppError) as info:
        series.reorder(session, created.id, [], "user")
    assert info.value.code == "product_archived"


def test_reorder_sets_positions_and_logs_once(session: Session) -> None:
    product_id = _product(session)
    chain = series.create(session, product_id, SeriesCreate(title="Chuỗi"), "user")
    p1 = _post(session, product_id, chain.id, "Bài 1")
    p2 = _post(session, product_id, chain.id, "Bài 2")
    p3 = _post(session, product_id, chain.id, "Bài 3")

    series.reorder(session, chain.id, [p3, p1, p2], "user")
    assert _order(session, chain.id) == [p3, p1, p2]

    series.reorder(session, chain.id, [p3, p1, p2], "user")
    reorders = [
        row
        for row in activity.list_page(session).items
        if row.action == "series.reorder"
    ]
    assert len(reorders) == 1
    assert reorders[0].details == {"name": "Chuỗi", "product_id": product_id}


def test_reorder_refuses_missing_extra_or_foreign_posts(session: Session) -> None:
    product_id = _product(session)
    chain = series.create(session, product_id, SeriesCreate(title="Chuỗi"), "user")
    other = series.create(session, product_id, SeriesCreate(title="Khác"), "user")
    p1 = _post(session, product_id, chain.id, "Bài 1")
    p2 = _post(session, product_id, chain.id, "Bài 2")
    foreign = _post(session, product_id, other.id, "Bài lạc")
    archived = _post(session, product_id, chain.id, "Bài cũ", archived=True)

    for post_ids in ([p1], [p1, p2, foreign], [p1, p2, archived], [p1, p2, 999999]):
        with pytest.raises(AppError) as info:
            series.reorder(session, chain.id, post_ids, "user")
        assert info.value.code == "order_changed"
        assert info.value.status == 409
    assert _order(session, chain.id) == [p1, p2]


def test_reorder_refused_for_archived_series(session: Session) -> None:
    product_id = _product(session)
    chain = series.create(session, product_id, SeriesCreate(title="Chuỗi"), "user")
    p1 = _post(session, product_id, chain.id, "Bài 1")
    series.archive(session, chain.id, "user")

    with pytest.raises(AppError) as info:
        series.reorder(session, chain.id, [p1], "user")
    assert info.value.code == "series_archived"


def test_unknown_series_and_require_active(session: Session) -> None:
    product_id = _product(session)
    other_id = _product(session, "Bàn")
    chain = series.create(session, product_id, SeriesCreate(title="Chuỗi"), "user")

    with pytest.raises(AppError) as info:
        series.get(session, 999999)
    assert info.value.code == "not_found"

    with pytest.raises(AppError) as info:
        series.list_all(session, 999999)
    assert info.value.code == "not_found"

    with pytest.raises(AppError) as info:
        series.require_active(session, other_id, chain.id)
    assert info.value.code == "not_found"

    assert series.require_active(session, product_id, chain.id).id == chain.id

    series.archive(session, chain.id, "user")
    with pytest.raises(AppError) as info:
        series.require_active(session, product_id, chain.id)
    assert info.value.code == "series_archived"
    assert info.value.status == 409
