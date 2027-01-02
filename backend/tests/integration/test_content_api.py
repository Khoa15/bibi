import subprocess
from pathlib import Path

import httpx
import pytest
from PIL import Image
from sqlalchemy import select

from bibi.config import get_settings
from bibi.db import get_engine
from bibi.models import Asset

LINK_GOAL = "Bán hàng"
SHARED_TEXT = "Nồi chiên không dầu giúp bữa cơm gia đình nhanh hơn mỗi ngày"


@pytest.fixture(scope="module")
def media(tmp_path_factory: pytest.TempPathFactory) -> dict[str, Path]:
    folder = tmp_path_factory.mktemp("content-api-media")
    still = folder / "bìa.jpg"
    Image.new("RGB", (320, 240), (30, 120, 200)).save(still, "JPEG")
    clip = folder / "clip.mp4"
    subprocess.run(
        [
            "ffmpeg", "-v", "error", "-y",
            "-f", "lavfi", "-i", "testsrc=size=320x240:rate=10",
            "-t", "1", "-pix_fmt", "yuv420p", str(clip),
        ],
        check=True,
        stdin=subprocess.DEVNULL,
        timeout=60,
    )
    disguised = folder / "chữ.jpg"
    disguised.write_text("Đây là chữ, không phải ảnh")
    return {"still": still, "clip": clip, "disguised": disguised}


def _product(api: httpx.Client, name: str = "Nồi chiên") -> int:
    response = api.post("/api/products", json={"name": name})
    assert response.status_code == 201, response.text
    return response.json()["id"]


def _fanpage(api: httpx.Client, name: str) -> int:
    response = api.post("/api/fanpages", json={"name": name, "url": "https://facebook.com/page"})
    assert response.status_code == 201, response.text
    return response.json()["id"]


def _link(api: httpx.Client, product_id: int, fanpage_id: int) -> None:
    response = api.put(
        f"/api/products/{product_id}/fanpages/{fanpage_id}", json={"goal": LINK_GOAL}
    )
    assert response.status_code == 200, response.text


def _post(api: httpx.Client, product_id: int, variants: list[dict], **extra: object) -> dict:
    response = api.post(
        f"/api/products/{product_id}/posts",
        json={"title": "Bài thử", "variants": variants, **extra},
    )
    assert response.status_code == 201, response.text
    return response.json()


def _upload(api: httpx.Client, product_id: int, path: Path, name: str | None = None) -> httpx.Response:
    with path.open("rb") as stream:
        return api.post(
            f"/api/products/{product_id}/assets", files={"file": (name or path.name, stream)}
        )


def _error(response: httpx.Response, status: int, code: str) -> dict:
    assert response.status_code == status, response.text
    body = response.json()
    assert set(body) == {"code", "message", "details"}
    assert body["code"] == code
    return body


def _file_path(id: int) -> str:
    with get_engine().connect() as connection:
        return connection.execute(select(Asset.file_path).where(Asset.id == id)).scalar_one()


def test_idea_lifecycle_over_http(api: httpx.Client) -> None:
    product_id = _product(api)
    created = api.post(
        f"/api/products/{product_id}/ideas",
        json={"content": "Mẹo chiên gà giòn", "url": "https://example.com/meo"},
    )
    assert created.status_code == 201, created.text
    idea = created.json()
    assert idea["source"] == "user"
    assert idea["archived_at"] is None

    renamed = api.patch(f"/api/ideas/{idea['id']}", json={"content": "Mẹo chiên cá giòn"})
    assert renamed.status_code == 200
    assert renamed.json()["content"] == "Mẹo chiên cá giòn"

    archived = api.post(f"/api/ideas/{idea['id']}/archive")
    assert archived.status_code == 200
    assert archived.json()["archived_at"].endswith("Z")
    assert api.get(f"/api/products/{product_id}/ideas").json() == []
    listed_archived = api.get(f"/api/products/{product_id}/ideas", params={"archived": True})
    assert [item["id"] for item in listed_archived.json()] == [idea["id"]]

    _error(api.patch(f"/api/ideas/{idea['id']}", json={"content": "x"}), 409, "idea_archived")
    _error(api.patch("/api/ideas/999999", json={"content": "x"}), 404, "not_found")

    restored = api.post(f"/api/ideas/{idea['id']}/restore")
    assert restored.status_code == 200
    assert restored.json()["archived_at"] is None


def test_archived_product_refuses_new_ideas(api: httpx.Client) -> None:
    product_id = _product(api)
    assert api.post(f"/api/products/{product_id}/archive").status_code == 200
    _error(
        api.post(f"/api/products/{product_id}/ideas", json={"content": "Ý tưởng"}),
        409,
        "product_archived",
    )


def test_series_order_and_post_positions_over_http(api: httpx.Client) -> None:
    product_id = _product(api)
    fanpage_id = _fanpage(api, "Fanpage A")
    _link(api, product_id, fanpage_id)
    created = api.post(
        f"/api/products/{product_id}/series",
        json={"title": "Tuần lễ nồi chiên", "event": "Tết"},
    )
    assert created.status_code == 201, created.text
    series_id = created.json()["id"]
    variants = [{"fanpage_id": fanpage_id, "body": "Nội dung bài số một"}]
    first = _post(api, product_id, variants, series_id=series_id)
    second = _post(
        api,
        product_id,
        [{"fanpage_id": fanpage_id, "body": "Nội dung bài số hai"}],
        series_id=series_id,
    )
    assert (first["position"], second["position"]) == (1, 2)

    renamed = api.patch(f"/api/series/{series_id}", json={"title": "Tuần lễ nồi chiên 2"})
    assert renamed.status_code == 200
    assert renamed.json()["post_count"] == 2

    _error(
        api.put(f"/api/series/{series_id}/order", json={"post_ids": [first["id"]]}),
        409,
        "order_changed",
    )
    reordered = api.put(
        f"/api/series/{series_id}/order", json={"post_ids": [second["id"], first["id"]]}
    )
    assert reordered.status_code == 204
    assert reordered.content == b""
    in_series = api.get(f"/api/products/{product_id}/posts", params={"series_id": series_id})
    assert [item["id"] for item in in_series.json()] == [second["id"], first["id"]]

    assert api.post(f"/api/series/{series_id}/archive").json()["archived_at"] is not None
    _error(
        api.post(
            f"/api/products/{product_id}/posts",
            json={"title": "Bài mới", "series_id": series_id},
        ),
        409,
        "series_archived",
    )
    assert api.post(f"/api/series/{series_id}/restore").json()["archived_at"] is None


def test_post_variant_flow_over_http(api: httpx.Client) -> None:
    product_id = _product(api)
    fanpage_a = _fanpage(api, "Fanpage A")
    fanpage_b = _fanpage(api, "Fanpage B")
    _link(api, product_id, fanpage_a)
    _link(api, product_id, fanpage_b)
    post = _post(api, product_id, [{"fanpage_id": fanpage_a, "body": "Bản A lần đầu"}])
    post_id = post["id"]
    variant_a = post["variants"][0]
    assert (variant_a["status"], variant_a["revision"], variant_a["missing"]) == ("draft", 1, [])

    fetched = api.get(f"/api/posts/{post_id}")
    assert fetched.status_code == 200
    assert fetched.json()["variants"][0]["id"] == variant_a["id"]

    renamed = api.patch(f"/api/posts/{post_id}", json={"title": "Bài đã đổi tên"})
    assert renamed.status_code == 200
    assert renamed.json()["title"] == "Bài đã đổi tên"

    added = api.post(f"/api/posts/{post_id}/variants", json={"fanpage_id": fanpage_b})
    assert added.status_code == 201, added.text
    variant_b = added.json()
    assert (variant_b["text"], variant_b["revision"]) == ("", 1)
    _error(
        api.post(f"/api/posts/{post_id}/variants", json={"fanpage_id": fanpage_b}),
        409,
        "variant_exists",
    )

    saved = api.put(
        f"/api/variants/{variant_a['id']}",
        json={"revision": 1, "type": "text", "body": "Bản A đã sửa", "hooks": [], "asset_ids": []},
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["revision"] == 2
    conflict = _error(
        api.put(
            f"/api/variants/{variant_a['id']}",
            json={"revision": 1, "type": "text", "body": "Bản cũ", "hooks": [], "asset_ids": []},
        ),
        409,
        "draft_conflict",
    )
    assert conflict["details"] == {"current_revision": 2}

    _error(
        api.post(f"/api/variants/{variant_b['id']}/approve", json={"revision": 1}),
        422,
        "not_ready",
    )

    approved = api.post(f"/api/variants/{variant_a['id']}/approve", json={"revision": 2})
    assert approved.status_code == 200, approved.text
    assert approved.json()["status"] == "approved"
    assert approved.json()["approved_at"] is not None
    _error(
        api.put(
            f"/api/variants/{variant_a['id']}",
            json={"revision": 3, "type": "text", "body": "Sửa khi duyệt", "hooks": [], "asset_ids": []},
        ),
        409,
        "post_approved",
    )

    unapproved = api.post(f"/api/variants/{variant_a['id']}/unapprove", json={"revision": 3})
    assert unapproved.status_code == 200
    assert unapproved.json()["status"] == "draft"
    history = api.get(f"/api/variants/{variant_a['id']}/revisions").json()
    assert [row["body"] for row in history] == ["Bản A đã sửa", "Bản A lần đầu"]
    assert {row["source"] for row in history} == {"user"}

    missing_revision = api.delete(f"/api/variants/{variant_b['id']}")
    assert missing_revision.status_code == 422
    assert "revision" in missing_revision.json()["details"]["fields"]
    removed = api.delete(f"/api/variants/{variant_b['id']}", params={"revision": 1})
    assert removed.status_code == 204
    assert removed.content == b""
    assert len(api.get(f"/api/posts/{post_id}").json()["variants"]) == 1

    assert api.post(f"/api/posts/{post_id}/archive").json()["archived_at"] is not None
    _error(
        api.put(
            f"/api/variants/{variant_a['id']}",
            json={"revision": 3, "type": "text", "body": "x", "hooks": [], "asset_ids": []},
        ),
        409,
        "post_archived",
    )
    assert api.post(f"/api/posts/{post_id}/restore").json()["archived_at"] is None


def test_unlinked_fanpage_refused_on_create(api: httpx.Client) -> None:
    product_id = _product(api)
    fanpage_id = _fanpage(api, "Chưa gắn")
    _error(
        api.post(
            f"/api/products/{product_id}/posts",
            json={"title": "Bài", "variants": [{"fanpage_id": fanpage_id, "body": "x"}]},
        ),
        409,
        "fanpage_not_linked",
    )


def test_similar_and_voice_examples_over_http(api: httpx.Client) -> None:
    product_id = _product(api)
    fanpage_id = _fanpage(api, "Fanpage A")
    _link(api, product_id, fanpage_id)
    first = _post(api, product_id, [{"fanpage_id": fanpage_id, "body": SHARED_TEXT}])
    second = _post(api, product_id, [{"fanpage_id": fanpage_id, "body": SHARED_TEXT}])
    variant_id = first["variants"][0]["id"]
    similar = api.get(f"/api/variants/{variant_id}/similar").json()
    assert [(item["post_id"], item["percent"]) for item in similar] == [(second["id"], 100)]
    assert similar[0]["archived"] is False


def test_asset_upload_download_and_range(api: httpx.Client, media: dict[str, Path]) -> None:
    product_id = _product(api)
    uploaded = _upload(api, product_id, media["still"], name="../../Ảnh Tết 🎉.jpg")
    assert uploaded.status_code == 201, uploaded.text
    asset = uploaded.json()
    assert (asset["type"], asset["mime"], asset["original_name"]) == (
        "image",
        "image/jpeg",
        "Ảnh Tết 🎉.jpg",
    )
    assert _file_path(asset["id"]).startswith("images/")

    body = media["still"].read_bytes()
    downloaded = api.get(f"/api/assets/{asset['id']}/file")
    assert downloaded.status_code == 200
    assert downloaded.content == body
    assert downloaded.headers["content-type"] == "image/jpeg"
    assert downloaded.headers["x-content-type-options"] == "nosniff"
    assert "content-disposition" not in downloaded.headers

    partial = api.get(f"/api/assets/{asset['id']}/file", headers={"Range": "bytes=0-9"})
    assert partial.status_code == 206
    assert partial.content == body[:10]
    assert partial.headers["content-range"] == f"bytes 0-9/{len(body)}"


def test_video_upload_is_served_with_its_mime(api: httpx.Client, media: dict[str, Path]) -> None:
    product_id = _product(api)
    uploaded = _upload(api, product_id, media["clip"])
    assert uploaded.status_code == 201, uploaded.text
    assert uploaded.json()["type"] == "video"
    downloaded = api.get(f"/api/assets/{uploaded.json()['id']}/file")
    assert downloaded.headers["content-type"] == "video/mp4"
    assert downloaded.content == media["clip"].read_bytes()


def test_asset_upload_errors_and_disk_loss(api: httpx.Client, media: dict[str, Path]) -> None:
    product_id = _product(api)
    refused = _upload(api, product_id, media["disguised"])
    _error(refused, 422, "unsupported_media")
    assert api.get(f"/api/products/{product_id}/assets").json() == []

    missing_field = api.post(f"/api/products/{product_id}/assets", data={"note": "x"})
    body = _error(missing_field, 422, "validation_error")
    assert body["details"] == {"fields": {"file": "Thiếu trường này"}}

    uploaded = _upload(api, product_id, media["still"]).json()
    (get_settings().storage_dir / _file_path(uploaded["id"])).unlink()
    _error(api.get(f"/api/assets/{uploaded['id']}/file"), 404, "not_found")
    _error(api.get("/api/assets/999999/file"), 404, "not_found")


def test_asset_tags_filters_and_archive_over_http(
    api: httpx.Client, media: dict[str, Path]
) -> None:
    product_id = _product(api)
    still = _upload(api, product_id, media["still"]).json()
    clip = _upload(api, product_id, media["clip"]).json()

    tagged = api.patch(f"/api/assets/{still['id']}", json={"tags": ["Tết"]})
    assert tagged.status_code == 200
    assert tagged.json()["tags"] == ["Tết"]
    by_tag = api.get(f"/api/products/{product_id}/assets", params={"tag": "Tết"})
    assert [item["id"] for item in by_tag.json()] == [still["id"]]
    by_type = api.get(f"/api/products/{product_id}/assets", params={"type": "video"})
    assert [item["id"] for item in by_type.json()] == [clip["id"]]
    _error(
        api.get(f"/api/products/{product_id}/assets", params={"type": "audio"}),
        422,
        "validation_error",
    )

    archived = api.post(f"/api/assets/{still['id']}/archive")
    assert archived.status_code == 200
    assert [item["id"] for item in api.get(f"/api/products/{product_id}/assets").json()] == [
        clip["id"]
    ]
    assert api.get(f"/api/assets/{still['id']}/file").status_code == 200
    _error(
        api.patch(f"/api/assets/{still['id']}", json={"tags": ["x"]}),
        409,
        "asset_archived",
    )
    assert api.post(f"/api/assets/{still['id']}/restore").json()["archived_at"] is None
