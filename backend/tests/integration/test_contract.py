import json
from pathlib import Path

import httpx

from bibi.export_openapi import CONTRACT_PATH, render

REPO_ROOT = CONTRACT_PATH.parents[1]
HTTP_METHODS = ("get", "post", "put", "patch", "delete")
ERROR_STATUSES = ("403", "404", "409", "422", "500", "503")
ERROR_REF = {"$ref": "#/components/schemas/ErrorResponse"}
EXPECTED_OPERATION_IDS = {
    "getHealth",
    "listProducts",
    "createProduct",
    "getProduct",
    "updateProduct",
    "archiveProduct",
    "restoreProduct",
    "getProfile",
    "saveProfileDraft",
    "discardProfileDraft",
    "applyProfileDraft",
    "listProfileVersions",
    "restoreProfileVersion",
    "listFanpages",
    "createFanpage",
    "getFanpage",
    "updateFanpage",
    "archiveFanpage",
    "restoreFanpage",
    "listProductFanpages",
    "saveProductFanpage",
    "removeProductFanpage",
    "listActivity",
    "getMcpConfig",
    "listIdeas",
    "createIdea",
    "updateIdea",
    "archiveIdea",
    "restoreIdea",
    "listSeries",
    "createSeries",
    "updateSeries",
    "archiveSeries",
    "restoreSeries",
    "reorderSeries",
    "listPosts",
    "createPost",
    "getPost",
    "updatePost",
    "archivePost",
    "restorePost",
    "addVariant",
    "saveVariant",
    "removeVariant",
    "approveVariant",
    "unapproveVariant",
    "listVariantRevisions",
    "listVariantSimilar",
    "listAssets",
    "uploadAsset",
    "updateAsset",
    "archiveAsset",
    "restoreAsset",
    "downloadAssetFile",
}


def _operations(document: dict) -> list[tuple[str, str, dict]]:
    found = []
    for path, item in document["paths"].items():
        for method in HTTP_METHODS:
            if method in item:
                found.append((method, path, item[method]))
    return found


def _contract() -> dict:
    return json.loads(CONTRACT_PATH.read_text(encoding="utf-8"))


def test_contract_file_is_current() -> None:
    assert CONTRACT_PATH.read_text(encoding="utf-8") == render()


def test_operation_ids_match_table() -> None:
    operation_ids = [op["operationId"] for _, _, op in _operations(json.loads(render()))]
    assert len(operation_ids) == len(set(operation_ids)), "operationId bị trùng"
    assert set(operation_ids) == EXPECTED_OPERATION_IDS


def test_every_operation_documents_errors() -> None:
    for method, path, op in _operations(json.loads(render())):
        for status in ERROR_STATUSES:
            response = op["responses"].get(status)
            assert response is not None, f"{method} {path} thiếu {status}"
            content = response["content"]["application/json"]
            assert content["schema"] == ERROR_REF, f"{method} {path} {status}"


def test_no_untyped_success_response() -> None:
    for method, path, op in _operations(json.loads(render())):
        for status in ("200", "201"):
            if status not in op["responses"]:
                continue
            content = op["responses"][status]["content"]
            if "application/json" not in content:
                # The file download returns the stored bytes, not JSON.
                assert op["operationId"] == "downloadAssetFile", f"{method} {path} {status}"
                continue
            schema = content["application/json"]["schema"]
            typed_ref = "$ref" in schema
            typed_list = schema.get("type") == "array" and "$ref" in schema.get("items", {})
            assert typed_ref or typed_list, f"{method} {path} {status} không có kiểu"
        if "204" in op["responses"]:
            assert "content" not in op["responses"]["204"], f"{method} {path} 204 có nội dung"


def test_no_default_validation_schema() -> None:
    rendered = render()
    assert "HTTPValidationError" not in rendered
    assert '"ValidationError"' not in rendered


def test_profile_fields_have_defaults() -> None:
    schemas = json.loads(render())["components"]["schemas"]
    for name in ("ProfileContent", "Audience", "Voice", "Trait"):
        schema = schemas[name]
        required = set(schema.get("required", []))
        for field in schema["properties"]:
            has_default = "default" in schema["properties"][field]
            assert field in required or has_default, f"{name}.{field} không có mặc định"


def test_render_has_no_machine_specific_paths() -> None:
    rendered = render()
    assert str(REPO_ROOT) not in rendered
    assert str(Path.home()) not in rendered


def test_live_server_serves_same_contract(api: httpx.Client) -> None:
    assert api.get("/openapi.json").json() == _contract()
