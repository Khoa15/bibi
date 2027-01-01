import httpx

from bibi.config import get_settings


def test_unknown_host_rejected(api: httpx.Client) -> None:
    for path in ("/api/products", "/docs"):
        response = api.get(path, headers={"Host": "evil.example"})
        assert response.status_code == 403, path
        assert response.json() == {
            "code": "forbidden_host",
            "message": "Địa chỉ truy cập không được phép",
            "details": None,
        }


def test_foreign_origin_rejected(api: httpx.Client) -> None:
    response = api.post(
        "/api/products",
        json={"name": "Không được tạo"},
        headers={"Origin": "https://evil.example"},
    )
    assert response.status_code == 403
    assert response.json() == {
        "code": "forbidden_origin",
        "message": "Trang web này không được phép gọi Bibi",
        "details": None,
    }
    assert api.get("/api/products").json() == []


def test_null_origin_rejected(api: httpx.Client) -> None:
    response = api.get("/api/products", headers={"Origin": "null"})
    assert response.status_code == 403
    assert response.json()["code"] == "forbidden_origin"


def test_own_origins_allowed(api: httpx.Client) -> None:
    web_port = get_settings().web_port
    api_port = api.base_url.port
    origins = [
        f"http://127.0.0.1:{web_port}",
        f"http://localhost:{web_port}",
        f"http://127.0.0.1:{api_port}",
        f"http://localhost:{api_port}",
    ]
    for origin in origins:
        response = api.get("/api/products", headers={"Origin": origin})
        assert response.status_code == 200, origin
