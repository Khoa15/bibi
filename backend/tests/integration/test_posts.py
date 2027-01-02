import threading
import uuid
from collections.abc import Callable
from typing import Any

from sqlalchemy import event, func, select
from sqlalchemy.orm import Session

from bibi.db import get_engine, session_scope
from bibi.errors import AppError
from bibi.models import Asset, AssetType, Post, PostVariant, utcnow
from bibi.schemas import (
    FanpageCreate,
    IdeaCreate,
    LinkInput,
    PostCreate,
    PostDetail,
    PostUpdate,
    ProductCreate,
    SeriesCreate,
    VariantAdd,
    VariantOut,
    VariantUpdate,
)
from bibi.services import activity, fanpages, ideas, post_insights, posts, products, series


def make_product(session: Session, name: str = "Nồi chiên") -> int:
    return products.create(session, ProductCreate(name=name), "user").id


def make_page(session: Session, name: str) -> int:
    return fanpages.create(
        session, FanpageCreate(name=name, url="https://facebook.com/trang"), "user"
    ).id


def link(session: Session, product_id: int, page_id: int) -> None:
    fanpages.save_link(session, product_id, page_id, LinkInput(goal="Bán hàng"), "user")


def make_asset(
    session: Session,
    product_id: int,
    kind: AssetType = AssetType.IMAGE,
    archived: bool = False,
) -> int:
    asset = Asset(
        product_id=product_id,
        type=kind,
        file_path=f"{uuid.uuid4().hex}.jpg",
        original_name="ảnh.jpg",
        mime="image/jpeg",
        size_bytes=10,
        width=1,
        height=1,
        duration_ms=None,
        tags=[],
        archived_at=utcnow() if archived else None,
    )
    session.add(asset)
    session.flush()
    return asset.id


def make_post(
    session: Session,
    product_id: int,
    page_ids: list[int],
    body: str = "Nội dung",
    title: str = "Bài một",
    **extra: Any,
) -> PostDetail:
    variants = [{"fanpage_id": page_id, "body": body} for page_id in page_ids]
    data = PostCreate.model_validate({"title": title, "variants": variants, **extra})
    return posts.create(session, product_id, data, "user")


def variant_update(revision: int, body: str, **fields: Any) -> VariantUpdate:
    payload = {
        "revision": revision,
        "type": "text",
        "body": body,
        "hooks": [],
        "asset_ids": [],
        **fields,
    }
    return VariantUpdate.model_validate(payload)


def update_variant(
    session: Session,
    variant_id: int,
    revision: int,
    body: str,
    actor: str = "user",
    **fields: Any,
) -> VariantOut:
    return posts.save_variant(session, variant_id, variant_update(revision, body, **fields), actor)


def expect(code: str, call: Callable[[], Any]) -> AppError:
    try:
        call()
    except AppError as error:
        assert error.code == code, f"expected {code}, got {error.code}"
        return error
    raise AssertionError(f"expected {code}, nothing raised")


def run_together(*operations: Callable[[Session], Any]) -> list[tuple[str, Any]]:
    barrier = threading.Barrier(len(operations))
    outcomes: list[tuple[str, Any]] = [("unfinished", None)] * len(operations)

    def worker(index: int, operation: Callable[[Session], Any]) -> None:
        try:
            with session_scope() as session:
                barrier.wait(timeout=10)
                outcomes[index] = ("value", operation(session))
        except AppError as error:
            outcomes[index] = ("error", error)
        except BaseException as error:
            outcomes[index] = ("crash", error)

    threads = [
        threading.Thread(target=worker, args=(index, operation))
        for index, operation in enumerate(operations)
    ]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=30)
    for kind, payload in outcomes:
        if kind == "crash":
            raise payload
        assert kind != "unfinished", "a thread did not finish"
    return outcomes


def count_statements(call: Callable[[], Any]) -> int:
    statements: list[str] = []

    def record(conn, cursor, statement, parameters, context, executemany) -> None:  # type: ignore[no-untyped-def]
        statements.append(statement)

    engine = get_engine()
    event.listen(engine, "before_cursor_execute", record)
    try:
        call()
    finally:
        event.remove(engine, "before_cursor_execute", record)
    return len(statements)


def test_create_gives_one_draft_per_linked_fanpage(session: Session) -> None:
    product_id = make_product(session)
    first = make_page(session, "Trang B")
    second = make_page(session, "Trang A")
    link(session, product_id, first)
    link(session, product_id, second)

    detail = make_post(session, product_id, [first, second], body="Chữ đầu")

    assert [variant.fanpage.name for variant in detail.variants] == [
        "Trang A",
        "Trang B",
    ]
    assert all(v.status == "draft" and v.revision == 1 for v in detail.variants)
    assert all(v.text == "Chữ đầu" for v in detail.variants)
    history = posts.revisions(session, detail.variants[0].id)
    assert [(row.body, row.source) for row in history] == [("Chữ đầu", "user")]


def test_create_post_is_all_or_nothing(session: Session) -> None:
    product_id = make_product(session)
    linked = make_page(session, "Trang A")
    link(session, product_id, linked)
    unlinked = make_page(session, "Trang B")

    expect("fanpage_not_linked", lambda: make_post(session, product_id, [linked, unlinked]))

    assert posts.list_all(session, product_id) == []
    assert session.query(PostVariant).count() == 0


def test_claude_cannot_change_an_approved_variant(session: Session) -> None:
    product_id = make_product(session)
    page = make_page(session, "Trang A")
    link(session, product_id, page)
    detail = make_post(session, product_id, [page], body="Chữ đã duyệt")
    variant_id = detail.variants[0].id

    approved = posts.approve(session, variant_id, 1)
    assert approved.status == "approved"
    assert approved.revision == 2

    error = expect(
        "post_approved",
        lambda: update_variant(session, variant_id, 2, "Claude sửa", actor="mcp"),
    )
    assert error.status == 409
    expect("post_approved", lambda: posts.remove_variant(session, variant_id, 2, "mcp"))
    assert posts.get(session, detail.id).variants[0].text == "Chữ đã duyệt"


def test_user_edits_after_unapprove(session: Session) -> None:
    product_id = make_product(session)
    page = make_page(session, "Trang A")
    link(session, product_id, page)
    detail = make_post(session, product_id, [page], body="Bản đầu")
    variant_id = detail.variants[0].id
    posts.approve(session, variant_id, 1)

    draft = posts.unapprove(session, variant_id, 2)
    assert draft.status == "draft"
    assert draft.revision == 3
    assert draft.approved_at is None

    edited = update_variant(session, variant_id, 3, "Bản sửa")
    assert edited.revision == 4
    assert edited.text == "Bản sửa"
    assert [row.body for row in posts.revisions(session, variant_id)] == [
        "Bản sửa",
        "Bản đầu",
    ]


def test_stale_revision_rejected_and_text_kept(session: Session) -> None:
    product_id = make_product(session)
    page = make_page(session, "Trang A")
    link(session, product_id, page)
    detail = make_post(session, product_id, [page], body="Gốc")
    variant_id = detail.variants[0].id
    update_variant(session, variant_id, 1, "Bản A")

    error = expect("draft_conflict", lambda: update_variant(session, variant_id, 1, "Bản B"))

    assert error.details == {"current_revision": 2}
    assert posts.get(session, detail.id).variants[0].text == "Bản A"


def test_two_saves_at_once_keep_one() -> None:
    with session_scope() as session:
        product_id = make_product(session)
        page = make_page(session, "Trang A")
        link(session, product_id, page)
        detail = make_post(session, product_id, [page], body="Gốc")
        variant_id = detail.variants[0].id

    outcomes = run_together(
        lambda s: posts.save_variant(s, variant_id, variant_update(1, "Người dùng"), "user"),
        lambda s: posts.save_variant(s, variant_id, variant_update(1, "Claude"), "mcp"),
    )

    assert sorted(kind for kind, _ in outcomes) == ["error", "value"]
    error = next(payload for kind, payload in outcomes if kind == "error")
    assert error.code == "draft_conflict"
    assert error.details == {"current_revision": 2}

    with session_scope() as session:
        saved = posts.get(session, detail.id).variants[0]
        assert saved.revision == 2
        assert saved.text in ("Người dùng", "Claude")


def test_mcp_hooks_without_the_chosen_one_clear_the_choice(session: Session) -> None:
    product_id = make_product(session)
    page = make_page(session, "Trang A")
    link(session, product_id, page)
    variant_id = make_post(session, product_id, [page], body="Nội dung").variants[0].id

    chosen = update_variant(
        session,
        variant_id,
        1,
        "Nội dung",
        hooks=["Câu A", "Câu B"],
        chosen_hook="Câu A",
    )
    assert chosen.chosen_hook == "Câu A"

    dropped = update_variant(session, variant_id, 2, "Nội dung", "mcp", hooks=["Câu B"])
    assert dropped.chosen_hook is None
    assert dropped.hooks == ["Câu B"]


def test_mcp_cannot_choose_a_hook_but_keeps_the_current_one(session: Session) -> None:
    product_id = make_product(session)
    page = make_page(session, "Trang A")
    link(session, product_id, page)
    variant_id = make_post(session, product_id, [page], body="Nội dung").variants[0].id
    update_variant(
        session,
        variant_id,
        1,
        "Nội dung",
        hooks=["Câu A", "Câu B"],
        chosen_hook="Câu A",
    )

    kept = update_variant(
        session,
        variant_id,
        2,
        "Nội dung",
        "mcp",
        hooks=["Câu A", "Câu B"],
        chosen_hook="Câu B",
    )

    assert kept.chosen_hook == "Câu A"
    assert kept.revision == 2


def test_revision_history_says_who_wrote(session: Session) -> None:
    product_id = make_product(session)
    page = make_page(session, "Trang A")
    link(session, product_id, page)
    asset_id = make_asset(session, product_id)
    variant_id = make_post(session, product_id, [page], body="Người dùng viết").variants[0].id

    update_variant(session, variant_id, 1, "Claude viết", actor="mcp")
    changed = update_variant(
        session, variant_id, 2, "Claude viết", type="photo", asset_ids=[asset_id]
    )

    assert changed.revision == 3
    assert [(row.body, row.source) for row in posts.revisions(session, variant_id)] == [
        ("Claude viết", "mcp"),
        ("Người dùng viết", "user"),
    ]


def test_copy_takes_text_and_keeps_who_wrote_it(session: Session) -> None:
    product_id = make_product(session)
    first = make_page(session, "Trang A")
    second = make_page(session, "Trang B")
    link(session, product_id, first)
    link(session, product_id, second)
    asset_id = make_asset(session, product_id)
    detail = make_post(session, product_id, [first], body="Gốc")
    source_id = detail.variants[0].id
    update_variant(session, source_id, 1, "Claude sửa", "mcp", type="photo", asset_ids=[asset_id])

    copy = posts.add_variant(
        session, detail.id, VariantAdd(fanpage_id=second, copy_from=source_id), "user"
    )

    assert copy.type == "photo"
    assert copy.text == "Claude sửa"
    assert copy.revision == 1
    assert [asset.id for asset in copy.assets] == [asset_id]
    assert [(row.body, row.source) for row in posts.revisions(session, copy.id)] == [
        ("Claude sửa", "mcp")
    ]


def test_copy_from_another_post_is_not_found(session: Session) -> None:
    product_id = make_product(session)
    page = make_page(session, "Trang A")
    other_page = make_page(session, "Trang B")
    link(session, product_id, page)
    link(session, product_id, other_page)
    first = make_post(session, product_id, [page], title="Bài đầu")
    second = make_post(session, product_id, [page], title="Bài sau")

    error = expect(
        "not_found",
        lambda: posts.add_variant(
            session,
            second.id,
            VariantAdd(fanpage_id=other_page, copy_from=first.variants[0].id),
            "user",
        ),
    )
    assert error.details == {"entity": "variant", "id": first.variants[0].id}


def test_assets_must_belong_to_product_and_new_archived_ones_are_refused(
    session: Session,
) -> None:
    product_id = make_product(session)
    other_product = make_product(session, "Sản phẩm khác")
    page = make_page(session, "Trang A")
    link(session, product_id, page)
    foreign = make_asset(session, other_product)
    archived = make_asset(session, product_id, archived=True)
    kept = make_asset(session, product_id)
    variant_id = make_post(session, product_id, [page]).variants[0].id

    error = expect(
        "not_found",
        lambda: update_variant(session, variant_id, 1, "A", type="photo", asset_ids=[foreign]),
    )
    assert error.details == {"entity": "asset", "id": foreign}
    expect(
        "asset_archived",
        lambda: update_variant(session, variant_id, 1, "A", type="photo", asset_ids=[archived]),
    )

    attached = update_variant(session, variant_id, 1, "A", type="photo", asset_ids=[kept])
    assert attached.revision == 2
    same = update_variant(session, variant_id, 2, "A", type="photo", asset_ids=[kept])
    assert same.revision == 2

    session.get(Asset, kept).archived_at = utcnow()
    session.flush()
    still_saved = update_variant(session, variant_id, 2, "B", type="photo", asset_ids=[kept])
    assert still_saved.revision == 3


def test_approve_checks_in_order_and_reports_what_is_missing(session: Session) -> None:
    product_id = make_product(session)
    page = make_page(session, "Trang A")
    link(session, product_id, page)
    variant_id = make_post(session, product_id, [page], body="").variants[0].id

    error = expect("not_ready", lambda: posts.approve(session, variant_id, 1))
    assert error.details == {"missing": ["text"]}

    fanpages.archive(session, page, "user")
    expect("fanpage_archived", lambda: posts.approve(session, variant_id, 1))
    fanpages.restore(session, page, "user")

    fanpages.remove_link(session, product_id, page, "user")
    expect("fanpage_not_linked", lambda: posts.approve(session, variant_id, 1))
    link(session, product_id, page)

    update_variant(session, variant_id, 1, "Chữ", hooks=["Câu A", "Câu B"])
    error = expect("not_ready", lambda: posts.approve(session, variant_id, 2))
    assert error.details == {"missing": ["chosen_hook"]}

    image = make_asset(session, product_id)
    update_variant(
        session,
        variant_id,
        2,
        "Chữ",
        type="photo",
        hooks=["Câu A", "Câu B"],
        chosen_hook="Câu A",
        asset_ids=[image],
    )
    session.get(Asset, image).archived_at = utcnow()
    session.flush()
    expect("asset_archived", lambda: posts.approve(session, variant_id, 3))


def test_approve_twice_and_unapprove_draft_change_nothing(session: Session) -> None:
    product_id = make_product(session)
    page = make_page(session, "Trang A")
    link(session, product_id, page)
    variant_id = make_post(session, product_id, [page], body="Chữ").variants[0].id

    posts.approve(session, variant_id, 1)
    again = posts.approve(session, variant_id, 2)
    assert again.revision == 2
    assert again.status == "approved"

    posts.unapprove(session, variant_id, 2)
    unchanged = posts.unapprove(session, variant_id, 3)
    assert unchanged.revision == 3
    assert unchanged.status == "draft"

    actions = [row.action for row in activity.list_page(session).items]
    assert actions.count("variant.approve") == 1
    assert actions.count("variant.unapprove") == 1


def test_variant_still_opens_after_page_unlinked(session: Session) -> None:
    product_id = make_product(session)
    page = make_page(session, "Trang A")
    link(session, product_id, page)
    detail = make_post(session, product_id, [page], body="Chữ")
    variant_id = detail.variants[0].id

    fanpages.remove_link(session, product_id, page, "user")

    assert posts.get(session, detail.id).variants[0].text == "Chữ"
    saved = update_variant(session, variant_id, 1, "Chữ sửa")
    assert saved.revision == 2
    expect("fanpage_not_linked", lambda: posts.approve(session, variant_id, 2))
    expect(
        "fanpage_not_linked",
        lambda: posts.add_variant(session, detail.id, VariantAdd(fanpage_id=page), "user"),
    )


def test_series_position_counts_archived_posts(session: Session) -> None:
    product_id = make_product(session)
    page = make_page(session, "Trang A")
    link(session, product_id, page)
    chain = series.create(session, product_id, SeriesCreate(title="Chuỗi"), "user").id
    first = make_post(session, product_id, [page], title="Bài 1", series_id=chain).id
    make_post(session, product_id, [page], title="Bài 2", series_id=chain)
    third = make_post(session, product_id, [page], title="Bài 3", series_id=chain).id
    assert [p.position for p in posts.list_all(session, product_id, series_id=chain)] == [1, 2, 3]

    posts.archive(session, third, "user")
    fourth = make_post(session, product_id, [page], title="Bài 4", series_id=chain).id
    assert posts.get(session, fourth).position == 4

    out = posts.update(session, first, PostUpdate.model_validate({"series_id": None}), "user")
    assert out.position == 0
    back = posts.update(session, first, PostUpdate.model_validate({"series_id": chain}), "user")
    assert back.position == 5


def test_same_archived_series_is_no_change_but_a_new_one_is_refused(
    session: Session,
) -> None:
    product_id = make_product(session)
    page = make_page(session, "Trang A")
    link(session, product_id, page)
    chain = series.create(session, product_id, SeriesCreate(title="Chuỗi"), "user").id
    inside = make_post(session, product_id, [page], series_id=chain).id
    loose = make_post(session, product_id, [page], title="Bài lẻ").id
    series.archive(session, chain, "user")

    same = posts.update(session, inside, PostUpdate.model_validate({"series_id": chain}), "user")
    assert same.series_id == chain

    expect(
        "series_archived",
        lambda: posts.update(
            session, loose, PostUpdate.model_validate({"series_id": chain}), "user"
        ),
    )


def test_series_and_idea_of_another_product_are_not_found(session: Session) -> None:
    product_id = make_product(session)
    other_product = make_product(session, "Sản phẩm khác")
    foreign_series = series.create(
        session, other_product, SeriesCreate(title="Chuỗi lạ"), "user"
    ).id
    foreign_idea = ideas.create(session, other_product, IdeaCreate(content="Ý lạ"), "user").id
    page = make_page(session, "Trang A")
    link(session, product_id, page)

    expect(
        "not_found",
        lambda: make_post(session, product_id, [page], series_id=foreign_series),
    )
    expect(
        "not_found",
        lambda: make_post(session, product_id, [page], idea_id=foreign_idea),
    )


def test_archive_hides_the_post_and_blocks_edits(session: Session) -> None:
    product_id = make_product(session)
    page = make_page(session, "Trang A")
    link(session, product_id, page)
    detail = make_post(session, product_id, [page], body="Chữ")

    posts.archive(session, detail.id, "user")

    assert posts.list_all(session, product_id) == []
    assert [p.id for p in posts.list_all(session, product_id, archived=True)] == [detail.id]
    expect(
        "post_archived",
        lambda: update_variant(session, detail.variants[0].id, 1, "Sửa"),
    )
    posts.restore(session, detail.id, "user")
    assert update_variant(session, detail.variants[0].id, 1, "Sửa").revision == 2


def test_similar_compares_other_posts_and_keeps_archived(session: Session) -> None:
    product_id = make_product(session)
    page = make_page(session, "Trang A")
    second_page = make_page(session, "Trang B")
    link(session, product_id, page)
    link(session, product_id, second_page)
    text = "Nồi chiên không dầu giúp bữa cơm nhanh gọn mỗi ngày cho cả nhà"
    source = make_post(session, product_id, [page, second_page], body=text, title="Nguồn")
    same = make_post(session, product_id, [page], body=text, title="Giống")
    older = make_post(session, product_id, [page], body=text, title="Cũ")
    posts.archive(session, older.id, "user")
    make_post(session, product_id, [page], body="Nội dung hoàn toàn khác", title="Khác")

    result = post_insights.similar(session, source.variants[0].id)

    assert [(item.post_id, item.percent, item.archived) for item in result] == [
        (same.id, 100, False),
        (older.id, 100, True),
    ]
    assert result[0].variant_id == same.variants[0].id
    assert result[0].post_title == "Giống"


def test_voice_examples_pair_claude_text_with_the_approved_text(
    session: Session,
) -> None:
    product_id = make_product(session)
    page = make_page(session, "Trang A")
    link(session, product_id, page)
    first = make_post(session, product_id, [page], body="Bản Claude viết", title="Bài có Claude")
    first_id = first.variants[0].id
    update_variant(session, first_id, 1, "Claude sửa lần cuối", "mcp")
    update_variant(session, first_id, 2, "Người dùng duyệt", "user")
    posts.approve(session, first_id, 3)

    second = make_post(session, product_id, [page], body="Không có Claude", title="Bài tay")
    posts.approve(session, second.variants[0].id, 1)

    archived = make_post(session, product_id, [page], body="Đã lưu trữ", title="Cũ")
    posts.approve(session, archived.variants[0].id, 1)
    posts.archive(session, archived.id, "user")

    examples = post_insights.voice_examples(session, product_id)

    assert [(item.claude_wrote, item.user_approved) for item in examples] == [
        (None, "Không có Claude"),
        ("Claude sửa lần cuối", "Người dùng duyệt"),
    ]
    assert [
        item.post_title for item in post_insights.voice_examples(session, product_id, limit=1)
    ] == ["Bài tay"]


def test_list_and_similar_do_not_query_per_row(session: Session) -> None:
    product_id = make_product(session)
    page = make_page(session, "Trang A")
    link(session, product_id, page)
    chain = series.create(session, product_id, SeriesCreate(title="Chuỗi"), "user").id
    text = "Nồi chiên không dầu giúp bữa cơm nhanh gọn mỗi ngày cho cả nhà"
    source = make_post(session, product_id, [page], body=text, series_id=chain)
    for index in range(2):
        make_post(
            session,
            product_id,
            [page],
            body=text,
            title=f"Bài {index}",
            series_id=chain,
        )

    list_small = count_statements(lambda: posts.list_all(session, product_id))
    similar_small = count_statements(lambda: post_insights.similar(session, source.variants[0].id))
    for index in range(4):
        make_post(
            session,
            product_id,
            [page],
            body=text,
            title=f"Thêm {index}",
            series_id=chain,
        )

    assert count_statements(lambda: posts.list_all(session, product_id)) == list_small
    assert (
        count_statements(lambda: post_insights.similar(session, source.variants[0].id))
        == similar_small
    )
    assert len(post_insights.similar(session, source.variants[0].id)) == 5


def test_actions_are_logged_with_the_post_name(session: Session) -> None:
    product_id = make_product(session)
    page = make_page(session, "Trang A")
    link(session, product_id, page)
    detail = make_post(session, product_id, [page], title="Bài nhật ký")
    update_variant(session, detail.variants[0].id, 1, "Chữ")

    rows = list(reversed(activity.list_page(session).items))
    created = [row for row in rows if row.action == "post.create"]
    variant_rows = [row for row in rows if row.action == "variant.update"]
    assert created[0].entity_type == "post"
    assert created[0].details == {"name": "Bài nhật ký", "product_id": product_id}
    assert variant_rows[0].details["fanpage_name"] == "Trang A"
    assert variant_rows[0].details["fields"] == ["body"]


def test_unknown_product_and_variant_are_not_found(session: Session) -> None:
    expect("not_found", lambda: posts.list_all(session, 999999))
    expect("not_found", lambda: post_insights.voice_examples(session, 999999))
    expect("not_found", lambda: posts.revisions(session, 999999))
    expect("not_found", lambda: post_insights.similar(session, 999999))
    assert session.scalar(select(func.count(Post.id))) == 0


def test_archived_idea_or_series_and_a_second_variant_are_refused(session: Session) -> None:
    product_id = make_product(session)
    page = make_page(session, "Trang A")
    link(session, product_id, page)
    idea_id = ideas.create(session, product_id, IdeaCreate(content="Ý cũ"), "user").id
    ideas.archive(session, idea_id, "user")
    chain = series.create(session, product_id, SeriesCreate(title="Chuỗi"), "user").id
    series.archive(session, chain, "user")

    expect("idea_archived", lambda: make_post(session, product_id, [page], idea_id=idea_id))
    expect("series_archived", lambda: make_post(session, product_id, [page], series_id=chain))

    detail = make_post(session, product_id, [page])
    expect(
        "variant_exists",
        lambda: posts.add_variant(session, detail.id, VariantAdd(fanpage_id=page), "user"),
    )


def test_similar_for_post_lists_each_post_once_best_first_and_at_most_five(
    session: Session,
) -> None:
    product_id = make_product(session)
    page = make_page(session, "Trang A")
    second_page = make_page(session, "Trang B")
    link(session, product_id, page)
    link(session, product_id, second_page)
    text = "Nồi chiên không dầu giúp bữa cơm nhanh gọn mỗi ngày cho cả nhà"
    source = make_post(session, product_id, [page, second_page], body=text, title="Nguồn")
    for number in range(6):
        make_post(session, product_id, [page, second_page], body=text, title=f"Giống {number}")

    result = post_insights.similar_for_post(session, source.id)

    assert len(result) == 5
    assert len({item.post_id for item in result}) == 5
    percents = [item.percent for item in result]
    assert percents == sorted(percents, reverse=True)
