import json
import shutil
import socket
import time
from pathlib import Path

import httpx
from sqlalchemy import select

from bibi.db import get_engine
from bibi.models import Product

COMPLETE_CONTENT = {
    "summary": "Nồi chiên không dầu cho gia đình",
    "audiences": [{"description": "Bà nội trợ bận rộn"}],
    "voice": {"description": "Thân thiện, gần gũi"},
    "personality": [],
}


def _create_product(api: httpx.Client, name: str = "Nồi chiên") -> dict:
    response = api.post("/api/products", json={"name": name})
    assert response.status_code == 201
    return response.json()


def _create_fanpage(api: httpx.Client, name: str = "Fanpage A") -> dict:
    response = api.post(
        "/api/fanpages", json={"name": name, "url": "https://facebook.com/fanpagea"}
    )
    assert response.status_code == 201
    return response.json()


def test_health(api: httpx.Client) -> None:
    response = api.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_full_profile_flow_over_http(api: httpx.Client) -> None:
    product = _create_product(api)
    base = f"/api/products/{product['id']}/profile"

    state = api.get(base).json()
    assert state == {"draft": None, "active": None}

    saved = api.put(f"{base}/draft", json={"content": COMPLETE_CONTENT, "revision": 0})
    assert saved.status_code == 200
    assert saved.json()["status"] == "draft"

    applied = api.post(f"{base}/draft/apply", json={"revision": saved.json()["revision"]})
    assert applied.status_code == 200
    assert applied.json()["version"] == 1

    again = api.put(f"{base}/draft", json={"content": COMPLETE_CONTENT, "revision": 0})
    revision = again.json()["revision"]
    edited = dict(COMPLETE_CONTENT, summary="Bản sửa")
    edited_saved = api.put(f"{base}/draft", json={"content": edited, "revision": revision})
    assert edited_saved.status_code == 200
    applied_v2 = api.post(
        f"{base}/draft/apply", json={"revision": edited_saved.json()["revision"]}
    )
    assert applied_v2.json()["version"] == 2

    restored = api.post(f"{base}/versions/1/restore")
    assert restored.status_code == 200
    assert restored.json()["version"] == 3
    assert restored.json()["status"] == "active"
    assert restored.json()["content"]["summary"] == COMPLETE_CONTENT["summary"]

    versions = api.get(f"{base}/versions").json()
    assert [(v["version"], v["status"]) for v in versions] == [
        (3, "active"),
        (2, "old"),
        (1, "old"),
    ]

    discard_target = api.put(f"{base}/draft", json={"content": COMPLETE_CONTENT, "revision": 0})
    removed = api.delete(f"{base}/draft", params={"revision": discard_target.json()["revision"]})
    assert removed.status_code == 204
    assert api.get(base).json()["draft"] is None


def test_fanpage_and_goal_over_http(api: httpx.Client) -> None:
    fanpage = _create_fanpage(api)
    product = _create_product(api)
    link_url = f"/api/products/{product['id']}/fanpages/{fanpage['id']}"

    patched = api.patch(f"/api/fanpages/{fanpage['id']}", json={"notes": "Ghi chú"})
    assert patched.status_code == 200
    assert patched.json()["notes"] == "Ghi chú"

    created = api.put(link_url, json={"goal": "Bán hàng"})
    assert created.status_code == 200
    assert created.json()["goal"] == "Bán hàng"
    assert created.json()["fanpage"]["id"] == fanpage["id"]

    updated = api.put(link_url, json={"goal": "Tăng tương tác", "audience": "Nữ 25-35"})
    assert updated.json()["goal"] == "Tăng tương tác"
    assert updated.json()["audience"] == "Nữ 25-35"

    links = api.get(f"/api/products/{product['id']}/fanpages").json()
    assert [link["fanpage"]["id"] for link in links] == [fanpage["id"]]

    removed = api.delete(link_url)
    assert removed.status_code == 204
    assert api.get(f"/api/products/{product['id']}/fanpages").json() == []

    archived = api.post(f"/api/fanpages/{fanpage['id']}/archive")
    assert archived.json()["archived_at"] is not None
    assert api.get("/api/fanpages").json() == []
    restored = api.post(f"/api/fanpages/{fanpage['id']}/restore")
    assert restored.json()["archived_at"] is None


def test_every_error_has_common_shape(api: httpx.Client) -> None:
    product = _create_product(api)
    base = f"/api/products/{product['id']}/profile"
    saved = api.put(f"{base}/draft", json={"content": {}, "revision": 0})
    business = api.post(f"{base}/draft/apply", json={"revision": saved.json()["revision"]})
    api.post(f"/api/products/{product['id']}/archive")

    cases = {
        "not_found": (api.get("/api/products/999999"), 404, "not_found"),
        "conflict": (
            api.patch(f"/api/products/{product['id']}", json={"name": "X"}),
            409,
            "product_archived",
        ),
        "business_422": (business, 422, "profile_incomplete"),
        "validation": (api.post("/api/products", json={}), 422, "validation_error"),
    }
    for name, (response, status, code) in cases.items():
        assert response.status_code == status, name
        assert set(response.json()) == {"code", "message", "details"}, name
        assert response.json()["code"] == code, name


def test_incomplete_profile_reports_missing_parts(api: httpx.Client) -> None:
    product = _create_product(api)
    base = f"/api/products/{product['id']}/profile"
    saved = api.put(f"{base}/draft", json={"content": {}, "revision": 0})
    response = api.post(f"{base}/draft/apply", json={"revision": saved.json()["revision"]})
    assert response.status_code == 422
    body = response.json()
    assert body["code"] == "profile_incomplete"
    assert body["details"]["missing"] == ["summary", "audiences", "voice"]


def test_validation_error_names_field(api: httpx.Client) -> None:
    response = api.post("/api/products", json={})
    assert response.status_code == 422
    body = response.json()
    assert body["code"] == "validation_error"
    assert body["message"] == "Dữ liệu gửi lên không hợp lệ"
    assert body["details"]["fields"]["name"] == "Thiếu trường này"


def test_validation_message_has_no_pydantic_prefix(api: httpx.Client) -> None:
    response = api.post("/api/products", json={"name": "   "})
    assert response.status_code == 422
    fields = response.json()["details"]["fields"]
    assert fields == {"name": "Không được để trống"}


def test_malformed_json_reports_body(api: httpx.Client) -> None:
    response = api.post(
        "/api/products", content=b"{", headers={"Content-Type": "application/json"}
    )
    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"
    assert "body" in response.json()["details"]["fields"]


def test_unknown_path_and_wrong_method_use_common_shape(api: httpx.Client) -> None:
    missing = api.get("/api/khong-co")
    assert missing.status_code == 404
    assert missing.json()["code"] == "not_found"

    wrong = api.put("/api/health")
    assert wrong.status_code == 405
    assert wrong.json()["code"] == "method_not_allowed"
    assert set(wrong.json()) == {"code", "message", "details"}


def test_archived_filter(api: httpx.Client) -> None:
    _create_product(api, "Sản phẩm A")
    archived_product = _create_product(api, "Sản phẩm B")
    api.post(f"/api/products/{archived_product['id']}/archive")

    active = api.get("/api/products").json()
    assert [item["name"] for item in active] == ["Sản phẩm A"]
    archived = api.get("/api/products", params={"archived": True}).json()
    assert [item["name"] for item in archived] == ["Sản phẩm B"]


def test_mcp_config_paths(api: httpx.Client) -> None:
    body = api.get("/api/mcp-config").json()
    command, args = body["command"], body["args"]

    assert shutil.which(command) is not None
    assert args[0] == "--directory"
    backend_dir = Path(args[1])
    assert backend_dir.is_dir()
    assert (backend_dir / "bibi").is_dir()
    assert args[2:] == ["run", "python", "-m", "bibi.mcp_server"]
    assert json.loads(body["json_text"]) == {
        "mcpServers": {"bibi": {"command": command, "args": args}}
    }


def test_database_down_returns_503(start_server) -> None:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        dead_port = sock.getsockname()[1]

    with start_server({"BIBI_DB_PORT": str(dead_port)}) as base_url, httpx.Client(
        base_url=base_url, timeout=15
    ) as client:
        for path in ("/api/health", "/api/products"):
            started = time.monotonic()
            response = client.get(path)
            elapsed = time.monotonic() - started
            assert response.status_code == 503, path
            assert response.json() == {
                "code": "database_unavailable",
                "message": "Chưa kết nối được database, hãy bật lại bằng ./dev db",
                "details": None,
            }
            assert elapsed < 10, path


def test_silent_database_returns_503(start_server) -> None:
    listener = socket.socket()
    listener.bind(("127.0.0.1", 0))
    listener.listen()
    try:
        silent_port = listener.getsockname()[1]
        with start_server({"BIBI_DB_PORT": str(silent_port)}) as base_url, httpx.Client(
            base_url=base_url, timeout=15
        ) as client:
            started = time.monotonic()
            response = client.get("/api/health")
            elapsed = time.monotonic() - started
            assert response.status_code == 503
            assert response.json()["code"] == "database_unavailable"
            assert elapsed < 15
    finally:
        listener.close()


def test_lock_wait_reports_busy(api: httpx.Client) -> None:
    product = _create_product(api)
    url = f"/api/products/{product['id']}"
    with get_engine().connect() as holder:
        holder.begin()
        holder.execute(
            select(Product).where(Product.id == product["id"]).with_for_update()
        )
        busy = api.patch(url, json={"name": "Đổi tên"})
        assert busy.status_code == 503
        assert busy.json()["code"] == "database_busy"
        holder.rollback()

    done = api.patch(url, json={"name": "Đổi tên"})
    assert done.status_code == 200
    assert done.json()["name"] == "Đổi tên"
