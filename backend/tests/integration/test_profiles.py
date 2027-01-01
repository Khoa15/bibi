import threading
from collections.abc import Callable
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

from bibi.db import get_engine, session_scope
from bibi.errors import AppError
from bibi.schemas import Audience, ProductCreate, ProfileContent, Voice
from bibi.services import activity, products, profiles


def complete(summary: str = "Bán đồ gia dụng") -> ProfileContent:
    return ProfileContent(
        summary=summary,
        audiences=[Audience(description="Nội trợ 30-45 tuổi")],
        voice=Voice(description="Thân thiện"),
    )


def make_product(session: Session) -> int:
    return products.create(session, ProductCreate(name="Nồi chiên"), "user").id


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


def test_first_draft_needs_revision_0(session: Session) -> None:
    product_id = make_product(session)
    with pytest.raises(AppError) as info:
        profiles.save_draft(session, product_id, complete(), 1, "user")
    assert info.value.code == "draft_conflict"
    assert info.value.details == {"current_revision": 0}


def test_stale_revision_does_not_overwrite(session: Session) -> None:
    product_id = make_product(session)
    first = profiles.save_draft(session, product_id, complete("Bản A"), 0, "user")
    assert first.revision == 1

    with pytest.raises(AppError) as info:
        profiles.save_draft(session, product_id, complete("Bản B"), 0, "mcp")
    assert info.value.code == "draft_conflict"
    assert info.value.details == {"current_revision": 1}

    state = profiles.state(session, product_id)
    assert state.draft is not None
    assert state.draft.content.summary == "Bản A"
    assert state.draft.revision == 1


def test_revision_not_reused_after_discard(session: Session) -> None:
    product_id = make_product(session)
    profiles.save_draft(session, product_id, complete("Bản 1"), 0, "user")
    profiles.discard_draft(session, product_id, 1, "user")

    second = profiles.save_draft(session, product_id, complete("Bản 2"), 0, "user")
    assert second.revision == 2

    with pytest.raises(AppError) as info:
        profiles.save_draft(session, product_id, complete("Bản 3"), 1, "user")
    assert info.value.code == "draft_conflict"
    assert info.value.details == {"current_revision": 2}


def test_discard_without_draft_is_no_draft(session: Session) -> None:
    product_id = make_product(session)
    with pytest.raises(AppError) as info:
        profiles.discard_draft(session, product_id, 0, "user")
    assert info.value.code == "no_draft"


def test_apply_stale_revision_rejected(session: Session) -> None:
    product_id = make_product(session)
    profiles.save_draft(session, product_id, complete(), 0, "user")
    with pytest.raises(AppError) as info:
        profiles.apply_draft(session, product_id, 7, "user")
    assert info.value.code == "draft_conflict"
    assert info.value.details == {"current_revision": 1}


def test_apply_incomplete(session: Session) -> None:
    product_id = make_product(session)
    profiles.save_draft(session, product_id, ProfileContent(), 0, "user")
    with pytest.raises(AppError) as info:
        profiles.apply_draft(session, product_id, 1, "user")
    assert info.value.code == "profile_incomplete"
    assert info.value.status == 422
    assert info.value.details == {"missing": ["summary", "audiences", "voice"]}


def test_apply_twice_keeps_history(session: Session) -> None:
    product_id = make_product(session)
    profiles.save_draft(session, product_id, complete("Bản 1"), 0, "user")
    first = profiles.apply_draft(session, product_id, 1, "user")
    assert first.version == 1
    assert first.status == "active"
    assert first.applied_at is not None

    profiles.save_draft(session, product_id, complete("Bản 2"), 0, "user")
    second = profiles.apply_draft(session, product_id, 2, "user")
    assert second.version == 2

    history = profiles.versions(session, product_id)
    assert [(item.version, item.status) for item in history] == [(2, "active"), (1, "old")]
    state = profiles.state(session, product_id)
    assert state.draft is None
    assert state.active is not None and state.active.version == 2


def test_restore_creates_new_version_and_keeps_draft(session: Session) -> None:
    product_id = make_product(session)
    profiles.save_draft(session, product_id, complete("Bản 1"), 0, "user")
    profiles.apply_draft(session, product_id, 1, "user")
    profiles.save_draft(session, product_id, complete("Bản 2"), 0, "user")
    profiles.apply_draft(session, product_id, 2, "user")
    profiles.save_draft(session, product_id, complete("Nháp đang sửa"), 0, "user")

    restored = profiles.restore_version(session, product_id, 1, "mcp")
    assert restored.version == 3
    assert restored.status == "active"
    assert restored.source == "user"
    assert restored.revision == 1
    assert restored.content.summary == "Bản 1"

    state = profiles.state(session, product_id)
    assert state.active is not None and state.active.version == 3
    assert state.draft is not None
    assert state.draft.revision == 3
    assert state.draft.content.summary == "Nháp đang sửa"

    history = profiles.versions(session, product_id)
    assert [(item.version, item.status) for item in history] == [
        (3, "active"),
        (2, "old"),
        (1, "old"),
    ]


def test_restore_active_rejected(session: Session) -> None:
    product_id = make_product(session)
    profiles.save_draft(session, product_id, complete(), 0, "user")
    profiles.apply_draft(session, product_id, 1, "user")

    with pytest.raises(AppError) as info:
        profiles.restore_version(session, product_id, 1, "user")
    assert info.value.code == "already_active"
    assert info.value.status == 409


def test_restore_unknown_version_not_found(session: Session) -> None:
    product_id = make_product(session)
    with pytest.raises(AppError) as info:
        profiles.restore_version(session, product_id, 999, "user")
    assert info.value.code == "not_found"
    assert info.value.details == {"entity": "version", "id": 999}


def test_two_threads_saving_first_draft() -> None:
    with session_scope() as session:
        product_id = make_product(session)

    outcomes = run_together(
        lambda session: profiles.save_draft(session, product_id, complete("Bản A"), 0, "user"),
        lambda session: profiles.save_draft(session, product_id, complete("Bản B"), 0, "mcp"),
    )
    assert sorted(kind for kind, _ in outcomes) == ["error", "value"]
    error = next(payload for kind, payload in outcomes if kind == "error")
    assert error.code == "draft_conflict"
    assert error.details == {"current_revision": 1}

    with session_scope() as session:
        state = profiles.state(session, product_id)
        assert state.draft is not None
        assert state.draft.revision == 1


def test_two_threads_applying() -> None:
    with session_scope() as session:
        product_id = make_product(session)
        profiles.save_draft(session, product_id, complete(), 0, "user")

    outcomes = run_together(
        lambda session: profiles.apply_draft(session, product_id, 1, "user"),
        lambda session: profiles.apply_draft(session, product_id, 1, "mcp"),
    )
    assert sorted(kind for kind, _ in outcomes) == ["error", "value"]
    error = next(payload for kind, payload in outcomes if kind == "error")
    assert error.code == "no_draft"

    with session_scope() as session:
        history = profiles.versions(session, product_id)
        assert [(item.version, item.status) for item in history] == [(1, "active")]


def test_writing_one_product_does_not_block_another() -> None:
    with session_scope() as setup:
        older = make_product(setup)
        newer = make_product(setup)

    writer = Session(get_engine())
    other = Session(get_engine())
    try:
        profiles.save_draft(writer, newer, complete(), 0, "user")
        other.execute(text("SET SESSION innodb_lock_wait_timeout = 1"))
        profiles.save_draft(other, older, complete(), 0, "mcp")
    finally:
        writer.rollback()
        writer.close()
        other.rollback()
        other.execute(text("SET SESSION innodb_lock_wait_timeout = 3"))
        other.close()


def test_restored_version_keeps_its_source_and_restore_logs_actor(session: Session) -> None:
    product_id = make_product(session)
    profiles.save_draft(session, product_id, complete("Claude viết"), 0, "mcp")
    profiles.apply_draft(session, product_id, 1, "user")
    second_draft = profiles.save_draft(session, product_id, complete("Bạn viết"), 0, "user")
    profiles.apply_draft(session, product_id, second_draft.revision, "user")

    restored = profiles.restore_version(session, product_id, 1, "user")
    assert restored.version == 3
    assert restored.source == "mcp"

    latest = activity.list_page(session, limit=1).items[0]
    assert (latest.action, latest.actor) == ("profile.restore", "user")
