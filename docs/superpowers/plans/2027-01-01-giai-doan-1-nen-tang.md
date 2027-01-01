# Giai đoạn 1: Nền tảng — Kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Website quản lý sản phẩm, hồ sơ sản phẩm, fanpage và nhật ký, có MCP để Claude đọc dữ liệu và đề xuất hồ sơ nháp.

**Architecture:** Mọi quy tắc nằm trong `services/`, FastAPI và MCP server đều gọi qua đó. Làm theo ba chặng: (A) backend đầy đủ kèm unit test và integration test, (B) cổng kiểm tra chốt `contracts/openapi.json`, (C) frontend dựng trên hợp đồng đã chốt và được kiểm bằng Playwright với backend thật.

**Tech Stack:** Python 3.12, `uv`, FastAPI, SQLAlchemy 2, Alembic, PyMySQL, MCP Python SDK 2.x, MySQL 8.4 (Docker/OrbStack), pytest, httpx; React 19, TypeScript 5.9, Vite, React Router, TanStack Query, `openapi-typescript`, `openapi-fetch`, Playwright, `pnpm`.

**Spec:** `docs/superpowers/specs/2026-12-26-bibi-marketing-harness-design.md` (mục "Chi tiết giai đoạn 1", "Cấu trúc thư mục", "Cơ sở dữ liệu (ERD)")

## Global Constraints
- **Thứ tự bắt buộc:** không tạo thư mục `frontend/` trước khi Task 7 (cổng backend) đạt. Trong chặng C, nếu phải đổi API thì quay lại backend: viết test trước, sửa, `./dev contract`, chạy lại cổng.
- **Không mock ở bất kỳ đâu, kể cả trong test:** không `unittest.mock`, `monkeypatch`, `pytest-mock`, `dependency_overrides`, MSW, `page.route`, faker, seed, fixture JSON, SQLite thay MySQL, hay mảng dữ liệu viết cứng trong giao diện. Test tạo dữ liệu qua đường thật (services, HTTP, MCP stdio, hoặc bấm trên giao diện). Giá trị đầu vào viết trong test, như tên sản phẩm, được phép.
- Chưa có dữ liệu thì giao diện hiện trạng thái trống, không hiện dữ liệu ví dụ.
- Lỗi luôn có khuôn `{code, message, details}`; `message` bằng tiếng Việt.
- API, giao diện và MySQL chỉ nghe `127.0.0.1`. Cổng: MySQL 3307, API 8000, web 5173; e2e dùng API 8001, web 5174.
- Ba database trong cùng container: `bibi`, `bibi_test`, `bibi_e2e`. Mã test từ chối chạy nếu tên database không kết thúc bằng `_test` hoặc `_e2e`.
- Thời gian lưu UTC, trả về ISO 8601 có `Z`, giao diện hiện giờ `Asia/Ho_Chi_Minh`. Chữ dùng `utf8mb4`.
- TypeScript ghim `~5.9.3`: `openapi-typescript` 7.13 đòi `typescript ^5.x`, bản mới nhất là 7.
- MCP SDK 2.x: dùng `from mcp.server import MCPServer` (không phải `FastMCP`). Lỗi báo cho Claude phải là `mcp.server.mcpserver.exceptions.ToolError`; lỗi loại khác bị SDK thay bằng câu chung chung (đã thử với 2.4.1).
- Làm trên nhánh `feat/giai-doan-1`. Chỉ `git add` đúng file của task. Commit kết thúc bằng `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Không push.

## Review Focus
1. Bấm nhanh hai lần "Tạo" hoặc "Áp dụng": chỉ có một sản phẩm, một phiên bản mới. → Task 3, 9, 10
2. Claude đổi nháp trong lúc bạn đang gõ: báo xung đột, chữ bạn đang gõ không mất. → Task 10
3. Rời trang khi chưa lưu: app hỏi lại, không âm thầm bỏ chữ. → Task 10
4. Tên chỉ có khoảng trắng, hoặc chữ Việt có dấu kèm emoji: tên trống bị từ chối, chữ còn lại giữ nguyên từng ký tự. → Task 2
5. MySQL tắt: website và MCP báo rõ "chưa kết nối được database", không treo và không hiện traceback. → Task 4, 6

---

# Chặng A. Backend

### Task 1: Khung dự án, MySQL và các bảng

**Files:**
- Create: `.gitignore`, `.env.example`, `compose.yaml`, `dev`, `backend/pyproject.toml`, `backend/uv.lock`, `backend/alembic.ini`, `backend/migrations/{env.py,script.py.mako,versions/0001_initial.py}`, `backend/bibi/{__init__,config,db,models}.py`
- Test: `backend/tests/conftest.py`, `backend/tests/integration/test_database.py`

**Interfaces:**
- Produces:
  - `config.Settings` (pydantic-settings, đọc `.env` ở gốc repo, tiền tố `BIBI_`): `db_host="127.0.0.1"`, `db_port=3307`, `db_name="bibi"`, `db_user="bibi"`, `db_password: str`, `api_port=8000`, `web_port=5173`; `get_settings() -> Settings`. Biến môi trường thắng `.env`.
  - `db.session_scope() -> ContextManager[Session]`: commit khi xong, rollback khi lỗi. Engine có `pool_pre_ping=True`, `connect_timeout=5`, `charset=utf8mb4`.
  - `models`: `Product`, `ProductProfile`, `Fanpage`, `ProductFanpage`, `ActivityLog`, cột đúng theo ERD.
  - `tests/conftest.py`: fixture `session`; fixture tự chạy, xóa sạch các bảng trước mỗi test.
  - `./dev` không tham số: kiểm tra Docker, tạo `.env` với mật khẩu ngẫu nhiên nếu chưa có, `docker compose up -d --wait`, tạo ba database và cấp quyền, chạy migration, bật API (và web khi đã có `frontend/`). `./dev db` chỉ làm phần database.

Hai điểm khác ERD ban đầu, đã cập nhật trong spec:
- `products.profile_revision INT NOT NULL DEFAULT 0`: bộ đếm chỉ tăng. Mỗi lần ghi nháp lấy `+1` làm `revision`. Nếu đếm lại từ 1 cho nháp mới thì bỏ nháp rồi tạo nháp khác sẽ trùng số Claude đã đọc, và xung đột bị bỏ sót.
- `live_key` là cột sinh `STORED`: `CASE WHEN status IN ('draft','active') THEN status END`.

- [ ] **Step 1:** Tạo nhánh `feat/giai-doan-1`, viết `.gitignore` (`.env`, `storage/`, `node_modules/`, `.venv/`, `test-results/`, `playwright-report/`), `compose.yaml` (`mysql:8.4`, `127.0.0.1:${BIBI_DB_PORT:-3307}:3306`, volume `bibi-mysql`, healthcheck), `.env.example`, `dev`.
- [ ] **Step 2:** Viết test (chạy trên `bibi_test`):

```python
def test_second_draft_rejected(session): ...            # thêm 2 dòng status='draft' cùng product → IntegrityError
def test_second_active_rejected(session): ...           # 2 dòng status='active' → IntegrityError
def test_many_old_versions_allowed(session): ...        # 3 dòng status='old', version 1..3 → không lỗi
def test_duplicate_version_rejected(session): ...       # 2 dòng version=1 → IntegrityError
def test_duplicate_product_fanpage_rejected(session): ...
def test_delete_linked_fanpage_rejected(session): ...   # RESTRICT → IntegrityError
def test_emoji_round_trip(session): ...                 # name "Học từ vựng 🎉 Tết" đọc lại y nguyên
def test_models_match_migration(session): ...           # alembic.autogenerate.compare_metadata(...) == []
```

- [ ] **Step 3:** `cd backend && uv run pytest tests/integration/test_database.py -v` → FAIL vì chưa có bảng.
- [ ] **Step 4:** Viết `config.py`, `db.py`, `models.py` và migration `0001_initial`.
- [ ] **Step 5:** `./dev db`, chạy lại Step 3 → 8 passed. Chạy `./dev db` lần nữa → không lỗi, mật khẩu trong `.env` giữ nguyên.
- [ ] **Step 6:** Commit `feat: database và khung backend`.

### Task 2: Khuôn dữ liệu và lỗi (unit test)

**Files:**
- Create: `backend/bibi/schemas.py`, `backend/bibi/errors.py`
- Test: `backend/tests/unit/test_schemas.py`

**Interfaces:**
- Produces:
  - `errors.AppError(code: str, message: str, status: int, details: dict | None = None)` và các hàm tạo: `not_found(entity, id)` 404 `not_found`; `conflict(code, message, **details)` 409; `invalid(code, message, **details)` 422.
  - `ProfileContent` (`extra="forbid"`, mọi trường có mặc định trống): `summary: str`, `audiences: list[Audience]`, `differentiators: list[str]`, `personality: list[Trait]`, `voice: Voice`, `colors: list[Color]`, `language: str = "vi"`, `prohibitions: list[str]`, `needs_confirmation: list[str]`.
  - `Audience{description, pains: list[str], desires: list[str]}`; `Trait{adjective, explanation}`; `Voice{description, pronouns, do: list[str], dont: list[str], samples: list[str]}`; `Color{hex, role: Literal["primary","secondary","accent"]}`.
  - `missing_for_apply(content: ProfileContent) -> list[str]`: tên trường còn thiếu, theo thứ tự `summary, audiences, voice, language, personality`.
  - Vào: `ProductCreate{name, description?, url?}`, `ProductUpdate` (mọi trường tùy chọn), `FanpageCreate{name, url, notes?}`, `FanpageUpdate`, `LinkInput{goal, audience?}`, `DraftInput{content, revision: int}`, `RevisionInput{revision}`.
  - Ra: `ProductOut`, `ProfileOut{id, product_id, version, status, source, revision, content, applied_at, created_at, updated_at}`, `ProfileState{draft: ProfileOut|None, active: ProfileOut|None}`, `FanpageOut`, `LinkOut{fanpage: FanpageOut, goal, audience}`, `ActivityOut`, `ActivityPage{items, next_before_id}`, `ErrorResponse{code, message, details}`.

- [ ] **Step 1:** Viết test:

```python
def test_empty_profile_is_valid_draft(): assert ProfileContent().language == "vi"
def test_missing_for_apply_lists_all(): assert missing_for_apply(ProfileContent(language="")) == ["summary", "audiences", "voice", "language"]
def test_complete_profile_has_nothing_missing(): ...    # summary, 1 audience có description, voice.description → []
def test_blank_audience_counts_as_missing(): ...        # Audience(description="  ") → ["audiences"]
def test_personality_needs_3_to_5_when_present(): ...   # 2 tính từ → ["personality"]; 3 → []; 0 → []; 6 → ValidationError
def test_whitespace_name_rejected(): ...                # ProductCreate(name="   ") → ValidationError
def test_name_is_trimmed_and_keeps_emoji(): assert ProductCreate(name="  Từ vựng 🎉 ").name == "Từ vựng 🎉"
def test_name_max_200(): ...                            # 200 ký tự được, 201 → ValidationError
def test_url_must_be_http(): ...                        # "javascript:alert(1)" và "abc" → ValidationError, cho cả Product và Fanpage
def test_color_hex(): ...                               # "#1A2b3C" được; "red", "#FFF" → ValidationError
def test_unknown_profile_field_rejected(): ...
def test_datetime_serialized_with_z(): ...              # ProductOut.created_at → "...Z"
```

- [ ] **Step 2:** `uv run pytest tests/unit -v` → FAIL (chưa có module).
- [ ] **Step 3:** Viết `errors.py`, `schemas.py`. URL kiểm bằng `urllib.parse`, tối đa 2048 ký tự, giữ nguyên chuỗi người dùng nhập.
- [ ] **Step 4:** Chạy lại → tất cả pass. Commit `feat: khuôn dữ liệu và lỗi chung`.

### Task 3: Services — mọi quy tắc

**Files:**
- Create: `backend/bibi/services/{__init__,activity,products,fanpages,profiles}.py`
- Test: `backend/tests/integration/{test_products,test_fanpages,test_profiles,test_activity}.py`

**Interfaces:**
- Consumes: `session_scope`, models (Task 1); schemas, errors (Task 2).
- Produces (mọi hàm nhận `session: Session` đầu tiên; `Actor = Literal["user","mcp"]`):
  - `activity.record(session, actor, action, entity_type, entity_id, details=None)`; `activity.list_page(session, limit=50, before_id=None) -> ActivityPage`
  - `products.list_all(session, archived=False)`, `get(session, id)`, `create(session, data, actor)`, `update(session, id, data, actor)`, `archive(session, id, actor)`, `restore(session, id, actor)`; `products.require_active(session, id, lock=False) -> Product`
  - `fanpages.list_all/get/create/update/archive/restore` như trên; `list_links(session, product_id) -> list[LinkOut]`, `save_link(session, product_id, fanpage_id, data, actor, allow_update=True)`, `remove_link(session, product_id, fanpage_id, actor)`
  - `profiles.state(session, product_id) -> ProfileState`, `save_draft(session, product_id, content, revision, actor)`, `discard_draft(session, product_id, revision, actor)`, `apply_draft(session, product_id, revision, actor)`, `versions(session, product_id) -> list[ProfileOut]` (mới nhất trước), `restore_version(session, product_id, version, actor)`

Quy tắc và mã lỗi:

| Tình huống | Kết quả |
|---|---|
| Thay đổi sản phẩm đã lưu trữ | 409 `product_archived` |
| Gắn fanpage đã lưu trữ | 409 `fanpage_archived` |
| `save_link(allow_update=False)` khi cặp đã có | 409 `link_exists` |
| `revision` khác nháp hiện tại (không có nháp là 0) | 409 `draft_conflict`, `details={"current_revision": n}` |
| Áp dụng, bỏ nháp khi không có nháp | 409 `no_draft` |
| Áp dụng khi thiếu trường | 422 `profile_incomplete`, `details={"missing": [...]}` |
| Khôi phục đúng bản đang dùng | 409 `already_active` |

Mọi thao tác ghi hồ sơ khóa dòng sản phẩm trước (`SELECT ... FOR UPDATE`). Khi áp dụng: chuyển bản `active` sang `old`, `flush`, rồi mới đổi nháp sang `active`; ngược thứ tự sẽ vướng khóa duy nhất. Lưu nháp giữ `source` của người sửa cuối. Nhật ký ghi trong cùng transaction.

Tên `action`: `product.{create,update,archive,restore}`, `fanpage.{create,update,archive,restore}`, `link.{save,remove}`, `profile.{draft_save,draft_discard,apply,restore}`. `details` của update chỉ ghi tên trường đã đổi.

- [ ] **Step 1:** Viết test:

```python
# test_products.py
def test_create_then_list(session): ...
def test_update_changes_only_sent_fields(session): ...
def test_archive_hides_and_blocks_changes(session): ...      # update → product_archived; restore → update được
def test_get_unknown_product(session): ...                   # not_found
# test_fanpages.py
def test_one_product_two_pages_two_goals(session): ...       # mỗi page trả đúng goal của nó
def test_save_link_twice_updates_goal(session): ...
def test_link_exists_when_update_not_allowed(session): ...
def test_archived_fanpage_cannot_be_linked(session): ...
def test_remove_link_keeps_product_and_fanpage(session): ...
# test_profiles.py
def test_first_draft_needs_revision_0(session): ...          # revision=1 → draft_conflict, current_revision 0
def test_stale_revision_does_not_overwrite(session): ...     # nội dung nháp còn nguyên bản mới
def test_revision_not_reused_after_discard(session): ...     # lưu (r1), bỏ, lưu mới (r2); gửi r1 → draft_conflict
def test_apply_incomplete(session): ...                      # profile_incomplete, missing == ["summary","audiences","voice"]
def test_apply_twice_keeps_history(session): ...             # v1 old, v2 active, nháp None
def test_restore_creates_new_version_and_keeps_draft(session): ... # v1,v2 rồi restore 1 → v3 nội dung v1; nháp đang có không đổi
def test_restore_active_rejected(session): ...
def test_two_threads_saving_first_draft(): ...               # 2 session thật, cùng revision=0 → đúng 1 thành công, 1 draft_conflict
def test_two_threads_applying(): ...                         # đúng 1 thành công, 1 no_draft; chỉ có 1 phiên bản
# test_activity.py
def test_each_write_is_logged_with_actor(session): ...
def test_failed_write_logs_nothing(): ...                    # lỗi xung đột → số dòng nhật ký không đổi
def test_pages_do_not_overlap(session): ...                  # 5 dòng, limit=2 → 2+2+1, không trùng
```

- [ ] **Step 2:** `uv run pytest tests/integration -v` → các test mới FAIL.
- [ ] **Step 3:** Viết `activity.py`, `products.py`, `fanpages.py`, chạy test của chúng → pass. Commit `feat: sản phẩm, fanpage, nhật ký`.
- [ ] **Step 4:** Viết `profiles.py`, chạy toàn bộ → pass. Commit `feat: hồ sơ có phiên bản và chống ghi đè`.

### Task 4: API HTTP

**Files:**
- Create: `backend/bibi/main.py`, `backend/bibi/api/{__init__,products,profiles,fanpages,activity,mcp_config}.py`
- Test: `backend/tests/integration/{test_api,test_security}.py`; thêm vào `conftest.py`

**Interfaces:**
- Produces: `main.create_app() -> FastAPI`, `main.app`; fixture `api: httpx.Client` nói chuyện với **uvicorn thật** chạy ở tiến trình riêng, cổng trống, database `bibi_test`.

| `operation_id` | Method và đường dẫn | Vào → Ra |
|---|---|---|
| `getHealth` | GET `/api/health` | → `{status:"ok"}`, có chạy `SELECT 1` |
| `listProducts` / `createProduct` | GET `/api/products?archived=` / POST | → `ProductOut[]` / 201 `ProductOut` |
| `getProduct` / `updateProduct` | GET / PATCH `/api/products/{product_id}` | → `ProductOut` |
| `archiveProduct` / `restoreProduct` | POST `.../archive` / `.../restore` | → `ProductOut` |
| `getProfile` | GET `/api/products/{product_id}/profile` | → `ProfileState` |
| `saveProfileDraft` / `discardProfileDraft` | PUT `.../profile/draft` / DELETE `.../profile/draft?revision=` | `DraftInput` → `ProfileOut` / 204 |
| `applyProfileDraft` | POST `.../profile/draft/apply` | `RevisionInput` → `ProfileOut` |
| `listProfileVersions` / `restoreProfileVersion` | GET `.../profile/versions` / POST `.../profile/versions/{version}/restore` | → `ProfileOut[]` / `ProfileOut` |
| `listFanpages` / `createFanpage` / `getFanpage` / `updateFanpage` / `archiveFanpage` / `restoreFanpage` | như sản phẩm, gốc `/api/fanpages` | → `FanpageOut` |
| `listProductFanpages` / `saveProductFanpage` / `removeProductFanpage` | GET `/api/products/{product_id}/fanpages`; PUT, DELETE `.../fanpages/{fanpage_id}` | `LinkInput` → `LinkOut` / 204 |
| `listActivity` | GET `/api/activity?limit=&before_id=` | → `ActivityPage` |
| `getMcpConfig` | GET `/api/mcp-config` | → `{command, args, json_text}` với đường dẫn tuyệt đối thật tới `uv` và `backend/` |

- [ ] **Step 1:** Viết test:

```python
def test_full_profile_flow_over_http(api): ...        # tạo sp → lưu nháp → áp dụng → sửa → áp dụng → khôi phục v1 → v3 active
def test_fanpage_and_goal_over_http(api): ...
def test_every_error_has_common_shape(api): ...       # 404, 409, 422 nghiệp vụ, 422 thiếu trường: đúng 3 khóa code/message/details
def test_validation_error_names_field(api): ...       # POST {} → code "validation_error", details.fields có "name"
def test_archived_filter(api): ...
def test_mcp_config_command_runs(api): ...            # chạy đúng command + args nhận được, thoát sạch khi đóng stdin
def test_database_down_returns_503(): ...             # uvicorn thật, BIBI_DB_PORT trỏ tới cổng không ai nghe → 503 "database_unavailable" trong <10 giây
# test_security.py
def test_unknown_host_rejected(api): ...              # Host: evil.example → 403 "forbidden_host"
def test_foreign_origin_rejected(api): ...            # Origin: https://evil.example → 403 "forbidden_origin", không tạo sản phẩm
def test_null_origin_rejected(api): ...               # Origin: null → 403
def test_own_origins_allowed(api): ...                # http://127.0.0.1:{web_port}, http://localhost:{web_port} và cổng API
```

- [ ] **Step 2:** Chạy → FAIL. **Step 3:** Viết các route (không chứa quy tắc), middleware Host/Origin, handler cho `AppError`, `RequestValidationError`, và `OperationalError` → 503. Lỗi lạ → 500 `internal_error`, chi tiết chỉ vào log.
- [ ] **Step 4:** Chạy → pass. Commit `feat: API HTTP`.

### Task 5: Data contract OpenAPI

**Files:**
- Create: `backend/bibi/export_openapi.py`, `contracts/openapi.json`
- Modify: `dev` (lệnh `contract`), `backend/bibi/main.py`
- Test: `backend/tests/integration/test_contract.py`

**Interfaces:**
- Produces: `export_openapi.render() -> str` (JSON, `ensure_ascii=False`, thụt 2, khóa sắp xếp, xuống dòng cuối); `python -m bibi.export_openapi` ghi file; `./dev contract` ghi file, và sinh `schema.d.ts` khi đã có `frontend/`.

FastAPI tạo với `separate_input_output_schemas=False` để `ProfileContent` chỉ có một kiểu. Khai báo `ErrorResponse` cho 403, 404, 409, 422, 500, 503, thay cho `HTTPValidationError` mặc định.

- [ ] **Step 1:** Viết test:

```python
def test_contract_file_is_current(): assert CONTRACT.read_text() == render()
def test_operation_ids_match_table(): ...        # tập operationId bằng đúng danh sách ở Task 4
def test_every_operation_documents_errors(): ... # 422 và 503 của mọi operation trỏ tới ErrorResponse
def test_no_untyped_success_response(): ...      # mọi 200/201 có $ref hoặc mảng $ref
def test_no_default_validation_schema(): assert "HTTPValidationError" not in render()
def test_live_server_serves_same_contract(api): assert api.get("/openapi.json").json() == json.loads(CONTRACT.read_text())
```

- [ ] **Step 2:** Chạy → FAIL. **Step 3:** Viết, chạy `./dev contract`, chạy lại → pass.
- [ ] **Step 4:** Đổi tạm `goal` thành `target` trong `LinkOut` → `test_contract_file_is_current` phải FAIL. Trả lại như cũ. Commit `feat: hợp đồng OpenAPI`.

### Task 6: MCP server

**Files:**
- Create: `backend/bibi/mcp_server.py`
- Test: `backend/tests/integration/test_mcp.py`

**Interfaces:**
- Consumes: services với `actor="mcp"`.
- Produces: `python -m bibi.mcp_server` chạy stdio, log chỉ ra stderr. Công cụ:
  - `list_products()`, `get_product(product_id)` → `{product, active, draft, draft_revision, fanpages}` (`draft_revision` là 0 khi không có nháp), `list_fanpages()`
  - `create_product(name, description=None, url=None)`, `create_fanpage(name, url, notes=None)`, `link_product_fanpage(product_id, fanpage_id, goal, audience=None)` (gọi `save_link(allow_update=False)`)
  - `propose_product_profile(product_id, content: ProfileContent, revision: int)`

`AppError` đổi thành `ToolError` với nội dung `"{code}: {message} {details dạng JSON}"`; SDK tự thêm "Error executing tool ...: " ở đầu. Sản phẩm, fanpage đã lưu trữ trả `not_found`. Mô tả `propose_product_profile` phải nói: đọc `get_product` trước, gửi lại `draft_revision`, ghi điều chưa chắc vào `needs_confirmation`, và chỉ người dùng mới áp dụng được trên website.

- [ ] **Step 1:** Viết test, nối bằng `mcp.ClientSession` + `stdio_client` tới tiến trình thật:

```python
def test_exact_tool_list(): ...                    # đúng 7 tên trên, không hơn
def test_claude_creates_product_and_draft(): ...   # nháp source "mcp", status "draft"; active None
def test_conflict_after_user_edit(): ...           # Claude đọc, người dùng lưu qua HTTP, Claude gửi → is_error, text chứa "draft_conflict" và current_revision, nháp của người dùng còn nguyên
def test_reads_goal_per_fanpage(): ...             # 2 page, 2 mục tiêu
def test_archived_product_hidden(): ...
def test_existing_link_rejected(): ...             # "link_exists"
def test_vietnamese_and_emoji_round_trip(): ...
def test_database_down_message(): ...              # BIBI_DB_PORT sai → "database_unavailable", không có "Traceback"
```

- [ ] **Step 2:** Chạy → FAIL. **Step 3:** Viết. **Step 4:** Chạy → pass. Commit `feat: MCP server`.

---

# Chặng B. Cổng kiểm tra

### Task 7: Backend đạt thì mới làm frontend

**Files:**
- Create: `README.md` (ghi lại: cài, chạy, nối MCP)
- Modify: `dev` (lệnh `test`, `check-no-mock`)

**Interfaces:**
- Produces: `./dev test` chạy song song unit test, integration test và `check-no-mock`, lỗi ở đâu cũng trả mã khác 0. `check-no-mock` tìm trong `backend/` và `frontend/` (trừ thư viện và file sinh) các chữ `unittest.mock|MagicMock|monkeypatch|pytest_mock|dependency_overrides|msw|page\.route|faker|sqlite|mockData`, thấy thì báo file và dòng rồi thất bại.

- [ ] **Step 1:** Viết hai lệnh. Thêm tạm một dòng `from unittest.mock import Mock` vào một file test → `./dev check-no-mock` phải thất bại; xóa dòng đó → đạt.
- [ ] **Step 2:** `./dev test` → tất cả pass, không có test bị skip.
- [ ] **Step 3:** Chạy `./dev`, mở `http://127.0.0.1:8000/docs`, gọi tay một vòng: tạo sản phẩm, lưu nháp, áp dụng.
- [ ] **Step 4:** `git diff --exit-code contracts/openapi.json` sau `./dev contract` → không đổi. Từ đây hợp đồng được coi là chốt.
- [ ] **Step 5:** Commit `docs: hướng dẫn chạy backend và MCP`. Báo kết quả cho người dùng, gồm số test, rồi làm tiếp chặng C.

---

# Chặng C. Frontend

Quy ước chung cho chặng này:
- Mỗi nút, link, ô nhập, ô chọn có một `data-testid` viết cứng (không ghép chuỗi). Nhiều dòng giống nhau dùng chung một id và phân biệt bằng nội dung dòng.
- Mọi dữ liệu đi qua `src/api/client.ts`. Không tự khai báo kiểu của API.
- Nút gửi dữ liệu bị khóa trong lúc chờ. Lỗi hiện `message` của backend ngay cạnh chỗ thao tác.

### Task 8: Khung giao diện và bộ kiểm "đã bấm hết"

**Files:**
- Create: `frontend/{package.json,pnpm-lock.yaml,tsconfig.json,vite.config.ts,playwright.config.ts,index.html}`, `frontend/src/{main.tsx,App.tsx,styles.css}`, `frontend/src/api/{client.ts,schema.d.ts}`, `frontend/src/components/Sidebar.tsx`, `frontend/src/pages/{ActivityPage,SettingsPage}.tsx`, `frontend/e2e/{fixtures.ts,coverage.teardown.ts,shell.spec.ts}`
- Modify: `dev` (bật web; lệnh `e2e`; `test` thêm kiểm tra kiểu)

**Interfaces:**
- Consumes: `contracts/openapi.json`.
- Produces:
  - `client.ts`: `api` (openapi-fetch, cùng địa chỉ), `class ApiError extends Error {code, details, status}`, `unwrap<T>(promise): Promise<T>` ném `ApiError`. Mất kết nối tới backend → `code: "network"`, câu "Không kết nối được tới server Bibi".
  - Đường dẫn: `/products`, `/products/:id`, `/products/:id/fanpages`, `/products/:id/versions`, `/fanpages`, `/activity`, `/settings`; `/` chuyển tới `/products`. Đường dẫn lạ hiện "Không tìm thấy trang" kèm link về.
  - `e2e/fixtures.ts` xuất `test`: ghi lại `data-testid` của mọi phần tử nhận `click` hoặc `input` thật; test thất bại nếu có `pageerror`, phản hồi 5xx, hoặc phần tử thao tác được mà thiếu `data-testid`.
  - `coverage.teardown.ts`: lấy mọi `data-testid` trong `src/`, trừ đi những cái đã được bấm hoặc gõ; còn sót cái nào thì liệt kê và thất bại. Chỉ chạy khi chạy cả bộ.
  - `./dev e2e`: xóa và tạo lại **chỉ** database `bibi_e2e`, chạy migration, bật backend thật ở 8001 và Vite ở 5174, chạy Playwright Chromium.

- [ ] **Step 1:** Cài thư viện, thêm script `gen:api`, `typecheck`, `build`. `./dev contract` sinh `schema.d.ts`; `./dev test` báo lỗi nếu file này không khớp hợp đồng.
- [ ] **Step 2:** Viết `shell.spec.ts`:

```ts
test('bấm từng mục ở thanh bên, mở đúng trang')
test('nhật ký trống hiện "Chưa có hoạt động nào"')
test('cài đặt hiện cấu hình MCP thật và nút Sao chép đưa đúng nội dung vào clipboard')
test('đường dẫn lạ có link quay về')
```

- [ ] **Step 3:** `./dev e2e` → FAIL. **Step 4:** Viết khung, Sidebar, ActivityPage (nút "Xem thêm" theo `next_before_id`), SettingsPage.
- [ ] **Step 5:** `./dev e2e` → các test pass; bước kiểm sót báo đúng id của nút "Xem thêm", vì chưa đủ nhật ký để bấm (Task 11 bấm). Commit `feat: khung giao diện`.

### Task 9: Trang Sản phẩm và Fanpage

**Files:**
- Create: `frontend/src/pages/{ProductsPage,ProductPage,FanpagesPage}.tsx`, `frontend/src/components/ProductFanpages.tsx`, `frontend/e2e/{products,fanpages}.spec.ts`

**Interfaces:**
- Consumes: `api`, `unwrap`, fixture `test` (Task 8).
- Produces: `ProductPage` có ba tab Hồ sơ, Fanpage, Phiên bản; danh sách sản phẩm ở thanh bên tự cập nhật sau khi tạo, đổi tên, lưu trữ.

- [ ] **Step 1:** Viết test, mọi dữ liệu tạo bằng cách bấm và gõ trên giao diện:

```ts
// products.spec.ts
test('danh sách trống có lời mời tạo sản phẩm')
test('tạo sản phẩm với tên, mô tả, link; tải lại trang vẫn còn')
test('bấm đúp nút Tạo chỉ sinh một sản phẩm')
test('tên trống và link sai báo lỗi cạnh ô, không mất chữ đã gõ')
test('hủy form tạo không lưu gì')
test('sửa tên, thanh bên đổi theo')
test('lưu trữ rồi khôi phục từ bộ lọc Đã lưu trữ; khi đang lưu trữ các nút sửa bị khóa')
// fanpages.spec.ts
test('tạo, sửa, hủy sửa, lưu trữ, khôi phục fanpage')
test('link fanpage mở tab mới đúng địa chỉ')            // kiểm href, target, rel; không tải trang ngoài
test('một sản phẩm gắn hai page với hai mục tiêu; sửa mục tiêu; gỡ một page')
test('chưa có fanpage nào thì tab Fanpage dẫn sang trang tạo fanpage')
```

- [ ] **Step 2:** `./dev e2e` → FAIL. **Step 3:** Viết trang. **Step 4:** `./dev e2e` → pass, kiểu đạt. Commit `feat: trang sản phẩm và fanpage`.

### Task 10: Hồ sơ sản phẩm và phiên bản

**Files:**
- Create: `frontend/src/components/{ProfileEditor,ProfileHistory}.tsx`, `frontend/e2e/profile.spec.ts`, `frontend/e2e/mcp.ts`

**Interfaces:**
- Consumes: `ProductPage` (Task 9).
- Produces: `mcp.ts` xuất `callTool(name, args)`: dùng `@modelcontextprotocol/client` chạy MCP server thật trên database `bibi_e2e`.

Hành vi:
- Có nháp thì hiện nháp kèm nhãn "Nháp · do Claude đề xuất" hoặc "Nháp · do bạn sửa". Không có nháp thì hiện bản đang dùng, sửa và **Lưu nháp** sẽ tạo nháp mới từ nội dung đó.
- Ô danh sách (điểm khác biệt, nỗi đau, nên dùng...) là ô nhiều dòng, mỗi dòng một ý. Nhóm đối tượng, tính cách, màu có nút thêm và xóa.
- **Áp dụng** bị khóa khi còn chữ chưa lưu. Thiếu trường thì chỉ rõ từng trường bằng tiếng Việt.
- **So với bản đang dùng:** chỉ hiện trường khác nhau, hai cột.
- Khi gặp `draft_conflict`: giữ nguyên chữ đang gõ, hiện hai nút **Tải bản mới** và **Ghi đè bằng bản của tôi** (đọc lại revision rồi lưu).
- Rời trang khi chưa lưu: hộp thoại trong app với **Ở lại** và **Bỏ thay đổi**; tải lại hay đóng tab thì dùng cảnh báo của trình duyệt.

- [ ] **Step 1:** Viết test:

```ts
test('điền mọi ô hồ sơ, lưu, tải lại, áp dụng thành phiên bản 1')   // gồm thêm và xóa đối tượng, tính cách, màu
test('áp dụng khi thiếu trường chỉ rõ Tóm tắt, Đối tượng, Giọng văn')
test('bấm đúp Áp dụng chỉ sinh một phiên bản')
test('nháp do Claude gửi qua MCP hiện nhãn và phần Cần xác nhận')
test('so sánh chỉ hiện trường khác nhau')
test('Claude đổi nháp lúc đang gõ: giữ chữ, Tải bản mới')
test('Claude đổi nháp lúc đang gõ: Ghi đè bằng bản của tôi')
test('bỏ nháp có hỏi lại; Hủy giữ nháp, Xác nhận xóa nháp')
test('rời trang khi chưa lưu: Ở lại giữ chữ, Bỏ thay đổi thì đi')
test('xem bản cũ và khôi phục thành phiên bản 3, nháp đang có không đổi')
```

- [ ] **Step 2:** `./dev e2e` → FAIL. **Step 3:** Viết. **Step 4:** `./dev e2e` → pass. Commit `feat: hồ sơ và phiên bản`.

### Task 11: Kiểm tra cuối

**Files:**
- Create: `frontend/e2e/activity.spec.ts`
- Modify: `README.md`

- [ ] **Step 1:** Viết `test('nhật ký phân biệt Bạn và Claude, nút Xem thêm tải tiếp không trùng dòng')`: tạo hơn 50 dòng bằng cách gọi MCP và bấm trên giao diện.
- [ ] **Step 2:** `./dev test` và `./dev e2e` → tất cả pass, bước kiểm sót báo 0 thành phần chưa bấm.
- [ ] **Step 3:** Thử tiêu chí 6: đổi tạm `goal` thành `target` ở backend → test hợp đồng báo lỗi; `./dev contract` → `pnpm typecheck` báo lỗi ở `ProductFanpages.tsx`. Trả lại như cũ, chạy lại → đạt.
- [ ] **Step 4:** Tắt MySQL lúc website đang mở → giao diện hiện "chưa kết nối được database". Bật lại → bấm thử lại là chạy, không phải khởi động lại app.
- [ ] **Step 5:** Dán cấu hình từ trang Cài đặt vào Claude Code, nhờ Claude tạo sản phẩm và soạn nháp, rồi áp dụng trên website. Bước này cần người dùng.
- [ ] **Step 6:** Đối chiếu từng mục trong "Xong khi" của spec, ghi kết quả. Commit `test: kiểm tra cuối giai đoạn 1`.
