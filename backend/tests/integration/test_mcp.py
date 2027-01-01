import os
import socket
import sys
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

import anyio
import httpx
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
from sqlalchemy import func, select

from bibi.db import get_engine
from bibi.models import Product

BACKEND_DIR = Path(__file__).resolve().parents[2]
START_TIMEOUT = 30
CALL_TIMEOUT = 20

TOOL_NAMES = {
    "list_products",
    "get_product",
    "list_fanpages",
    "create_product",
    "create_fanpage",
    "link_product_fanpage",
    "propose_product_profile",
}

COMPLETE_CONTENT = {
    "summary": "Nồi chiên không dầu cho gia đình",
    "audiences": [{"description": "Bà nội trợ bận rộn"}],
    "voice": {"description": "Thân thiện, gần gũi"},
    "personality": [],
}


def _env(**overrides: str) -> dict[str, str]:
    return {**os.environ, "BIBI_DB_NAME": "bibi_test", **overrides}


def _free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


@asynccontextmanager
async def _connect(
    command: str = sys.executable,
    args: list[str] | None = None,
    env: dict[str, str] | None = None,
) -> AsyncIterator[ClientSession]:
    params = StdioServerParameters(
        command=command,
        args=args if args is not None else ["-m", "bibi.mcp_server"],
        env=env if env is not None else _env(),
        cwd=BACKEND_DIR,
    )
    async with stdio_client(params) as (read, write), ClientSession(read, write) as session:
        with anyio.fail_after(START_TIMEOUT):
            await session.initialize()
        yield session


async def _call(session: ClientSession, name: str, arguments: dict | None = None):
    with anyio.fail_after(CALL_TIMEOUT):
        return await session.call_tool(name, arguments or {})


def _text(result) -> str:
    return "".join(block.text for block in result.content if block.type == "text")


async def _create_product(session: ClientSession, name: str = "Nồi chiên") -> int:
    result = await _call(session, "create_product", {"name": name})
    assert not result.is_error, _text(result)
    return result.structured_content["id"]


async def _create_fanpage(session: ClientSession, name: str = "Fanpage A") -> int:
    result = await _call(
        session,
        "create_fanpage",
        {"name": name, "url": "https://facebook.com/fanpagea"},
    )
    assert not result.is_error, _text(result)
    return result.structured_content["id"]


def test_exact_tool_list() -> None:
    async def scenario() -> list[str]:
        async with _connect() as session:
            with anyio.fail_after(CALL_TIMEOUT):
                listed = await session.list_tools()
        return [tool.name for tool in listed.tools]

    assert sorted(anyio.run(scenario)) == sorted(TOOL_NAMES)


def test_claude_creates_product_and_draft() -> None:
    async def scenario() -> tuple[dict, dict]:
        async with _connect() as session:
            product_id = await _create_product(session)
            proposed = await _call(
                session,
                "propose_product_profile",
                {"product_id": product_id, "content": COMPLETE_CONTENT, "revision": 0},
            )
            assert not proposed.is_error, _text(proposed)
            detail = await _call(session, "get_product", {"product_id": product_id})
            assert not detail.is_error, _text(detail)
            return proposed.structured_content, detail.structured_content

    saved, detail = anyio.run(scenario)
    assert saved["status"] == "draft"
    assert saved["source"] == "mcp"
    assert detail["draft"]["status"] == "draft"
    assert detail["draft"]["source"] == "mcp"
    assert detail["active"] is None


def test_conflict_after_user_edit(api: httpx.Client) -> None:
    user_content = dict(COMPLETE_CONTENT, summary="Bản của người dùng")

    async def scenario() -> tuple[int, int]:
        async with _connect() as session:
            product_id = await _create_product(session)
            first = await _call(
                session,
                "propose_product_profile",
                {"product_id": product_id, "content": COMPLETE_CONTENT, "revision": 0},
            )
            assert not first.is_error, _text(first)
            read_revision = first.structured_content["revision"]

            saved = api.put(
                f"/api/products/{product_id}/profile/draft",
                json={"content": user_content, "revision": read_revision},
            )
            assert saved.status_code == 200, saved.text

            stale = await _call(
                session,
                "propose_product_profile",
                {
                    "product_id": product_id,
                    "content": dict(COMPLETE_CONTENT, summary="Bản của Claude"),
                    "revision": read_revision,
                },
            )
            assert stale.is_error
            text = _text(stale)
            assert "draft_conflict" in text
            assert "current_revision" in text
            return product_id, saved.json()["revision"]

    product_id, user_revision = anyio.run(scenario)
    draft = api.get(f"/api/products/{product_id}/profile").json()["draft"]
    assert draft["content"]["summary"] == "Bản của người dùng"
    assert draft["revision"] == user_revision


def test_reads_goal_per_fanpage() -> None:
    async def scenario() -> dict:
        async with _connect() as session:
            product_id = await _create_product(session)
            first = await _create_fanpage(session, "Fanpage A")
            second = await _create_fanpage(session, "Fanpage B")
            linked_a = await _call(
                session,
                "link_product_fanpage",
                {"product_id": product_id, "fanpage_id": first, "goal": "Bán hàng"},
            )
            assert not linked_a.is_error, _text(linked_a)
            linked_b = await _call(
                session,
                "link_product_fanpage",
                {
                    "product_id": product_id,
                    "fanpage_id": second,
                    "goal": "Tăng tương tác",
                    "audience": "Nữ 25-35",
                },
            )
            assert not linked_b.is_error, _text(linked_b)
            detail = await _call(session, "get_product", {"product_id": product_id})
            return detail.structured_content

    detail = anyio.run(scenario)
    goals = {item["fanpage"]["name"]: item["goal"] for item in detail["fanpages"]}
    assert goals == {"Fanpage A": "Bán hàng", "Fanpage B": "Tăng tương tác"}


def test_archived_product_hidden(api: httpx.Client) -> None:
    async def scenario() -> tuple[list[str], list[str]]:
        async with _connect() as session:
            await _create_product(session, "Sản phẩm A")
            archived_id = await _create_product(session, "Sản phẩm B")
            fanpage_id = await _create_fanpage(session)
            archived = api.post(f"/api/products/{archived_id}/archive")
            assert archived.status_code == 200

            listed = await _call(session, "list_products")
            names = [item["name"] for item in listed.structured_content["result"]]

            results = [
                await _call(session, "get_product", {"product_id": archived_id}),
                await _call(
                    session,
                    "propose_product_profile",
                    {"product_id": archived_id, "content": COMPLETE_CONTENT, "revision": 0},
                ),
                await _call(
                    session,
                    "link_product_fanpage",
                    {"product_id": archived_id, "fanpage_id": fanpage_id, "goal": "Bán hàng"},
                ),
            ]
            return names, [_text(result) for result in results]

    names, texts = anyio.run(scenario)
    assert names == ["Sản phẩm A"]
    for text in texts:
        assert "not_found" in text
        assert "product_archived" not in text


def test_archived_fanpage_hidden(api: httpx.Client) -> None:
    async def scenario() -> tuple[list[str], list[str], str]:
        async with _connect() as session:
            product_id = await _create_product(session)
            kept = await _create_fanpage(session, "Fanpage A")
            archived = await _create_fanpage(session, "Fanpage B")
            for fanpage_id in (kept, archived):
                linked = await _call(
                    session,
                    "link_product_fanpage",
                    {"product_id": product_id, "fanpage_id": fanpage_id, "goal": "Bán hàng"},
                )
                assert not linked.is_error, _text(linked)
            response = api.post(f"/api/fanpages/{archived}/archive")
            assert response.status_code == 200

            fanpages = await _call(session, "list_fanpages")
            names = [item["name"] for item in fanpages.structured_content["result"]]
            detail = await _call(session, "get_product", {"product_id": product_id})
            linked_names = [item["fanpage"]["name"] for item in detail.structured_content["fanpages"]]
            relink = await _call(
                session,
                "link_product_fanpage",
                {"product_id": product_id, "fanpage_id": archived, "goal": "Thêm lại"},
            )
            return names, linked_names, _text(relink)

    names, linked_names, relink_text = anyio.run(scenario)
    assert names == ["Fanpage A"]
    assert linked_names == ["Fanpage A"]
    assert "not_found" in relink_text


def test_existing_link_rejected() -> None:
    async def scenario() -> tuple[bool, str]:
        async with _connect() as session:
            product_id = await _create_product(session)
            fanpage_id = await _create_fanpage(session)
            first = await _call(
                session,
                "link_product_fanpage",
                {"product_id": product_id, "fanpage_id": fanpage_id, "goal": "Bán hàng"},
            )
            assert not first.is_error, _text(first)
            again = await _call(
                session,
                "link_product_fanpage",
                {"product_id": product_id, "fanpage_id": fanpage_id, "goal": "Thử lại"},
            )
            return again.is_error, _text(again)

    is_error, text = anyio.run(scenario)
    assert is_error
    assert "link_exists" in text


def test_vietnamese_and_emoji_round_trip() -> None:
    async def scenario() -> dict:
        async with _connect() as session:
            created = await _call(
                session,
                "create_product",
                {"name": "  Nồi chiên 🍳 ẩm thực  ", "description": "Mô tả 🌿 có dấu"},
            )
            assert not created.is_error, _text(created)
            return created.structured_content

    product = anyio.run(scenario)
    assert product["name"] == "Nồi chiên 🍳 ẩm thực"
    assert product["description"] == "Mô tả 🌿 có dấu"


def test_database_down_message() -> None:
    dead_port = _free_port()

    async def scenario() -> tuple[int, str]:
        async with _connect(env=_env(BIBI_DB_PORT=str(dead_port))) as session:
            with anyio.fail_after(CALL_TIMEOUT):
                listed = await session.list_tools()
            result = await _call(session, "list_products")
            assert result.is_error
            return len(listed.tools), _text(result)

    tool_count, text = anyio.run(scenario)
    assert tool_count == len(TOOL_NAMES)
    assert "database_unavailable" in text
    assert "Traceback" not in text


def test_mcp_config_command_runs(api: httpx.Client) -> None:
    config = api.get("/api/mcp-config").json()

    async def scenario() -> list[str]:
        async with _connect(command=config["command"], args=config["args"]) as session:
            with anyio.fail_after(CALL_TIMEOUT):
                listed = await session.list_tools()
        return [tool.name for tool in listed.tools]

    assert sorted(anyio.run(scenario)) == sorted(TOOL_NAMES)


def test_blank_name_names_the_field() -> None:
    async def scenario() -> object:
        async with _connect() as session:
            return await _call(session, "create_product", {"name": "  "})

    result = anyio.run(scenario)
    assert result.is_error
    text = _text(result)
    assert "validation_error" in text
    assert "name" in text
    with get_engine().connect() as connection:
        count = connection.execute(select(func.count()).select_from(Product)).scalar_one()
    assert count == 0


def test_bad_profile_content_names_the_field() -> None:
    bad_content = dict(COMPLETE_CONTENT, colors=[{"hex": "red", "role": "primary"}])

    async def scenario() -> tuple[bool, str, dict]:
        async with _connect() as session:
            product_id = await _create_product(session)
            result = await _call(
                session,
                "propose_product_profile",
                {"product_id": product_id, "content": bad_content, "revision": 0},
            )
            detail = await _call(session, "get_product", {"product_id": product_id})
            return result.is_error, _text(result), detail.structured_content

    is_error, text, detail = anyio.run(scenario)
    assert is_error
    assert "hex" in text
    assert detail["draft"] is None


def test_writes_are_logged_as_mcp(api: httpx.Client) -> None:
    async def scenario() -> None:
        async with _connect() as session:
            await _create_product(session, "Nồi chiên")

    anyio.run(scenario)
    items = api.get("/api/activity").json()["items"]
    assert any(item["actor"] == "mcp" and item["action"] == "product.create" for item in items)


def test_user_applies_what_claude_proposed(api: httpx.Client) -> None:
    async def claude_proposes() -> tuple[int, int]:
        async with _connect() as session:
            product_id = await _create_product(session)
            proposed = await _call(
                session,
                "propose_product_profile",
                {"product_id": product_id, "content": COMPLETE_CONTENT, "revision": 0},
            )
            assert not proposed.is_error, _text(proposed)
            return product_id, proposed.structured_content["revision"]

    async def claude_reads_and_proposes_again(product_id: int) -> tuple[dict, dict]:
        async with _connect() as session:
            detail = await _call(session, "get_product", {"product_id": product_id})
            again = await _call(
                session,
                "propose_product_profile",
                {
                    "product_id": product_id,
                    "content": dict(COMPLETE_CONTENT, summary="Bản thứ hai"),
                    "revision": 0,
                },
            )
            assert not again.is_error, _text(again)
            return detail.structured_content, again.structured_content

    product_id, revision = anyio.run(claude_proposes)
    applied = api.post(
        f"/api/products/{product_id}/profile/draft/apply", json={"revision": revision}
    )
    assert applied.status_code == 200, applied.text

    detail, again = anyio.run(claude_reads_and_proposes_again, product_id)
    assert detail["active"]["version"] == 1
    assert detail["draft"] is None
    assert detail["draft_revision"] == 0
    assert again["status"] == "draft"
