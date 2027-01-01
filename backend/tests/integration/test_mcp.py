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
from PIL import Image
from sqlalchemy import func, select

from bibi.db import get_engine
from bibi.models import Post, Product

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
    "list_ideas",
    "create_idea",
    "list_series",
    "create_series",
    "create_post",
    "list_posts",
    "get_post",
    "update_draft",
    "get_voice_examples",
    "list_assets",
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


async def _linked_fanpage(session: ClientSession, product_id: int, name: str) -> int:
    fanpage_id = await _create_fanpage(session, name)
    linked = await _call(
        session,
        "link_product_fanpage",
        {"product_id": product_id, "fanpage_id": fanpage_id, "goal": "Bán hàng"},
    )
    assert not linked.is_error, _text(linked)
    return fanpage_id


def test_ten_post_series_with_two_fanpages_reaches_the_user(api: httpx.Client) -> None:
    async def scenario() -> tuple[int, int, list[dict]]:
        async with _connect() as session:
            product_id = await _create_product(session)
            fanpage_a = await _linked_fanpage(session, product_id, "Fanpage A")
            fanpage_b = await _linked_fanpage(session, product_id, "Fanpage B")
            created = await _call(
                session,
                "create_series",
                {"product_id": product_id, "title": "Mười bài nồi chiên"},
            )
            assert not created.is_error, _text(created)
            series_id = created.structured_content["id"]
            for number in range(1, 11):
                result = await _call(
                    session,
                    "create_post",
                    {
                        "product_id": product_id,
                        "title": f"Bài {number}",
                        "series_id": series_id,
                        "variants": [
                            {
                                "fanpage_id": fanpage_a,
                                "type": "text",
                                "body": f"Bài số {number} cho trang A, lời kêu gọi riêng {number}",
                                "hooks": [f"Mở đầu A {number}"],
                            },
                            {
                                "fanpage_id": fanpage_b,
                                "type": "text",
                                "body": f"Bài số {number} cho trang B, giọng trẻ hơn {number}",
                            },
                        ],
                    },
                )
                assert not result.is_error, _text(result)
            listed = await _call(
                session, "list_posts", {"product_id": product_id, "series_id": series_id}
            )
            assert not listed.is_error, _text(listed)
            return product_id, series_id, listed.structured_content["result"]

    product_id, series_id, posts = anyio.run(scenario)
    assert [post["position"] for post in posts] == list(range(1, 11))
    assert all(len(post["variants"]) == 2 for post in posts)

    over_http = api.get(f"/api/products/{product_id}/posts", params={"series_id": series_id})
    assert over_http.status_code == 200
    shown = over_http.json()
    assert [post["position"] for post in shown] == list(range(1, 11))
    assert all(post["source"] == "mcp" for post in shown)
    assert {variant["fanpage_name"] for post in shown for variant in post["variants"]} == {
        "Fanpage A",
        "Fanpage B",
    }
    variant_id = shown[0]["variants"][0]["id"]
    revisions = api.get(f"/api/variants/{variant_id}/revisions").json()
    assert {row["source"] for row in revisions} == {"mcp"}


def test_claude_cannot_change_approved_variant(api: httpx.Client) -> None:
    async def claude_writes() -> tuple[int, int]:
        async with _connect() as session:
            product_id = await _create_product(session)
            fanpage_id = await _linked_fanpage(session, product_id, "Fanpage A")
            created = await _call(
                session,
                "create_post",
                {
                    "product_id": product_id,
                    "title": "Bài duyệt",
                    "variants": [{"fanpage_id": fanpage_id, "body": "Bản Claude viết"}],
                },
            )
            assert not created.is_error, _text(created)
            post = created.structured_content["post"]
            return post["id"], post["variants"][0]["id"]

    async def claude_edits_after_approval(variant_id: int) -> tuple[bool, str]:
        async with _connect() as session:
            result = await _call(
                session,
                "update_draft",
                {"variant_id": variant_id, "revision": 1, "body": "Claude sửa tiếp"},
            )
            return result.is_error, _text(result)

    post_id, variant_id = anyio.run(claude_writes)
    approved = api.post(f"/api/variants/{variant_id}/approve", json={"revision": 1})
    assert approved.status_code == 200, approved.text

    is_error, text = anyio.run(claude_edits_after_approval, variant_id)
    assert is_error
    assert "post_approved" in text
    shown = api.get(f"/api/posts/{post_id}").json()
    assert shown["variants"][0]["text"] == "Bản Claude viết"


def test_update_draft_keeps_unsent_fields_and_refuses_stale_revision() -> None:
    async def scenario() -> dict:
        async with _connect() as session:
            product_id = await _create_product(session)
            fanpage_id = await _linked_fanpage(session, product_id, "Fanpage A")
            created = await _call(
                session,
                "create_post",
                {
                    "product_id": product_id,
                    "title": "Bài có hai câu mở đầu",
                    "variants": [
                        {
                            "fanpage_id": fanpage_id,
                            "body": "Nội dung gốc",
                            "hooks": ["Câu một", "Câu hai"],
                        }
                    ],
                },
            )
            assert not created.is_error, _text(created)
            variant_id = created.structured_content["post"]["variants"][0]["id"]

            partial = await _call(
                session,
                "update_draft",
                {"variant_id": variant_id, "revision": 1, "hooks": ["Câu một"]},
            )
            assert not partial.is_error, _text(partial)
            stale = await _call(
                session,
                "update_draft",
                {"variant_id": variant_id, "revision": 1, "body": "Bản cũ"},
            )
            fresh = await _call(
                session,
                "update_draft",
                {"variant_id": variant_id, "revision": 2, "body": "Bản mới"},
            )
            assert not fresh.is_error, _text(fresh)
            return {
                "partial": partial.structured_content,
                "stale": (stale.is_error, _text(stale)),
                "fresh": fresh.structured_content,
            }

    result = anyio.run(scenario)
    partial = result["partial"]["variant"]
    assert partial["body"] == "Nội dung gốc"
    assert partial["hooks"] == ["Câu một"]
    assert partial["revision"] == 2
    is_error, text = result["stale"]
    assert is_error
    assert "draft_conflict" in text
    assert "current_revision" in text
    fresh = result["fresh"]["variant"]
    assert fresh["body"] == "Bản mới"
    assert fresh["hooks"] == ["Câu một"]
    assert fresh["revision"] == 3
    assert result["fresh"]["similar"] == []


def test_bad_post_input_names_the_field_and_saves_nothing() -> None:
    async def scenario() -> tuple[str, str, str]:
        async with _connect() as session:
            product_id = await _create_product(session)
            fanpage_id = await _linked_fanpage(session, product_id, "Fanpage A")
            unlinked = await _create_fanpage(session, "Chưa gắn")
            bad_id = await _call(
                session,
                "create_post",
                {
                    "product_id": product_id,
                    "title": "Bài",
                    "variants": [{"fanpage_id": 0, "body": "x"}],
                },
            )
            twice = await _call(
                session,
                "create_post",
                {
                    "product_id": product_id,
                    "title": "Bài",
                    "variants": [
                        {"fanpage_id": fanpage_id, "body": "x"},
                        {"fanpage_id": fanpage_id, "body": "y"},
                    ],
                },
            )
            not_linked = await _call(
                session,
                "create_post",
                {
                    "product_id": product_id,
                    "title": "Bài",
                    "variants": [{"fanpage_id": unlinked, "body": "x"}],
                },
            )
            assert bad_id.is_error and twice.is_error and not_linked.is_error
            return _text(bad_id), _text(twice), _text(not_linked)

    bad_text, twice_text, unlinked_text = anyio.run(scenario)
    assert "variants.0.fanpage_id" in bad_text
    assert "Mỗi fanpage chỉ có một bản trong bài" in twice_text
    assert "fanpage_not_linked" in unlinked_text
    with get_engine().connect() as connection:
        count = connection.execute(select(func.count()).select_from(Post)).scalar_one()
    assert count == 0


def test_archived_items_are_not_found_in_every_tool(api: httpx.Client, tmp_path: Path) -> None:
    image = tmp_path / "bìa.jpg"
    Image.new("RGB", (64, 64), (200, 30, 30)).save(image, "JPEG")

    async def build() -> dict:
        async with _connect() as session:
            product_id = await _create_product(session)
            fanpage_id = await _linked_fanpage(session, product_id, "Fanpage A")
            retired = await _linked_fanpage(session, product_id, "Fanpage cũ")
            series = await _call(
                session, "create_series", {"product_id": product_id, "title": "Chuỗi"}
            )
            idea = await _call(
                session, "create_idea", {"product_id": product_id, "content": "Ý tưởng"}
            )
            post = await _call(
                session,
                "create_post",
                {
                    "product_id": product_id,
                    "title": "Bài đã có",
                    "variants": [{"fanpage_id": fanpage_id, "body": "Bài đã có"}],
                },
            )
            assert not (series.is_error or idea.is_error or post.is_error), _text(post)
            return {
                "product_id": product_id,
                "fanpage_id": fanpage_id,
                "retired": retired,
                "series_id": series.structured_content["id"],
                "idea_id": idea.structured_content["id"],
                "post": post.structured_content["post"],
            }

    ids = anyio.run(build)
    with image.open("rb") as stream:
        uploaded = api.post(
            f"/api/products/{ids['product_id']}/assets", files={"file": (image.name, stream)}
        )
    assert uploaded.status_code == 201, uploaded.text
    asset_id = uploaded.json()["id"]
    product_id = ids["product_id"]
    post_id = ids["post"]["id"]
    variant_id = ids["post"]["variants"][0]["id"]

    for path in (
        f"/api/series/{ids['series_id']}/archive",
        f"/api/ideas/{ids['idea_id']}/archive",
        f"/api/assets/{asset_id}/archive",
        f"/api/fanpages/{ids['retired']}/archive",
    ):
        assert api.post(path).status_code == 200, path

    async def refused_while_archived() -> list[str]:
        async with _connect() as session:
            results = [
                await _call(
                    session,
                    "create_post",
                    {
                        "product_id": product_id,
                        "title": "Bài",
                        "series_id": ids["series_id"],
                        "variants": [],
                    },
                ),
                await _call(
                    session,
                    "create_post",
                    {
                        "product_id": product_id,
                        "title": "Bài",
                        "idea_id": ids["idea_id"],
                        "variants": [],
                    },
                ),
                await _call(
                    session,
                    "create_post",
                    {
                        "product_id": product_id,
                        "title": "Bài",
                        "variants": [
                            {"fanpage_id": ids["retired"], "body": "x", "asset_ids": []}
                        ],
                    },
                ),
                await _call(
                    session,
                    "create_post",
                    {
                        "product_id": product_id,
                        "title": "Bài",
                        "variants": [
                            {
                                "fanpage_id": ids["fanpage_id"],
                                "body": "x",
                                "asset_ids": [asset_id],
                            }
                        ],
                    },
                ),
                await _call(session, "list_series", {"product_id": product_id}),
                await _call(
                    session, "list_posts", {"product_id": product_id, "series_id": ids["series_id"]}
                ),
                await _call(session, "list_assets", {"product_id": product_id}),
            ]
            assets = results[-1].structured_content["result"]
            assert assets == []
            series_listed = results[-3].structured_content["result"]
            assert series_listed == []
            return [_text(result) for result in results[:4]] + [_text(results[5])]

    texts = anyio.run(refused_while_archived)
    for text in texts:
        assert "not_found" in text
        assert "_archived" not in text

    assert api.post(f"/api/posts/{post_id}/archive").status_code == 200

    async def refused_after_post_archive() -> tuple[str, str, list[dict]]:
        async with _connect() as session:
            fetched = await _call(session, "get_post", {"post_id": post_id})
            edited = await _call(
                session,
                "update_draft",
                {"variant_id": variant_id, "revision": 1, "body": "Sửa"},
            )
            listed = await _call(session, "list_posts", {"product_id": product_id})
            return _text(fetched), _text(edited), listed.structured_content["result"]

    fetched_text, edited_text, listed_posts = anyio.run(refused_after_post_archive)
    assert "not_found" in fetched_text
    assert "not_found" in edited_text
    assert listed_posts == []

    assert api.post(f"/api/products/{product_id}/archive").status_code == 200

    async def refused_after_product_archive() -> list[str]:
        async with _connect() as session:
            return [
                _text(await _call(session, "get_post", {"post_id": post_id})),
                _text(await _call(session, "list_posts", {"product_id": product_id})),
                _text(await _call(session, "list_ideas", {"product_id": product_id})),
                _text(await _call(session, "list_series", {"product_id": product_id})),
                _text(await _call(session, "list_assets", {"product_id": product_id})),
                _text(
                    await _call(session, "get_voice_examples", {"product_id": product_id})
                ),
                _text(
                    await _call(
                        session,
                        "create_idea",
                        {"product_id": product_id, "content": "Ý tưởng mới"},
                    )
                ),
            ]

    for text in anyio.run(refused_after_product_archive):
        assert "not_found" in text
        assert "product_archived" not in text


def test_voice_examples_show_what_the_user_approved(api: httpx.Client) -> None:
    async def claude_writes() -> tuple[int, int, int]:
        async with _connect() as session:
            product_id = await _create_product(session)
            fanpage_id = await _linked_fanpage(session, product_id, "Fanpage A")
            created = await _call(
                session,
                "create_post",
                {
                    "product_id": product_id,
                    "title": "Bài mẫu",
                    "variants": [{"fanpage_id": fanpage_id, "body": "Bản Claude viết"}],
                },
            )
            assert not created.is_error, _text(created)
            post = created.structured_content["post"]
            return product_id, fanpage_id, post["variants"][0]["id"]

    async def claude_reads(product_id: int, fanpage_id: int) -> list[dict]:
        async with _connect() as session:
            result = await _call(
                session,
                "get_voice_examples",
                {"product_id": product_id, "fanpage_id": fanpage_id},
            )
            assert not result.is_error, _text(result)
            return result.structured_content["result"]

    product_id, fanpage_id, variant_id = anyio.run(claude_writes)
    before = anyio.run(claude_reads, product_id, fanpage_id)
    assert before == []

    edited = api.put(
        f"/api/variants/{variant_id}",
        json={
            "revision": 1,
            "type": "text",
            "body": "Bản người dùng sửa",
            "hooks": [],
            "asset_ids": [],
        },
    )
    assert edited.status_code == 200, edited.text
    assert api.post(f"/api/variants/{variant_id}/approve", json={"revision": 2}).status_code == 200

    examples = anyio.run(claude_reads, product_id, fanpage_id)
    assert len(examples) == 1
    assert examples[0]["user_approved"] == "Bản người dùng sửa"
    assert examples[0]["claude_wrote"] == "Bản Claude viết"


def _resolved(schema: dict, node: dict) -> dict:
    while "$ref" in node:
        node = schema["$defs"][node["$ref"].rsplit("/", 1)[-1]]
    return node


def test_create_post_schema_names_each_variant_field() -> None:
    async def scenario() -> dict:
        async with _connect() as session:
            with anyio.fail_after(CALL_TIMEOUT):
                listed = await session.list_tools()
        return next(tool.input_schema for tool in listed.tools if tool.name == "create_post")

    schema = anyio.run(scenario)
    items = _resolved(schema, schema["properties"]["variants"])["items"]
    variant = _resolved(schema, items)
    assert set(variant["properties"]) == {"fanpage_id", "type", "body", "hooks", "asset_ids"}
    assert set(_resolved(schema, variant["properties"]["type"])["enum"]) == {
        "text",
        "photo",
        "video",
        "reel",
    }
    assert variant["required"] == ["fanpage_id"]


def test_attached_asset_archived_later_can_be_resent_but_not_added(
    api: httpx.Client, tmp_path: Path
) -> None:
    def upload(product_id: int, name: str) -> int:
        path = tmp_path / name
        Image.new("RGB", (64, 64), (10, 120, 200)).save(path, "JPEG")
        with path.open("rb") as stream:
            response = api.post(
                f"/api/products/{product_id}/assets", files={"file": (name, stream)}
            )
        assert response.status_code == 201, response.text
        return response.json()["id"]

    async def setup() -> tuple[int, int]:
        async with _connect() as session:
            product_id = await _create_product(session)
            fanpage_id = await _linked_fanpage(session, product_id, "Fanpage A")
            return product_id, fanpage_id

    async def create_draft(product_id: int, fanpage_id: int, asset_ids: list[int]) -> int:
        async with _connect() as session:
            created = await _call(
                session,
                "create_post",
                {
                    "product_id": product_id,
                    "title": "Bài có ảnh",
                    "variants": [
                        {"fanpage_id": fanpage_id, "body": "Bản đầu", "asset_ids": asset_ids}
                    ],
                },
            )
            assert not created.is_error, _text(created)
            return created.structured_content["post"]["variants"][0]["id"]

    async def update(variant_id: int, revision: int, body: str, asset_ids: list[int]):
        async with _connect() as session:
            return await _call(
                session,
                "update_draft",
                {
                    "variant_id": variant_id,
                    "revision": revision,
                    "body": body,
                    "asset_ids": asset_ids,
                },
            )

    product_id, fanpage_id = anyio.run(setup)
    first = upload(product_id, "một.jpg")
    second = upload(product_id, "hai.jpg")
    third = upload(product_id, "ba.jpg")
    variant_id = anyio.run(create_draft, product_id, fanpage_id, [first, second])

    archived = api.post(f"/api/assets/{first}/archive")
    assert archived.status_code == 200

    reordered = anyio.run(update, variant_id, 1, "Bản hai", [second, first])
    assert not reordered.is_error, _text(reordered)
    assert [asset["id"] for asset in reordered.structured_content["variant"]["assets"]] == [
        second,
        first,
    ]

    assert api.post(f"/api/assets/{third}/archive").status_code == 200
    added = anyio.run(update, variant_id, 2, "Bản ba", [second, first, third])
    assert added.is_error
    assert "not_found" in _text(added)
    assert "asset" in _text(added)

    resent = anyio.run(update, variant_id, 2, "Bản bốn", [second, first])
    assert not resent.is_error, _text(resent)
    assert resent.structured_content["variant"]["body"] == "Bản bốn"


def test_similar_lists_each_post_once_best_first_and_at_most_five(api: httpx.Client) -> None:
    text = "Nồi chiên không dầu giúp bữa cơm nhanh gọn mỗi ngày cho cả nhà"

    async def scenario() -> tuple[int, list[dict], list[dict]]:
        async with _connect() as session:
            product_id = await _create_product(session)
            page_a = await _linked_fanpage(session, product_id, "Fanpage A")
            page_b = await _linked_fanpage(session, product_id, "Fanpage B")
            variants = [
                {"fanpage_id": page_a, "body": text},
                {"fanpage_id": page_b, "body": text},
            ]
            first = await _call(
                session,
                "create_post",
                {"product_id": product_id, "title": "Bài gốc", "variants": variants},
            )
            assert not first.is_error, _text(first)
            second = await _call(
                session,
                "create_post",
                {"product_id": product_id, "title": "Bài hai", "variants": variants},
            )
            assert not second.is_error, _text(second)
            for number in range(3, 9):
                await _call(
                    session,
                    "create_post",
                    {"product_id": product_id, "title": f"Bài {number}", "variants": variants},
                )
            last = await _call(
                session,
                "create_post",
                {"product_id": product_id, "title": "Bài cuối", "variants": variants},
            )
            assert not last.is_error, _text(last)
            return (
                product_id,
                second.structured_content["similar"],
                last.structured_content["similar"],
            )

    _, second_similar, last_similar = anyio.run(scenario)
    assert len(second_similar) == 1
    assert second_similar[0]["percent"] == 100
    post_ids = [item["post_id"] for item in last_similar]
    assert len(post_ids) == len(set(post_ids)) == 5
    percents = [item["percent"] for item in last_similar]
    assert percents == sorted(percents, reverse=True)


def test_post_without_variants_is_saved_and_reports_no_similar() -> None:
    text = "Nồi chiên không dầu giúp bữa cơm nhanh gọn mỗi ngày cho cả nhà"

    async def scenario() -> tuple[dict, dict]:
        async with _connect() as session:
            product_id = await _create_product(session)
            page = await _linked_fanpage(session, product_id, "Fanpage A")
            seeded = await _call(
                session,
                "create_post",
                {
                    "product_id": product_id,
                    "title": "Bài có chữ",
                    "variants": [{"fanpage_id": page, "body": text}],
                },
            )
            assert not seeded.is_error, _text(seeded)
            empty = await _call(
                session,
                "create_post",
                {"product_id": product_id, "title": "Bài trống", "variants": []},
            )
            if empty.is_error:
                return seeded.structured_content, {"error": _text(empty)}
            return seeded.structured_content, empty.structured_content

    _, empty = anyio.run(scenario)
    assert "error" not in empty, empty.get("error")
    assert empty["post"]["title"] == "Bài trống"
    assert empty["post"]["variants"] == []
    assert empty["similar"] == []
