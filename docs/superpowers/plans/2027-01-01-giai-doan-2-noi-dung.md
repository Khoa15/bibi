# Giai đoạn 2: Nội dung — Kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Soạn ý tưởng, chuỗi bài, bài viết có bản riêng cho từng fanpage và kho ảnh/video, trên website và qua MCP.

**Architecture:** Giữ nguyên cách của giai đoạn 1: quy tắc nằm trong `services/`, FastAPI và MCP gọi qua đó. Backend xong và chốt `contracts/openapi.json` rồi mới làm frontend. File media nằm trên đĩa, database chỉ giữ thông tin.

**Tech Stack:** Như giai đoạn 1, thêm `python-multipart` (nhận file tải lên) và `ffprobe` có sẵn trên máy.

**Spec:** `docs/superpowers/specs/2026-12-26-bibi-marketing-harness-design.md` (mục "Chi tiết giai đoạn 2", "Services: nơi giữ mọi quy tắc")

## Global Constraints
- Chặng B (frontend) chỉ bắt đầu sau khi Task 7 (cổng backend) đạt. Nếu sau đó phải đổi API: quay lại backend, viết test trước, sửa, `./dev contract`, chạy lại cổng.
- Không mock ở bất kỳ đâu, kể cả trong test: không `unittest.mock`, `monkeypatch`, `dependency_overrides`, `page.route`, faker, seed, SQLite, hay dữ liệu viết cứng trong giao diện. File media dùng trong test là file thật do `ffmpeg` tạo lúc chạy test, không commit.
- Chưa có dữ liệu thì hiện trạng thái trống.
- Lỗi có khuôn `{code, message, details}`, `message` tiếng Việt, dùng các hàm trong `errors.py`.
- Theo đúng kiểu viết của code giai đoạn 1: service nhận `session` và `actor`, trả schema `*Out`, mỗi lần ghi gọi `record(...)`; route mở `session_scope()` trong hàm.
- Mọi lần ghi nội dung khóa dòng sản phẩm trước bằng `require_active(session, product_id, lock=True)`, rồi đọc lại dòng cần ghi.
- Migration đã commit thì không sửa nữa; cần đổi thì thêm migration mới, vì database thật của người dùng có thể đã chạy nó.
- Không đọc, không ghi database `bibi` khi phát triển và test. Chỉ dùng `bibi_test` và `bibi_e2e`. Không chạy `./dev` không tham số: bản đang chạy ở cổng 8000/5173 là của người dùng, không tắt.
- Thời gian lưu UTC, trả ISO 8601 có `Z`. Chỉ nghe `127.0.0.1`.
- Mỗi phần tử tương tác trên giao diện có `data-testid` riêng và được Playwright bấm hoặc gõ thật.
- Làm trên nhánh `feat/giai-doan-2`. Chỉ `git add` đúng file của task; không đụng `.claude/ .codegraph/ .mcp.json CLAUDE.md`. Không push.

## Review Focus
1. Claude lưu bản nháp trong lúc bạn đang gõ cùng bản đó: báo xung đột, chữ đang gõ còn nguyên. → Task 4, 9
2. Tải lên file đổi đuôi (chữ đặt tên `.jpg`), file hỏng, file rỗng: bị từ chối, không để lại rác trong `storage/`. → Task 5
3. Tên file có dấu tiếng Việt, emoji, hoặc `../`: lưu được, không thoát khỏi `storage/`, tên gốc hiện đúng. → Task 5
4. Duyệt khi có thay đổi chưa lưu: không duyệt nhầm bản cũ. → Task 9
5. Gỡ fanpage khỏi sản phẩm hoặc lưu trữ ảnh sau khi bài đã dùng: bài cũ vẫn mở được, duyệt thì báo rõ lý do. → Task 4, 9

---

# Chặng A. Backend

### Task 1: Bảng mới và `./dev`

**Files:**
- Create: `backend/migrations/versions/0002_content.py`
- Modify: `backend/bibi/models.py`, `backend/bibi/config.py`, `backend/tests/reset_e2e.py`, `backend/tests/conftest.py`, `dev`, `.env.example` (chỉ khi cần)
- Test: `backend/tests/integration/test_database.py`

**Interfaces — Produces:**
- Enum: `PostType{TEXT="text", PHOTO="photo", VIDEO="video", REEL="reel"}`, `VariantStatus{DRAFT="draft", APPROVED="approved"}`, `AssetType{IMAGE="image", VIDEO="video"}`.
- Mọi bảng có `id` BIGINT và `created_at` DATETIME(6). Trừ `post_revisions` và `post_variant_assets`, bảng nào cũng có `updated_at`. Mọi khóa ngoại `RESTRICT`, đặt tên theo kiểu `fk_<bảng>_<cột>_<bảng đích>`. `post_variant_assets` không có `id`, `created_at`.
  - `Idea` (`ideas`): `product_id`, `content` TEXT, `url` VARCHAR(2048) null, `source` Source, `archived_at` null.
  - `Series` (`series`): `product_id`, `title` VARCHAR(200), `event` VARCHAR(200) null, `audience` TEXT null, `storyline` TEXT null, `source`, `archived_at` null.
  - `Post` (`posts`): `product_id`, `series_id` null, `idea_id` null, `position` INT default 0, `title` VARCHAR(200), `source`, `archived_at` null.
  - `PostVariant` (`post_variants`): `post_id`, `fanpage_id`, `type` PostType, `body` TEXT, `hooks` JSON (list[str]), `chosen_hook` TEXT null, `status` VariantStatus, `revision` INT, `approved_at` null; UNIQUE (`post_id`,`fanpage_id`).
  - `PostRevision` (`post_revisions`): `post_variant_id`, `body` TEXT, `chosen_hook` TEXT null, `source`.
  - `Asset` (`assets`): `product_id`, `type` AssetType, `file_path` VARCHAR(255) UNIQUE (tương đối so với `storage_dir`), `original_name` VARCHAR(255), `mime` VARCHAR(100), `size_bytes` BIGINT, `width` INT, `height` INT, `duration_ms` INT null, `tags` JSON (list[str]), `archived_at` null.
  - `PostVariantAsset` (`post_variant_assets`): khóa chính (`post_variant_id`,`asset_id`), `position` INT.
- `Settings.storage_dir: Path`, mặc định `<gốc repo>/storage`.

- [ ] **Step 1:** Viết test: trùng (`post_id`,`fanpage_id`) → `IntegrityError`; cùng bài khác fanpage → được; xóa ý tưởng đang được bài dùng → `IntegrityError`; `test_models_match_migration` đã có phải vẫn đạt với bảng mới.
- [ ] **Step 2:** Chạy `cd backend && uv run pytest tests/integration/test_database.py` → test mới FAIL.
- [ ] **Step 3:** Viết models và migration `0002` (có `downgrade`).
- [ ] **Step 4:** `reset_e2e.py` xóa theo `reversed(Base.metadata.sorted_tables)` thay cho danh sách viết tay, để bảng mới không bị sót. Vẫn từ chối database không kết thúc bằng `_e2e`.
- [ ] **Step 5:** `tests/conftest.py` đặt `BIBI_STORAGE_DIR` là thư mục tạm mới, trước khi import `bibi`. Trong `dev`, `test_all` gọi `db_server` thay cho `start_db`: test không được chạy migration lên database thật (`bibi_test` tự migrate trong conftest).
- [ ] **Step 6:** Chạy `uv run pytest` toàn bộ → đạt. Commit `feat: bảng cho nội dung`.

### Task 2: Khuôn dữ liệu và quy tắc chữ (unit test)

**Files:**
- Modify: `backend/bibi/schemas.py`, `backend/bibi/errors.py`
- Create: `backend/bibi/content_rules.py`
- Test: `backend/tests/unit/test_content_rules.py`, `backend/tests/unit/test_schemas.py`

**Interfaces — Produces:**
- `content_rules.py` (hàm thuần, không database):
  - `full_text(chosen_hook: str | None, body: str) -> str`: hai phần nối bằng `"\n\n"`, bỏ phần trống.
  - `similarity(a: str, b: str) -> float`: chuẩn hóa NFC, `casefold`, tách từ bằng `\w+`, tập các cụm ba từ liền nhau, Jaccard; bên nào không đủ ba từ → `0.0`.
  - `SIMILAR_THRESHOLD = 0.5`
  - `missing_for_approve(type, body, hooks, chosen_hook, asset_types: list[str]) -> list[str]`: mã còn thiếu theo thứ tự `text`, `chosen_hook`, `assets`, đúng "Điều kiện duyệt" trong spec.
- Vào (`Strict`): `IdeaCreate{content, url?}`, `IdeaUpdate`; `SeriesCreate{title, event?, audience?, storyline?}`, `SeriesUpdate`; `VariantInput{fanpage_id, type="text", body="", hooks=[], asset_ids=[]}`; `PostCreate{title, series_id?, idea_id?, variants: list[VariantInput]=[] (tối đa 20)}`; `PostUpdate{title, series_id?}`; `VariantAdd{fanpage_id, copy_from?: id của bản khác cùng bài}`; `VariantUpdate{revision, type, body, hooks, chosen_hook?, asset_ids}` (gửi đủ mọi trường); `OrderInput{post_ids}`; `AssetUpdate{tags}`.
  - `content` và `body` tối đa 10000 ký tự; `body` giữ nguyên xuống dòng, chỉ cắt khoảng trắng hai đầu, được trống. `hooks`: bỏ mục trống, tối đa 10 mục, mỗi mục 500 ký tự. `asset_ids`: tối đa 10, không trùng. `tags`: bỏ trống, bỏ trùng, tối đa 20, mỗi tag 50 ký tự. `event` tối đa 200.
  - `chosen_hook` không nằm trong `hooks` → lỗi ở trường `chosen_hook`: "Câu mở đầu đã chọn không có trong danh sách".
- Ra: `IdeaOut`, `SeriesOut` (thêm `post_count: int`, đếm bài chưa lưu trữ); `AssetOut{id, product_id, type, original_name, mime, size_bytes, width, height, duration_ms, tags, archived_at, created_at, updated_at}` (không lộ `file_path`); `VariantOut{id, post_id, fanpage: FanpageOut, type, body, hooks, chosen_hook, text, status, revision, assets: list[AssetOut], missing: list[str], approved_at, created_at, updated_at}`; `VariantSummary{id, fanpage_id, fanpage_name, type, status}`; `PostSummary{id, product_id, series_id, series_title, idea_id, position, title, source, variants: list[VariantSummary], archived_at, created_at, updated_at}`; `PostDetail` = các trường của `PostSummary` nhưng `variants: list[VariantOut]`; `RevisionOut{id, body, chosen_hook, source, created_at}`; `SimilarOut{post_id, post_title, variant_id, fanpage_name, percent: int, archived: bool}`; `VoiceExample{post_title, fanpage_name, claude_wrote: str | None, user_approved: str}`.
- `NOT_FOUND_MESSAGES` thêm `idea`, `series`, `post`, `variant`, `asset`.

- [ ] **Step 1:** Viết test cho từng hàm và từng giới hạn ở trên, gồm: `similarity` của hai chuỗi giống nhau khác hoa thường và dấu câu → `1.0`; chữ tiếng Việt dạng NFD và NFC → `1.0`; không có cụm chung → `0.0`; hai từ → `0.0`. `missing_for_approve`: bài ảnh 0 ảnh, 11 ảnh, lẫn video → `["assets"]`; reel có hai video → `["assets"]`; bài chữ kèm ảnh → `["assets"]`; có hooks chưa chọn → `["chosen_hook"]`; trống hết → `["text"]`; bài hợp lệ từng loại → `[]`.
- [ ] **Step 2:** Chạy → FAIL. Viết code. Chạy → đạt. Commit `feat: khuôn dữ liệu và quy tắc nội dung`.

### Task 3: Ý tưởng và chuỗi bài

**Files:**
- Create: `backend/bibi/services/ideas.py`, `backend/bibi/services/series.py`
- Test: `backend/tests/integration/test_ideas.py`, `backend/tests/integration/test_series.py`

**Interfaces — Produces:**
- `ideas` và `series`, cùng bộ hàm: `list_all(session, product_id, archived=False)`, `get(session, id)`, `create(session, product_id, data, actor)`, `update(session, id, data, actor)`, `archive`, `restore`. Ý tưởng mới nhất trước; chuỗi mới nhất trước.
- `series.reorder(session, id, post_ids: list[int], actor) -> None`: `post_ids` phải đúng bằng tập bài chưa lưu trữ của chuỗi, khác thì 409 `order_changed` "Danh sách bài đã thay đổi, hãy tải lại". Ghi `position` 1..n.
- Lỗi 409 khi sửa mục đã lưu trữ: `idea_archived`, `series_archived`.
- Nhật ký: `idea.create|update|archive|restore`, `series.create|update|archive|restore|reorder`; `details.name` là tiêu đề, với ý tưởng là 80 ký tự đầu; thêm `details.product_id`.

- [ ] **Step 1:** Viết test theo mẫu `test_products.py`: tạo, sửa, lưu trữ hai lần chỉ ghi một dòng nhật ký, khôi phục, sản phẩm đã lưu trữ bị chặn mọi lần ghi, mã không tồn tại → `not_found`, sắp xếp lại đúng, thiếu hoặc thừa bài → `order_changed`.
- [ ] **Step 2:** Chạy → FAIL. Viết code. Chạy → đạt. Commit `feat: ý tưởng và chuỗi bài`.

### Task 4: Bài viết và các bản

**Files:**
- Create: `backend/bibi/services/posts.py`
- Test: `backend/tests/integration/test_posts.py`

**Interfaces — Consumes:** Task 2, 3. Tài nguyên trong test tạo bằng `Asset(...)` qua session thật.

**Interfaces — Produces:**
- `list_all(session, product_id, archived=False, series_id=None) -> list[PostSummary]`: trong một chuỗi xếp theo (`position`, `id`), ngoài ra mới nhất trước. Không truy vấn lặp theo từng bài.
- `get(session, id) -> PostDetail`, `create(session, product_id, data: PostCreate, actor) -> PostDetail`, `update`, `archive`, `restore`.
- `add_variant(session, post_id, data: VariantAdd, actor) -> VariantOut`, `save_variant(session, variant_id, data: VariantUpdate, actor) -> VariantOut`, `remove_variant(session, variant_id, revision, actor)` (chỉ Nháp; xóa cả lịch sử và liên kết file), `approve(session, variant_id, revision, actor)`, `unapprove(session, variant_id, revision, actor)`.
- `revisions(session, variant_id) -> list[RevisionOut]` mới nhất trước; `similar(session, variant_id) -> list[SimilarOut]` giống nhất trước, tối đa 5, mỗi bài một dòng; `voice_examples(session, product_id, fanpage_id=None, limit=10) -> list[VoiceExample]`.
- Lỗi 409: `post_archived`, `variant_exists`, `fanpage_not_linked`, `fanpage_archived`, `series_archived`, `idea_archived`, `asset_archived` (khi gắn thêm file mới; file đã gắn từ trước thì vẫn lưu được), `post_approved` "Bài đã duyệt, hãy bỏ duyệt trước khi sửa", `draft_conflict` kèm `details.current_revision`; 422 `not_ready` kèm `details.missing`. Chuỗi, ý tưởng, tài nguyên của sản phẩm khác → `not_found`.
- `approve` và `unapprove` chỉ nhận `actor="user"`. `save_variant` với `actor="mcp"`: bỏ qua `chosen_hook` gửi lên, giữ câu đã chọn nếu còn trong `hooks`, không còn thì đặt null.
- Lưu không đổi gì: không tăng `revision`, không ghi nhật ký. `revision` bắt đầu từ 1, mỗi lần đổi, duyệt hay bỏ duyệt tăng 1.
- Nhật ký: `post.create|update|archive|restore`, `variant.add|update|remove|approve|unapprove`, `entity_type="post"`, `details.name` là tiêu đề bài, kèm `product_id`, và `fanpage_name` với `variant.*`.

- [ ] **Step 1:** Viết test cho từng quy tắc và từng mã lỗi trên, cùng các test này:

```python
def test_claude_cannot_change_an_approved_variant(session): ...        # post_approved, chữ không đổi
def test_user_edits_after_unapprove(session): ...
def test_stale_revision_rejected_and_text_kept(session): ...           # draft_conflict, current_revision đúng
def test_two_saves_at_once_keep_one(): ...                             # hai thread thật, hai session_scope: một thắng, một draft_conflict
def test_mcp_hooks_without_the_chosen_one_clear_the_choice(session): ...
def test_revision_history_says_who_wrote(session): ...
def test_voice_example_pairs_claude_text_with_the_approved_text(session): ...
def test_similar_ignores_variants_of_the_same_post(session): ...
def test_similar_includes_archived_posts(session): ...
def test_variant_still_opens_after_page_unlinked(session): ...         # đọc được, lưu được, approve → fanpage_not_linked
def test_create_post_is_all_or_nothing(session): ...                   # bản thứ hai lỗi → không có bài nào
```

- [ ] **Step 2:** Chạy → FAIL. Viết code. Chạy → đạt. Commit `feat: bài viết và bản cho từng fanpage`.

### Task 5: Tài nguyên

**Files:**
- Create: `backend/bibi/services/assets.py`, `backend/bibi/media/__init__.py`, `backend/bibi/media/ffmpeg.py`
- Test: `backend/tests/integration/test_assets.py`

**Interfaces — Produces:**
- `media.ffmpeg.probe(path: Path) -> MediaInfo{type, mime, extension, width, height, duration_ms}`: gọi `ffprobe -v error -protocol_whitelist file -show_format -show_streams -of json`, không qua shell, hạn 20 giây. Chỉ nhận ảnh JPEG, PNG, WebP và MP4, MOV có luồng hình; còn lại → 422 `unsupported_media`. Máy không có `ffprobe` → 503 `ffprobe_missing` "Chưa có ffprobe, hãy cài bằng: brew install ffmpeg". Video xoay (rotation 90/270) thì đổi chỗ rộng và cao.
- `assets.create(session, product_id, original_name: str, stream: BinaryIO, actor) -> AssetOut`: chép vào `storage/tmp/`, dừng ngay khi vượt giới hạn (`MAX_IMAGE_BYTES = 30*1024**2`, `MAX_VIDEO_BYTES = 2*1024**3`) → 422 `file_too_large`; `probe`; chuyển sang `images/` hoặc `videos/` với tên `uuid4().hex` và đuôi theo nội dung. Mọi lỗi, kể cả lỗi database, đều dọn file. Không giữ khóa database trong lúc chép và đọc file.
- `list_all(session, product_id, archived=False, type=None, tag=None)`, `update` (tags), `archive`, `restore`, `file_of(session, id) -> tuple[Path, str]` (đường dẫn thật và mime).
- `original_name`: chỉ giữ phần tên sau `/` hoặc `\`, cắt còn 255 ký tự; trống → "Không tên".
- Nhật ký: `asset.create|update|archive|restore`, `details.name` là tên gốc.

- [ ] **Step 1:** Viết fixture tạo file thật bằng `ffmpeg -f lavfi -i testsrc=...` cho jpg, png, webp, mp4, mov. Viết test: đọc đúng kích thước và thời lượng; file chữ đặt tên `.jpg`, file rỗng, file cụt đầu, GIF, MP3 → `unsupported_media` và thư mục `storage` không còn file nào; JPG đặt tên `.mp4` → nhận là ảnh; tên `"../../Ảnh Tết 🎉.jpg"` → `original_name` là `"Ảnh Tết 🎉.jpg"` và file nằm trong `storage_dir`; ảnh quá 30 MB → `file_too_large`; sản phẩm đã lưu trữ → `product_archived`, không còn file.
- [ ] **Step 2:** Chạy → FAIL. Viết code. Chạy → đạt. Commit `feat: kho ảnh và video`.

### Task 6: API HTTP và MCP

**Files:**
- Create: `backend/bibi/api/{ideas,series,posts,assets}.py`
- Modify: `backend/bibi/main.py`, `backend/bibi/mcp_server.py`, `backend/pyproject.toml`, `backend/uv.lock`, `contracts/openapi.json`
- Test: `backend/tests/integration/test_content_api.py`, `backend/tests/integration/test_mcp.py`, `backend/tests/integration/test_contract.py` (chỉ khi cần)

**Interfaces — Produces (HTTP, `operation_id` kiểu camelCase như giai đoạn 1):**
- `GET|POST /api/products/{product_id}/ideas`, `PATCH /api/ideas/{idea_id}`, `POST /api/ideas/{idea_id}/archive|restore`
- `GET|POST /api/products/{product_id}/series`, `PATCH /api/series/{series_id}`, `POST .../archive|restore`, `PUT /api/series/{series_id}/order` (204)
- `GET /api/products/{product_id}/posts?archived&series_id`, `POST /api/products/{product_id}/posts`, `GET|PATCH /api/posts/{post_id}`, `POST .../archive|restore`, `POST /api/posts/{post_id}/variants`
- `PUT /api/variants/{variant_id}`, `DELETE /api/variants/{variant_id}?revision=`, `POST /api/variants/{variant_id}/approve|unapprove` (`RevisionInput`), `GET /api/variants/{variant_id}/revisions|similar`
- `GET /api/products/{product_id}/assets?archived&type&tag`, `POST /api/products/{product_id}/assets` (multipart, trường `file`), `PATCH /api/assets/{asset_id}`, `POST .../archive|restore`, `GET /api/assets/{asset_id}/file` (`Content-Type` theo mime đã lưu, `X-Content-Type-Options: nosniff`, hỗ trợ `Range`; file mất trên đĩa → 404 `not_found`)

**Interfaces — Produces (MCP):**
- `list_ideas(product_id)`, `create_idea(product_id, content, url=None)`, `list_series(product_id)`, `create_series(product_id, title, event=None, audience=None, storyline=None)`, `create_post(product_id, title, variants: list[VariantInput], series_id=None, idea_id=None) -> {post: PostDetail, similar: list[SimilarOut]}`, `list_posts(product_id, series_id=None)`, `get_post(post_id)`, `update_draft(variant_id, revision, body=None, hooks=None, type=None, asset_ids=None) -> {variant, similar}` (trường bỏ trống thì giữ nguyên), `get_voice_examples(product_id, fanpage_id=None)`, `list_assets(product_id)`.
- Sản phẩm, bài, chuỗi, ý tưởng, tài nguyên đã lưu trữ → `not_found`. Không có công cụ duyệt, bỏ duyệt, lưu trữ, xóa.
- `INSTRUCTIONS` nói thêm: đọc hồ sơ và `get_voice_examples` trước khi viết; mỗi fanpage một bản; đưa vài câu mở đầu để người dùng chọn; chỉ người dùng duyệt.

- [ ] **Step 1:** Viết test HTTP cho từng route qua server thật (fixture `api`), gồm tải file lên rồi tải về đúng từng byte, `Range` trả 206, và lỗi 404/409/422 đúng khuôn. Viết test MCP qua stdio thật: danh sách công cụ đúng như trên; một chuỗi 10 bài, mỗi bài hai fanpage; sửa bài đã duyệt → `post_approved`; `revision` cũ → `draft_conflict`; mục đã lưu trữ → `not_found`.
- [ ] **Step 2:** Chạy → FAIL. Viết code. `./dev contract`. Chạy → đạt. Commit `feat: API và MCP cho nội dung`.

### Task 7: Cổng backend (người quản lý làm)
- [ ] `./dev test` đạt toàn bộ; đọc lại diff chặng A; thử tay MCP và tải file trên `bibi_e2e`; xác nhận database `bibi` không có bảng mới.

# Chặng B. Frontend

Cùng kiểu với trang hiện có: `FormField`, `LoadError`, `useMutation`, khóa ô nhập trong lúc gửi, tải lại hỏng thì giữ nội dung trên màn hình, sản phẩm đã lưu trữ thì khóa nút ghi. `ProductPage` thêm bốn tab `product-tab-ideas|series|posts|assets`.

### Task 8: Ý tưởng, chuỗi bài, tài nguyên

**Files:**
- Create: `frontend/src/pages/{IdeasPage,SeriesPage,AssetsPage}.tsx`, `frontend/e2e/{ideas,series,assets}.spec.ts`, `frontend/e2e/media.ts` (tạo file thật bằng `ffmpeg`)
- Modify: `frontend/src/App.tsx`, `frontend/src/pages/{ProductPage,ActivityPage}.tsx`, `frontend/src/styles.css`, `frontend/playwright.config.ts` (`BIBI_STORAGE_DIR` là thư mục tạm)

- Ý tưởng: thêm, sửa, lưu trữ, xem mục đã lưu trữ, khôi phục; ghi rõ ý tưởng do Claude hay bạn thêm; link mở tab mới.
- Chuỗi bài: thêm, sửa, lưu trữ, khôi phục; mở một chuỗi thấy các bài theo thứ tự và nút "Lên", "Xuống".
- Tài nguyên: chọn nhiều file, tải lần lượt, mỗi file có kết quả riêng, một file lỗi không chặn file khác; lưới ảnh và video xem trước từ `/api/assets/{id}/file`; lọc loại; sửa tag; lưu trữ, khôi phục.
- Nhật ký: mỗi hành động mới có câu tiếng Việt riêng, không hiện mã.

- [ ] **Step 1:** Viết e2e cho từng luồng trên, kể cả trạng thái trống và file sai định dạng. → FAIL
- [ ] **Step 2:** Viết giao diện. `./dev e2e` các file này → đạt. Commit `feat: trang ý tưởng, chuỗi bài, tài nguyên`.

### Task 9: Bài viết

**Files:**
- Create: `frontend/src/pages/{PostsPage,PostEditorPage}.tsx`, `frontend/src/components/{VariantEditor,AssetPicker,VariantHistory}.tsx`, `frontend/e2e/posts.spec.ts`
- Modify: `frontend/src/App.tsx`, `frontend/src/pages/{IdeasPage,SeriesPage}.tsx`, `frontend/src/styles.css`

- Danh sách bài: tiêu đề, chuỗi, trạng thái từng fanpage; lọc theo chuỗi; thêm bài; lưu trữ, khôi phục. Từ một ý tưởng bấm "Viết bài" thì bài mới gắn với ý tưởng đó.
- Trang soạn `/products/:id/posts/:postId`: sửa tiêu đề và chuỗi; mỗi fanpage một tab; thêm bản (trống hoặc chép từ bản khác), bỏ bản nháp có hỏi lại. Trong mỗi bản: loại bài, các câu mở đầu và chọn một, thân bài, chọn tài nguyên và thứ tự, xem trước chữ cuối cùng, số ký tự.
- **Duyệt** bị khóa khi còn thay đổi chưa lưu, kèm câu giải thích; thiếu gì thì nói bằng chữ. Đã duyệt thì mọi ô bị khóa, có "Bỏ duyệt" và "Chép nội dung".
- Cảnh báo bài giống: tên bài, phần trăm, link tới bài đó; không chặn.
- Xung đột: báo Claude hoặc tab khác vừa sửa, giữ chữ đang gõ, có nút "Xem bản mới" và "Giữ chữ của tôi và lưu lại".
- Rời trang hay đổi tab khi chưa lưu: hỏi lại, như trang hồ sơ.

- [ ] **Step 1:** Viết e2e cho từng ý trên, với Claude ghi qua MCP thật (`e2e/mcp.ts`). → FAIL
- [ ] **Step 2:** Viết giao diện. `./dev e2e posts.spec.ts` → đạt. Commit `feat: trang soạn bài`.

### Task 10: Kiểm tra cuối
- [ ] e2e "Xong khi" số 1: từ ý tưởng tới chuỗi, hai bài, hai fanpage, ảnh, duyệt, chép nội dung, chỉ bằng thao tác trên website.
- [ ] README: phần nội dung, `ffprobe`, và câu "cập nhật code xong thì chạy lại `./dev` để database có bảng mới".
- [ ] `./dev test` và `./dev e2e` đạt; mọi `data-testid` đã được bấm. Commit `test: kiểm tra cuối giai đoạn 2`.
- [ ] Người dùng thử với Claude Code thật.
