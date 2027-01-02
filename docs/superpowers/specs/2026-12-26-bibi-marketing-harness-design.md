# Bibi: Website quản lý marketing Facebook, có MCP

**Mục tiêu:** một website duy nhất để quản lý sản phẩm, bài viết, ảnh/video, lịch đăng, số liệu và quảng cáo của nhiều fanpage. Website không có AI agent bên trong; khi cần AI viết hay nghiên cứu, Claude kết nối vào qua MCP. Bạn luôn là người quyết định cuối cùng.

**Trạng thái:** đã duyệt ngày 1/1/2027. Kế hoạch giai đoạn 1: `docs/superpowers/plans/2027-01-01-giai-doan-1-nen-tang.md`. Giai đoạn 1 đủ chi tiết để làm ngay; giai đoạn 2–7 đã chốt phạm vi và quy tắc, chi tiết màn hình viết khi tới lượt.

**Hiện trạng:** repo trống (chỉ có README), nên đây là xây mới. Máy đã có Node, pnpm, ffmpeg, Docker và `claude`.

## Mục lục
1. Các quyết định đã chốt, cách làm
2. Frontend, Backend và Facebook API làm gì
3. Image Service và Video Service
4. Cấu trúc thư mục
5. Cơ sở dữ liệu (ERD)
6. Các giai đoạn, những gì không làm
7. Chi tiết giai đoạn 1 và 2
8. Giới hạn từ Facebook, kiểm tra Facebook sớm, kế hoạch App Review, an toàn

## Các quyết định đã chốt
1. **Không có Harness Agent:** bỏ khung chat, vòng lặp agent, và lớp gọi AI viết chữ (Claude CLI, Codex CLI, Anthropic, OpenRouter, NVIDIA, 9router...). Đây là website bình thường: mọi việc đều làm tay được.
2. **Có MCP:** Claude Code hoặc Claude Desktop kết nối vào để đọc dữ liệu và tạo nháp.
3. **Ai dùng app?** Chỉ mình bạn, chạy trên máy bạn: không làm đăng nhập nhiều người dùng, không cần server.
4. **Ảnh/video AI:** Image Service và Video Service riêng, nhiều provider: OpenAI (chỉ ảnh), Seedance (video), Custom Provider, và template. Đây là nút bấm tạo media, không phải agent.
5. **Không quản lý tiền AI:** không theo dõi credit, không đặt ngân sách AI, không hỏi về chi phí trước khi tạo.
6. **Lập lịch bằng Facebook:** PC không giữ hẹn giờ đăng.
7. **OpenAPI là data contract** giữa frontend và backend; xem mục "Data contract (OpenAPI)".
8. **Backend trước, frontend sau:** ở mỗi giai đoạn, làm xong backend, qua unit test và integration test, chốt hợp đồng OpenAPI rồi mới làm frontend.
9. **Không mock:** không có mock data hay thành phần giả trong bất kỳ source code nào, kể cả test. Test chạy trên MySQL, API và MCP thật. Frontend kiểm bằng Playwright, bấm từng thành phần; còn sót thành phần chưa bấm thì bộ test báo lỗi.

**Điều thay đổi khi bỏ agent:** website không tự viết bài, tự nghiên cứu xu hướng hay tự tối ưu workflow. Những việc đó chỉ xảy ra khi bạn mở Claude và yêu cầu.

## Cách làm đề xuất
- **Công nghệ (đã chốt):** server Python, giao diện ReactJS, database MySQL. Tôi chọn thêm: FastAPI, Vite, MySQL chạy bằng Docker, file media lưu trên đĩa. Worker chạy nền chỉ thêm từ giai đoạn 3, khi có việc cần chạy nền.
- **Quan hệ dữ liệu:** Tài khoản FB → Fanpage ↔ Sản phẩm (nhiều-nhiều). Mỗi cặp có mục tiêu riêng, ví dụ page A từ vựng, page B IELTS. Chuỗi bài, campaign và tài nguyên gắn với sản phẩm và fanpage.
- **Bỏ "Project":** trước đây project có đúng một sản phẩm và dùng để chứa các chat. Không còn chat thì project trùng với sản phẩm, nên chỉ giữ **Sản phẩm**.
- **Hồ sơ sản phẩm:** tính cách, màu sắc, giọng văn, đối tượng. Bạn tự điền, hoặc Claude đề xuất nháp qua MCP; bạn sửa và áp dụng.
- **MCP server:** dùng chung quy tắc với website, chỉ chạy trên máy bạn, không vượt được bước duyệt.
- **Chế độ đăng cho từng fanpage:** *duyệt tay* (mặc định) hoặc *tự động* (bài Claude gửi kèm giờ vào thẳng lịch Facebook). "Đăng ngay" là nút trên website, chỉ bạn bấm được; Claude chỉ được lên lịch, sớm nhất 30 phút sau, để bạn còn kịp hủy.
- **Lịch:** bài được duyệt là gửi ngay sang lịch của Facebook, Facebook tự đăng đúng giờ kể cả khi máy bạn tắt. Sửa, dời hay hủy trong app thì cập nhật luôn bên Facebook.

## Frontend, Backend và Facebook API làm gì
Số trong ngoặc là giai đoạn, ví dụ (GĐ2). Phần của các giai đoạn sau sẽ được chốt chi tiết khi tới lượt.

### Tóm tắt
| | Làm | Không làm |
|---|---|---|
| **Frontend** (React) | Hiển thị, nhận thao tác, soạn và xem trước | Không gọi provider hay Facebook, không giữ key/token, không tự quyết quy tắc |
| **Backend** (Python) | Mọi quy tắc, dữ liệu, tạo media, nói chuyện với Facebook | Không gọi AI viết chữ, không giữ hẹn giờ đăng bài |
| **MCP** | Cho Claude đọc dữ liệu và tạo nháp; lên lịch bài ở page bạn đã bật tự động | Không áp dụng hồ sơ, không đăng ngay, không duyệt ads, không xóa, không đọc key |
| **Facebook API** | Giữ lịch, đăng đúng giờ, cung cấp số liệu, chạy ads | Không giữ lịch xa |

```
Bạn ────> Frontend ─HTTP──> Backend ─┐
                                     ├─> services ─> MySQL, file media, Keychain
Claude ─────stdio──> MCP server ─────┘      │
                                            ├─> Facebook API ─> Fanpage, Ads
                                            └─> OpenAI, Seedance, Custom (ảnh/video)
```

### 1. Frontend
| Màn hình | Làm gì | GĐ |
|---|---|---|
| **Sản phẩm** | Danh sách, tạo, lưu trữ; sửa hồ sơ, so nháp với bản đang dùng, áp dụng, khôi phục bản cũ; gắn fanpage và mục tiêu | 1 |
| **Fanpage** | Nhập tay tên và link (GĐ1); nút Kết nối Facebook, chọn page, trạng thái kết nối, chế độ đăng (GĐ3) | 1, 3 |
| **Cài đặt, nhật ký** | Đoạn cấu hình MCP để dán (GĐ1); provider ảnh/video và key (GĐ4); việc bạn và Claude đã làm | 1, 4 |
| **Kho ý tưởng** | Thả câu, link hoặc ảnh; biến thành bài nháp | 2 |
| **Chuỗi bài** | Chủ đề, sự kiện, đối tượng, mạch truyện; thêm, đổi thứ tự bài | 2 |
| **Trình sửa bài** | Sửa chữ, chọn câu mở đầu, gắn media, phiên bản cho từng page, xem trước kiểu Facebook, cảnh báo chữ trùng bài cũ; nút Duyệt | 2 |
| **Kho tài nguyên** | Tải lên, tìm, gắn nhãn ảnh/video theo sản phẩm | 2 |
| **Lịch** | Xem tháng/năm, kéo thả đổi giờ, màu theo trạng thái, nút dừng khẩn cấp (GĐ3); views từng bài (GĐ5) | 3, 5 |
| **Xưởng ảnh/video** | Chọn provider, xem các phương án, chọn ảnh bìa, sửa tay hoặc áp dụng | 4 |
| **Dashboard** | Biểu đồ theo page, bài, sản phẩm; báo cáo tuần; giờ đăng gợi ý; bài nên làm mới | 5 |
| **Xu hướng** | Danh sách xu hướng kèm điểm hợp và nguồn; biến thành bài | 6 |
| **Quảng cáo** | Budget, tệp khách, địa điểm, lịch chạy; xem toàn bộ kế hoạch rồi duyệt; bật/dừng; kết quả | 7 |

**Quy tắc:** kiểm tra ô nhập ở frontend chỉ để báo sớm, backend luôn kiểm tra lại. Key chỉ được gửi đi một lần lúc lưu và không bao giờ hiện lại.

### 2. Backend
#### API (FastAPI)
| Nhóm | Việc | GĐ |
|---|---|---|
| `/products`, `/profiles` | Tạo, sửa, lưu trữ sản phẩm; nháp, áp dụng, khôi phục hồ sơ | 1 |
| `/fanpages`, `/activity` | Fanpage và mục tiêu theo sản phẩm; nhật ký | 1 |
| `/ideas`, `/series`, `/posts`, `/assets` | Ý tưởng, chuỗi, bài và phiên bản theo page, media | 2 |
| `/facebook`, `/schedule`, `/settings` | Đăng nhập, chọn page; duyệt, dời, hủy; dừng khẩn cấp | 3 |
| `/images`, `/videos`, `/media-providers` | Tạo, sửa ảnh và video, xem trạng thái; khai báo và thử provider | 4 |
| `/insights`, `/reports` | Số liệu, báo cáo tuần, gợi ý | 5 |
| `/trends` | Xu hướng và điểm hợp | 6 |
| `/ads` | Kế hoạch, duyệt, bật/dừng, kết quả | 7 |

#### Data contract (OpenAPI)
`contracts/openapi.json` là bản hợp đồng duy nhất giữa hai bên: có những đường dẫn nào, gửi gì, nhận gì, lỗi trông ra sao.

```
schemas.py + api/ ──xuất──> contracts/openapi.json ──sinh──> frontend/src/api/schema.d.ts
   (Pydantic)                  (commit vào git)                 (không sửa tay)
```
- **Nguồn gốc là code backend:** FastAPI tạo OpenAPI từ khuôn Pydantic, nên không phải viết YAML tay và hợp đồng không lệch với server. Cách ngược lại (viết YAML trước) hợp khi hai nhóm làm song song; ở đây chỉ thêm việc.
- **Frontend không tự khai báo kiểu dữ liệu của API:** `openapi-typescript` sinh kiểu, `openapi-fetch` gọi API theo kiểu đó. Backend đổi tên trường thì frontend báo lỗi lúc kiểm tra kiểu, không đợi tới lúc chạy.
- **Khai báo đủ:** mọi endpoint có `operation_id` cố định, kiểu trả về, và lỗi theo một khuôn chung `{code, message, details}`. Nội dung hồ sơ sản phẩm cũng có kiểu rõ ràng, không để JSON tự do.
- **Cập nhật:** một lệnh `./dev contract` xuất hợp đồng và sinh lại kiểu. Có test báo lỗi nếu quên chạy. Thay đổi hợp đồng nhìn thấy được trong git diff.
- **Xem và thử:** trang `/docs` của FastAPI, chỉ mở trên máy bạn.
- **MCP** có khuôn công cụ riêng theo chuẩn MCP, nhưng dùng chung `schemas.py`, nên dữ liệu vẫn thống nhất.

#### Services: nơi giữ mọi quy tắc
**Quyền của Claude qua MCP**
- Chỉ tạo và sửa nháp. Bài đã duyệt thì Claude không sửa được nữa.
- Chỉ bạn, trên website, mới áp dụng hồ sơ, đăng ngay, duyệt và bật ads.

**Trạng thái bài**
| Trạng thái | Nghĩa | Đi tiếp tới |
|---|---|---|
| Nháp | Đang soạn; có thể kèm giờ đề xuất | Đã duyệt |
| Đã duyệt | Chờ gửi. Còn quá 30 ngày thì lịch hiện là "Dự kiến" | Đang gửi, Lỡ giờ, Đã hủy |
| Đang gửi | Đã bắt đầu gọi Facebook | Đã lên lịch, Đã đăng, Lỗi, Không rõ |
| Không rõ | Mất kết nối giữa chừng, chưa biết Facebook đã nhận chưa | Đã lên lịch, Đã đăng, hoặc về Đã duyệt |
| Đã lên lịch | Facebook đang giữ | Đã đăng, Lỗi, Đã hủy; về Nháp khi dừng khẩn cấp |
| Lỡ giờ | Tới giờ mà chưa gửi được (máy tắt, mất mạng) | Bạn chọn giờ mới hoặc hủy |
| Đã đăng, Lỗi, Đã hủy | Kết thúc; Lỗi có lý do và nút Thử lại | |

- **Không đăng trùng:** lưu "Đang gửi" trước khi gọi Facebook. Ở trạng thái "Không rõ", app đọc lại bài và lịch trên page; tìm thấy thì ghép vào, không chắc thì hỏi bạn. App không bao giờ tự gửi lại.
- **Không đăng muộn:** bài "Lỡ giờ" không tự đăng, vì nội dung sự kiện có thể đã hết hợp.
- **Sửa bài đã lên lịch:** gửi thay đổi sang Facebook trước, thành công mới lưu. Thất bại thì giữ bản cũ và báo lỗi, để app và Facebook không lệch nhau.
- **Dừng khẩn cấp:** chặn ngay mọi lần gửi mới, rồi hủy từng bài đang nằm trong lịch Facebook và đưa về Nháp. Bài nào không hủy được thì hiện link để bạn xóa tay. Chỉ chạy được khi máy bật và có mạng.
- **Ads:** duyệt gắn với đúng nội dung đã xem; sửa budget, tệp khách, lịch hay nội dung thì phải duyệt lại.

#### Worker: việc chạy nền (từ GĐ3)
| Việc | Khi nào | GĐ |
|---|---|---|
| Gửi bài sang lịch Facebook | Ngay khi duyệt; bài "Dự kiến" khi còn dưới 30 ngày (reels: 29 ngày) | 3 |
| Đọc lại trạng thái từ Facebook | Khi mở app và định kỳ lúc app chạy | 3 |
| Chạy Image Service, Video Service; hỏi trạng thái, tải kết quả, chuyển chuẩn bằng ffmpeg | Theo yêu cầu | 4 |
| Lưu số liệu | Mỗi ngày; máy tắt thì lấy bù khi mở lại, trong phạm vi Facebook còn cho lấy | 5 |
| Tổng hợp báo cáo tuần (tính từ số liệu, không dùng AI) | Định kỳ lúc app chạy | 5 |

Worker tìm việc trong chính bảng `post_variants` và `media_jobs`, nên không cần Redis, Celery hay bảng hàng đợi riêng. Chỉ chạy một worker; khởi động lại thì bài "Đang gửi" dở chuyển thành "Không rõ".

#### Phần còn lại
- **Lớp Facebook:** nơi duy nhất gọi Facebook; đổi phiên bản API chỉ sửa ở đây.
- **Image Service, Video Service:** xem mục riêng bên dưới.
- **Lưu trữ:** dữ liệu trong MySQL, media trên đĩa, key và token trong Keychain.

### 3. Facebook API
Tài liệu Meta hiện ở phiên bản v27.0. "Page" trong bảng là ID của fanpage.

#### Kết nối (GĐ3)
| Việc | Gọi | Ghi chú |
|---|---|---|
| Đăng nhập | Facebook Login | Bạn cấp quyền; mỗi tài khoản FB làm một lần |
| Đổi sang token dài hạn | `GET /oauth/access_token` | Token người dùng [khoảng 60 ngày](https://developers.facebook.com/documentation/facebook-login/guides/access-tokens/get-long-lived); gọi từ backend vì cần App Secret |
| Lấy danh sách page | `GET /{user}/accounts` | Trả về token riêng từng page; token dài hạn của page không có ngày hết hạn nhưng vẫn có thể bị thu hồi |

#### Đăng bài và lịch (GĐ3)
| Việc | Gọi | Ghi chú |
|---|---|---|
| Bài chữ/link | `POST /{page}/feed` | Lên lịch: `published=false` + `scheduled_publish_time` |
| Một hoặc nhiều ảnh | `POST /{page}/photos`, rồi `/feed` với `attached_media` | Ảnh cho bài lên lịch [cần `temporary=true`](https://developers.facebook.com/docs/graph-api/reference/page/photos); ảnh chưa dùng bị xóa sau khoảng 24 giờ, nên backend tải ảnh ngay trước khi lên lịch |
| Video | `POST /{page}/videos` | [Có hỗ trợ lên lịch](https://developers.facebook.com/docs/graph-api/reference/page/videos/) |
| Reels | `POST /{page}/video_reels` (bắt đầu) → tải lên `rupload.facebook.com` → `video_reels` (kết thúc) | `video_state=SCHEDULED` để lên lịch. [Chuẩn](https://developers.facebook.com/documentation/video-api/guides/reels-publishing): 9:16, 3–90 giây, tối thiểu 540×960; 30 reels/24 giờ |
| Đọc lịch | `GET /{page}/scheduled_posts` | So với lịch trong app |
| Sửa, dời giờ | `POST /{post}` | [Chỉ sửa được bài do chính app tạo](https://developers.facebook.com/documentation/pages-api/posts) |
| Hủy, xóa | `DELETE /{post}` | |

Bài bạn đăng thẳng trên Facebook vẫn hiện trong lịch của app, nhưng chỉ xem, không sửa.

#### Số liệu (GĐ5)
| Việc | Gọi | Dùng |
|---|---|---|
| Số liệu page | `GET /{page}/insights` | `page_media_view`, `page_follows`, `page_post_engagements` |
| Số liệu bài | `GET /{post}/insights` | `post_media_view`, lượt cảm xúc, lượt xem video |

Không dùng các chỉ số impressions/reach cũ vì [Meta đã bỏ](https://developers.facebook.com/documentation/pages-api/platforminsights/page/deprecated-metrics).

Số liệu reels và video lấy qua `/{video}/video_insights`. Facebook [giữ số liệu page công khai 2 năm](https://developers.facebook.com/documentation/pages-api/platforminsights/page), nên app tự lưu để xem được lâu hơn.

#### Quảng cáo (GĐ7)
| Bước | Gọi | Nội dung |
|---|---|---|
| 1. Campaign | `POST /act_{id}/campaigns` | Mục tiêu, `lifetime_budget`, `status=PAUSED`, khai báo `special_ad_categories` (bắt buộc) |
| 2. Ad set | `POST /act_{id}/adsets` | Tệp khách, địa điểm, ngày bắt đầu và kết thúc |
| 3. Creative | `POST /act_{id}/adcreatives` | Dùng bài có sẵn qua [`object_story_id`](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-creative) |
| 4. Ad | `POST /act_{id}/ads` | Nối ad set với creative, `PAUSED` |
| 5. Bật | `POST` đổi trạng thái sang `ACTIVE` | Chỉ sau khi bạn duyệt; Facebook còn xét duyệt riêng |
| 6. Kết quả | `GET .../insights` | Chi tiêu, hiển thị, click |

#### Quyền cần xin
| Quyền | Để làm gì | GĐ |
|---|---|---|
| `pages_show_list`, `pages_read_engagement` | Thấy page, đọc bài | 3 |
| `pages_manage_posts` | Tạo, lên lịch, sửa, xóa bài | 3 |
| `publish_video` | Chưa chắc cần: hướng dẫn đăng bài có nhắc cho video, nhưng mô tả quyền chỉ nói tới phát trực tiếp. Chốt ở bước kiểm tra Facebook | 3 |
| `read_insights` | Số liệu page | 5 |
| `ads_read`, `ads_management` | Đọc và quản lý ads | 7 |

App chỉ mình bạn dùng: theo Meta, [Standard Access là đủ khi người dùng có vai trò trong app](https://developers.facebook.com/documentation/development/graph-api/overview/access-levels). Việc này có đủ để bài hiện công khai mà không cần App Review hay không thì còn phải thử, xem "Kiểm tra Facebook sớm". Nếu nối nhiều tài khoản FB, mỗi tài khoản phải được thêm vai trò trong app Meta của bạn. [Hướng dẫn đăng bài](https://developers.facebook.com/documentation/pages-api/posts) còn liệt kê `pages_manage_engagement` và `pages_read_user_engagement`; app không dùng bình luận nên chỉ xin thêm nếu bước kiểm tra Facebook cho thấy bắt buộc.

Token người dùng hết hạn sau khoảng 60 ngày. Đăng bài dùng token của page nên không bị ảnh hưởng, còn **ads dùng token người dùng nên bạn phải kết nối lại khoảng hai tháng một lần**. Trang Fanpage và Quảng cáo ghi rõ ngày hết hạn.

#### Facebook không làm giúp được
- Nhận lịch xa hơn 30 ngày cho bài thường: app giữ ở "Dự kiến".
- Tìm bài viral trên toàn Facebook: dùng nguồn khác ở GĐ6.
- Chống đăng trùng: tôi không thấy cơ chế nào trong tài liệu đã đọc, nên backend tự lo.

### Ví dụ: một bài từ ý tưởng tới số liệu
| Bước | Frontend | Backend | Facebook |
|---|---|---|---|
| 1. Ý tưởng | Bạn thả một câu | Lưu ý tưởng; Claude đọc qua MCP, viết và lưu nháp cho từng page | |
| 2. Sửa | Hiện xem trước, bạn sửa | Lưu bản mới, giữ cả bản trước khi sửa làm mẫu giọng văn | |
| 3. Duyệt | Bạn chọn giờ, bấm Duyệt | Kiểm tra quy tắc, tải ảnh, gửi lịch | Nhận và giữ lịch |
| 4. Tới giờ | Có thể đang tắt | Có thể đang tắt | Tự đăng |
| 5. Mở app lại | Hiện "Đã đăng" | Đọc lại trạng thái, lấy số liệu | Trả trạng thái và số liệu |
| 6. Cuối tuần | Hiện báo cáo | Tổng hợp số liệu tuần; Claude thêm nhận xét qua MCP nếu bạn nhờ | |

## Image Service và Video Service (GĐ4)
Hai service riêng trong backend. Phần còn lại của app chỉ gọi hai service này, không biết provider nào đứng sau, nên đổi provider không đổi workflow.

```
Trình sửa bài / Xưởng / MCP
        │
        ├─> Image Service ─> OpenAI │ Custom │ Template
        └─> Video Service ─> Seedance │ Custom │ Template
                 │
                 └─> kiểm tra + ffmpeg ─> Kho tài nguyên ─> bài viết
```

### Provider
| Provider | Ảnh | Video | Ghi chú |
|---|---|---|---|
| **OpenAI API** ("ChatGPT API") | Có | **Không** | OpenAI [đã đóng Videos API và Sora ngày 24/9/2026](https://developers.openai.com/api/docs/deprecations), không có bản thay thế. Cần API key; gói ChatGPT trả tháng không dùng thay được |
| **Seedance** (BytePlus ModelArk) | Không | Có | Bản 2.5 như bạn chọn; [đã có thêm 2.6](https://ai.byteplus.com/ark/region:ap-southeast-1/docs/seedance-2-5-and-2-6), đổi bằng cách chọn model trong cài đặt |
| **Custom Provider** | Có | Có | Bạn tự khai báo, xem bên dưới |
| **Template** (chạy trên máy) | Có | Có | Mẫu HTML/SVG có sẵn, hoặc Claude viết và gửi qua MCP; trình duyệt + ffmpeg dựng thành ảnh/video. Khi dựng, tắt JavaScript và chặn mạng. Hợp với bài nhiều chữ |

Tên model là ô cài đặt, không viết cứng trong code, vì các hãng đổi model liên tục.

### Image Service
| Việc | Chi tiết |
|---|---|
| Tạo ảnh mới | Từ bài viết hoặc mô tả; 1–4 phương án mỗi lần |
| Sửa ảnh | Mô tả chỗ cần sửa, giữ phần còn lại |
| Theo ảnh mẫu | Dùng ảnh sản phẩm hoặc logo trong kho làm mẫu |
| Chèn chữ và logo | App đặt bằng template lên trên ảnh AI, để đúng dấu tiếng Việt, đúng font, đúng màu; sửa chữ không phải tạo lại ảnh |
| Đổi khổ | Vuông 1:1, dọc 4:5, reels 9:16, ngang 16:9 |

**OpenAI:** tạo bằng `POST /v1/images/generations`, sửa hoặc dùng ảnh mẫu bằng `POST /v1/images/edits`. Ảnh trả về dạng base64. [Kích thước](https://developers.openai.com/api/docs/guides/image-generation) phải chia hết cho 16, mỗi cạnh tối đa 3840. Một ảnh phức tạp có thể mất tới 2 phút.

### Video Service
| Việc | Chi tiết |
|---|---|
| Từ kịch bản | Bạn nhập các cảnh, hoặc Claude chia bài thành cảnh qua MCP; bạn sửa trước khi tạo |
| Từ ảnh | Lấy ảnh đã chọn làm khung hình đầu |
| Theo mẫu | Ảnh, video hoặc âm thanh mẫu để giữ phong cách |
| Ghép và hoàn thiện | Nối cảnh, chèn phụ đề, logo, nhạc bạn cung cấp; xuất đúng chuẩn reels |
| Ảnh bìa | Trích khung hình hoặc gọi Image Service |

**Seedance:** `POST https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks`, nhận mã việc rồi hỏi trạng thái mỗi 30 giây.
- Mỗi lần 4–30 giây, có 9:16 và 1080p, có thể kèm âm thanh. Reels dài hơn 30 giây thì tạo nhiều cảnh rồi ghép.
- Khi dùng ảnh làm khung đầu, Seedance lấy tỷ lệ theo ảnh, nên app cắt ảnh về 9:16 trước.
- Ảnh mẫu gửi thẳng từ máy bằng base64, mỗi ảnh dưới 30 MB. Video mẫu cần link công khai; bản đầu chưa hỗ trợ video mẫu từ máy.
- Link kết quả **chỉ sống 24 giờ**, nên app tải về ngay khi xong.
- Ảnh có mặt người thật có thể bị chặn; phải dùng người đã được cấp phép hoặc nhân vật có sẵn của họ.

### Custom Provider
Bạn khai báo trong Cài đặt, không cần sửa code. Có hai kiểu:
1. **Tương thích OpenAI** (chỉ ảnh): nhập base URL, key, tên model.
2. **HTTP tự khai báo** (ảnh và video): nhập link gửi yêu cầu, header, mẫu JSON có chỗ điền `{{prompt}}`, `{{ratio}}`, `{{duration}}`, `{{image}}`; vị trí của kết quả hoặc mã việc trong JSON trả về; link hỏi trạng thái và các giá trị "xong", "lỗi".

Nút **Thử** tạo một kết quả mẫu và hiện nguyên phản hồi để bạn chỉnh. API có cách ký hay luồng quá khác thì cần viết adapter riêng.

### Luồng chung
1. Bạn viết prompt, hoặc Claude viết qua MCP.
2. App ghép thêm màu sắc, tính cách, điều cấm trong hồ sơ sản phẩm theo mẫu cố định; bạn xem và sửa được prompt cuối.
3. Tạo job, gọi provider, lưu mã việc ngay. Tắt app giữa chừng thì lần sau hỏi tiếp mã đó, không tạo lại từ đầu.
4. Tải file về, kiểm tra loại file, kích thước, thời lượng; đổi sang chuẩn Facebook nếu cần.
5. Lưu vào kho tài nguyên kèm provider, model, prompt và ảnh mẫu đã dùng, để tạo lại hoặc làm biến thể.
6. Bạn chọn phương án, hoặc bật "tự áp dụng" cho từng chuỗi bài.

**Khi lỗi:** hiện lý do từ provider (sai key, nội dung bị chặn, quá giờ) và nút Thử lại hoặc Đổi provider. App không tự đổi provider. Thời gian chờ: ảnh 5 phút, video 60 phút.

**Giao tiếp trong code:** mỗi adapter có `capabilities()` (làm được gì, tỷ lệ, thời lượng), `submit()`, `poll()`, `cancel()`. Provider trả ngay kết quả như OpenAI thì `submit()` trả luôn file. Giao diện chỉ hiện lựa chọn mà provider hỗ trợ.

**Dữ liệu:** `media_providers`, `media_jobs`, `assets`; xem mục "Cơ sở dữ liệu (ERD)".

**Dựng template:** dùng Chromium của Playwright.

**MCP có thêm:** `generate_image`, `generate_video`, `get_media_job`.

**Xong khi:**
1. Cùng một yêu cầu ảnh chạy được qua OpenAI và một provider khác; cùng một yêu cầu video chạy được qua Seedance và một provider khác.
2. Thêm được một Custom Provider từ giao diện mà không sửa code.
3. Một ý tưởng ra được ảnh và reels 9:16 đúng màu sản phẩm, chữ tiếng Việt đúng dấu, đạt chuẩn của Facebook.
4. Tắt app lúc đang tạo video, mở lại vẫn nhận được đúng video đó.

## Cấu trúc thư mục

### Giai đoạn 1: tạo đầy đủ các file này
```
bibi/
├── README.md                      # cách cài, chạy, nối MCP
├── CLAUDE.md
├── .gitignore                     # .env, storage/, node_modules/, .venv/
├── .env.example                   # mẫu cấu hình
├── compose.yaml                   # MySQL, chỉ nghe 127.0.0.1
├── dev                            # bật tất cả; `./dev contract` cập nhật hợp đồng
├── contracts/
│   └── openapi.json               # data contract, sinh từ backend, có commit
│
├── backend/
│   ├── pyproject.toml             # thư viện, cấu hình pytest
│   ├── uv.lock
│   ├── alembic.ini
│   ├── migrations/
│   │   ├── env.py
│   │   ├── script.py.mako
│   │   └── versions/
│   │       └── 0001_initial.py    # các bảng của giai đoạn 1
│   ├── bibi/
│   │   ├── __init__.py
│   │   ├── main.py                # khởi động FastAPI, kiểm tra Host/Origin
│   │   ├── config.py              # đọc .env
│   │   ├── db.py                  # kết nối và phiên làm việc MySQL
│   │   ├── models.py              # các bảng SQLAlchemy
│   │   ├── schemas.py             # khuôn Pydantic: hồ sơ, dữ liệu vào/ra
│   │   ├── errors.py              # lỗi chung: xung đột, không tìm thấy...
│   │   ├── export_openapi.py      # ghi contracts/openapi.json
│   │   ├── mcp_server.py          # công cụ cho Claude
│   │   ├── api/                   # chỉ nhận, kiểm tra, gọi services
│   │   │   ├── __init__.py
│   │   │   ├── products.py
│   │   │   ├── profiles.py        # nháp, áp dụng, khôi phục
│   │   │   ├── fanpages.py        # fanpage và mục tiêu theo sản phẩm
│   │   │   ├── activity.py
│   │   │   └── mcp_config.py      # cấu hình MCP cho trang Cài đặt
│   │   └── services/              # mọi quy tắc, dùng chung cho API và MCP
│   │       ├── __init__.py
│   │       ├── products.py
│   │       ├── profiles.py        # phiên bản, một nháp, chống ghi đè
│   │       ├── fanpages.py
│   │       └── activity.py
│   └── tests/
│       ├── conftest.py            # MySQL và uvicorn thật, database bibi_test
│       ├── unit/
│       │   └── test_schemas.py
│       └── integration/
│           ├── test_database.py   # ràng buộc của MySQL
│           ├── test_products.py  test_profiles.py  test_fanpages.py  test_activity.py
│           ├── test_api.py
│           ├── test_contract.py   # openapi.json khớp với code
│           ├── test_mcp.py        # giới hạn quyền
│           └── test_security.py   # Host/Origin
│
├── frontend/
│   ├── package.json
│   ├── pnpm-lock.yaml
│   ├── tsconfig.json
│   ├── vite.config.ts
│   ├── playwright.config.ts
│   ├── index.html
│   ├── src/
│   │   ├── main.tsx
│   │   ├── App.tsx                # khung trang và đường dẫn
│   │   ├── styles.css
│   │   ├── api/
│   │   │   ├── client.ts          # gọi backend theo kiểu đã sinh, xử lý lỗi chung
│   │   │   └── schema.d.ts        # sinh từ openapi.json, không sửa tay
│   │   ├── pages/
│   │   │   ├── ProductsPage.tsx   # danh sách, tạo mới
│   │   │   ├── ProductPage.tsx    # hồ sơ, phiên bản, fanpage của sản phẩm
│   │   │   ├── FanpagesPage.tsx
│   │   │   ├── ActivityPage.tsx
│   │   │   └── SettingsPage.tsx   # đoạn cấu hình MCP
│   │   └── components/
│   │       ├── Sidebar.tsx
│   │       ├── ProfileEditor.tsx  # sửa nháp, áp dụng, bỏ nháp
│   │       ├── ProfileHistory.tsx # bản cũ, khôi phục
│   │       └── ProductFanpages.tsx
│   └── e2e/
│       ├── fixtures.ts            # ghi lại thành phần đã bấm
│       ├── coverage.teardown.ts   # báo lỗi nếu còn thành phần chưa bấm
│       ├── mcp.ts                 # gọi MCP server thật
│       └── shell, products, fanpages, profile, activity (.spec.ts)
│
└── docs/superpowers/
    ├── specs/                     # thiết kế
    └── plans/                     # kế hoạch triển khai
```

### Giai đoạn sau: dự kiến, chốt lại khi tới lượt
Mỗi giai đoạn còn thêm migration, test, công cụ MCP và cập nhật `contracts/openapi.json`.
```
backend/bibi/
├── worker.py  secrets.py  logs.py                   # GĐ3: việc nền, Keychain, lọc key khỏi log
├── api/ và services/              # cùng tên file ở hai thư mục
│   ├── ideas.py  series.py  posts.py  assets.py     # GĐ2
│   ├── facebook.py  schedule.py  settings.py         # GĐ3
│   ├── images.py  videos.py  media_providers.py     # GĐ4
│   ├── insights.py  reports.py                      # GĐ5
│   ├── trends.py                                    # GĐ6
│   └── ads.py                                       # GĐ7
├── facebook/                      # nơi duy nhất gọi Facebook
│   ├── client.py  auth.py  publishing.py            # GĐ3
│   ├── insights.py                                  # GĐ5
│   └── ads.py                                       # GĐ7
└── media/                         # adapter ảnh/video, GĐ4
    ├── base.py                    # capabilities, submit, poll, cancel
    ├── openai_images.py  seedance.py
    ├── custom_http.py  template.py
    └── ffmpeg.py                  # GĐ3: kiểm tra chuẩn video; GĐ4: ghép cảnh, phụ đề, đổi chuẩn

frontend/src/pages/
├── IdeasPage.tsx  SeriesPage.tsx  PostEditorPage.tsx  AssetsPage.tsx   # GĐ2
├── SchedulePage.tsx                                 # GĐ3
├── MediaStudioPage.tsx                              # GĐ4
├── DashboardPage.tsx                                # GĐ5
├── TrendsPage.tsx                                   # GĐ6
└── AdsPage.tsx                                      # GĐ7

storage/                           # không commit, từ GĐ2
├── images/
├── videos/
└── tmp/
```

## Cơ sở dữ liệu (ERD)

### Giai đoạn 1: tạo đúng các bảng này
```mermaid
erDiagram
    products ||--o{ product_profiles : "có các phiên bản"
    products ||--o{ product_fanpages : "gắn với"
    fanpages ||--o{ product_fanpages : "gắn với"

    products {
        bigint id PK
        varchar name
        text description "có thể trống"
        varchar url "có thể trống"
        int profile_revision "bộ đếm, chỉ tăng"
        datetime archived_at "trống = đang dùng"
        datetime created_at
        datetime updated_at
    }
    product_profiles {
        bigint id PK
        bigint product_id FK
        int version "trống khi là nháp"
        enum status "draft, active, old"
        json content "theo khuôn Pydantic"
        int revision "tăng mỗi lần sửa nháp"
        enum source "user, mcp"
        varchar live_key "cột tự tính"
        datetime applied_at "trống khi là nháp"
        datetime created_at
        datetime updated_at
    }
    fanpages {
        bigint id PK
        varchar name
        varchar url
        text notes "có thể trống"
        datetime archived_at "trống = đang dùng"
        datetime created_at
        datetime updated_at
    }
    product_fanpages {
        bigint id PK
        bigint product_id FK
        bigint fanpage_id FK
        text goal
        text audience "có thể trống"
        datetime created_at
        datetime updated_at
    }
    activity_log {
        bigint id PK
        enum actor "user, mcp"
        varchar action
        varchar entity_type
        bigint entity_id "không dùng khóa ngoại"
        json details "có thể trống"
        datetime created_at
    }
```

**Ràng buộc do database giữ, không chỉ do code:**
- `product_fanpages`: duy nhất theo (`product_id`, `fanpage_id`).
- `product_profiles`: duy nhất theo (`product_id`, `version`), và theo (`product_id`, `live_key`). `live_key` bằng `status` khi là `draft` hoặc `active`, còn `old` thì để trống. Nhờ vậy mỗi sản phẩm có tối đa một nháp và một bản đang dùng, còn bản cũ thì không giới hạn.
- Khóa ngoại chặn xóa dòng đang được dùng (`RESTRICT`).

**Cách dùng:**
- **Áp dụng** cấp số `version` kế tiếp, chuyển bản đang dùng sang `old`, trong cùng một lần ghi. **Khôi phục** tạo phiên bản mới từ nội dung bản cũ, không động tới nháp. **Bỏ nháp** xóa hẳn dòng nháp.
- **`revision`** để phát hiện xung đột: Claude phải gửi lại số đã đọc; khác số hiện tại thì từ chối. Số lấy từ bộ đếm `products.profile_revision`, không đếm lại từ đầu khi bỏ nháp, nên số cũ không bao giờ trùng với nháp mới.
- **`activity_log`** không nối khóa ngoại vì ghi về nhiều loại đối tượng.
- Xóa sản phẩm hay fanpage trong app là lưu trữ (`archived_at`), khôi phục được. Thời gian lưu UTC, hiển thị giờ Việt Nam. Chữ dùng `utf8mb4` để giữ emoji.

### Giai đoạn 2–7: dự kiến, chốt lại khi tới lượt
Sơ đồ chỉ ghi các trường quan trọng; `products` và `fanpages` là hai bảng ở trên.
```mermaid
erDiagram
    products ||--o{ ideas : "GĐ2"
    products ||--o{ series : "GĐ2"
    products ||--o{ posts : "GĐ2"
    products ||--o{ assets : "GĐ2"
    series |o--o{ posts : "gồm"
    ideas |o--o{ posts : "sinh ra"
    posts ||--o{ post_variants : "mỗi page một bản"
    fanpages ||--o{ post_variants : "đăng lên"
    post_variants ||--o{ post_revisions : "lịch sử sửa"
    post_variants ||--o{ post_variant_assets : "đính kèm"
    assets ||--o{ post_variant_assets : "được dùng"
    fb_accounts |o--o{ fanpages : "GĐ3 quản lý"
    media_providers ||--o{ media_jobs : "GĐ4 chạy"
    media_jobs |o--o{ assets : "tạo ra"
    products ||--o{ media_jobs : "GĐ4"
    post_variants |o--o{ media_jobs : "tự áp dụng vào"
    fanpages ||--o{ page_metrics : "GĐ5"
    fanpages ||--o{ weekly_reports : "GĐ5"
    post_variants ||--o{ post_metrics : "GĐ5"
    trends ||--o{ trend_products : "GĐ6"
    products ||--o{ trend_products : "điểm hợp"
    trends |o--o{ ideas : "gợi ý"
    fb_accounts ||--o{ ad_accounts : "GĐ7"
    ad_accounts ||--o{ ad_campaigns : "GĐ7"
    products |o--o{ ad_campaigns : "có thể không gắn"
    post_variants |o--o{ ad_campaigns : "dùng làm quảng cáo"
    ad_campaigns ||--o{ ad_metrics : "GĐ7"

    ideas {
        bigint id PK
        bigint product_id FK
        bigint trend_id FK
        text content
        varchar url
    }
    series {
        bigint id PK
        bigint product_id FK
        varchar title
        varchar event "Tết, Noel..."
        text storyline
    }
    posts {
        bigint id PK
        bigint product_id FK
        bigint series_id FK
        bigint idea_id FK
        int position "thứ tự trong chuỗi"
        varchar title
    }
    post_variants {
        bigint id PK
        bigint post_id FK
        bigint fanpage_id FK
        text body
        enum type "text, photo, video, reel"
        json hooks "các phương án câu mở đầu"
        enum status "xem bảng Trạng thái bài"
        datetime scheduled_at
        datetime approved_at
        varchar fb_post_id
        text error
    }
    post_revisions {
        bigint id PK
        bigint post_variant_id FK
        text body
        enum source "user, mcp"
    }
    assets {
        bigint id PK
        bigint product_id FK
        bigint media_job_id FK
        enum type "image, video"
        varchar file_path
        json tags
        int width
        int height
        int duration_ms
    }
    post_variant_assets {
        bigint post_variant_id PK, FK
        bigint asset_id PK, FK
        int position
    }
    fb_accounts {
        bigint id PK
        varchar fb_user_id
        varchar name
        varchar keychain_name "không chứa token"
    }
    media_providers {
        bigint id PK
        varchar name
        varchar type
        varchar base_url
        varchar model
        json config
        varchar keychain_name "không chứa key"
    }
    media_jobs {
        bigint id PK
        bigint provider_id FK
        bigint product_id FK
        bigint post_variant_id FK
        enum kind "image, video"
        text prompt
        json request
        varchar external_id "mã việc của provider"
        enum status
        text error
    }
    page_metrics {
        bigint id PK
        bigint fanpage_id FK
        date day
        varchar metric
        bigint value
    }
    post_metrics {
        bigint id PK
        bigint post_variant_id FK
        date day
        varchar metric
        bigint value
    }
    trends {
        bigint id PK
        varchar title
        text summary
        varchar source_url
        datetime found_at
    }
    trend_products {
        bigint trend_id PK, FK
        bigint product_id PK, FK
        int score
        text reason
    }
    ad_accounts {
        bigint id PK
        bigint fb_account_id FK
        varchar fb_ad_account_id
        varchar currency
    }
    ad_campaigns {
        bigint id PK
        bigint ad_account_id FK
        bigint product_id FK
        bigint post_variant_id FK
        varchar objective
        json targeting "tệp khách, địa điểm"
        bigint lifetime_budget "đơn vị nhỏ nhất của tiền tệ"
        datetime starts_at
        datetime ends_at
        enum status
        datetime approved_at
        varchar approved_hash "nội dung đã duyệt"
        json fb_ids "campaign, ad set, creative, ad"
    }
    ad_metrics {
        bigint id PK
        bigint ad_campaign_id FK
        date day
        varchar metric
        bigint value
    }
    weekly_reports {
        bigint id PK
        bigint fanpage_id FK
        date week_start
        json data
        text note "Claude hoặc bạn viết"
    }
    app_settings {
        varchar name PK
        json value "GĐ3: dừng khẩn cấp; GĐ7: trần ads"
    }
```
- Giai đoạn 3 thêm vào `fanpages`: `fb_account_id`, `fb_page_id` (duy nhất), chế độ đăng, `keychain_name`.
- `post_variants` duy nhất theo (`post_id`, `fanpage_id`). Cùng ý tưởng nhưng muốn cả bài chữ lẫn reels trên một page thì tạo hai bài.
- Số liệu lưu mỗi chỉ số một dòng, duy nhất theo (page hoặc bài, ngày, chỉ số), nên Meta đổi tên chỉ số thì không phải sửa bảng. Số liệu bài là số cộng dồn tính tới ngày đó.
- Ad set, creative và ad của Facebook sẽ chi tiết hóa khi tới giai đoạn 7.

## Các giai đoạn (mỗi giai đoạn dùng được ngay)
**Thứ tự:** 1 → kiểm tra Facebook → 2 → 3 → 4 → 5 → 6 → 7. Bước kiểm tra Facebook nhỏ nhưng phải làm sớm: nếu không đăng công khai được thì giai đoạn 3, 5 và 7 phải đổi cách làm.

### GĐ1. Nền tảng
Sản phẩm, hồ sơ, fanpage, nhật ký, MCP server. Xem "Chi tiết giai đoạn 1".

### Kiểm tra Facebook sớm
Một đoạn code thử rồi bỏ, không phải tính năng. Xem mục cùng tên ở cuối. Phần chuẩn bị App Review (bước A) làm cùng lúc.

### GĐ2. Nội dung
- **Làm gì:** kho ý tưởng; chuỗi bài theo mạch truyện, gắn sự kiện (Tết, Noel, concert...) và đối tượng; trình sửa bài với phiên bản riêng cho từng page; kho tài nguyên (tải lên ảnh, video).
- **Câu mở đầu:** lưu nhiều phương án, bạn chọn một.
- **Giọng văn:** lưu cả bản Claude viết và bản bạn sửa, để Claude đọc làm mẫu.
- **Trùng bài cũ:** app so độ giống của câu chữ trong cùng sản phẩm và cảnh báo, không chặn. Trùng về ý thì cần Claude đọc giúp.
- **MCP thêm:** `list_ideas`, `create_idea`, `create_series`, `create_post`, `update_draft`, `list_posts`, `get_voice_examples`, `list_assets`.
- **Xong khi:** (1) soạn tay được một chuỗi từ đầu tới cuối; (2) Claude lưu được chuỗi 10 bài nháp qua MCP, mỗi page một phiên bản; (3) Claude không sửa được bài đã duyệt.

### GĐ3. Facebook và lịch
- **Làm gì:** kết nối nhiều tài khoản, chọn page (ghép vào fanpage đã nhập tay ở GĐ1); đăng và lên lịch chữ, ảnh, video, reels; lịch tháng và năm; dừng khẩn cấp.
- **Kiểm tra trước khi duyệt:** giờ đăng hợp lệ; file đúng chuẩn Facebook (đọc bằng ffprobe), sai thì báo rõ lý do; không quá 30 reels/24 giờ mỗi page. Tự đổi chuẩn video có từ GĐ4.
- **Bật chế độ tự động:** màn hình cảnh báo rằng bài của Claude sẽ lên page mà không qua mắt bạn, và Claude có thể bị nội dung nó đọc trên web dẫn dắt.
- **Bài đăng ngoài app:** đọc trực tiếp từ Facebook để hiện trong lịch, chỉ xem.
- **MCP thêm:** `submit_post` (page duyệt tay: ghi giờ đề xuất; page tự động: lên lịch), `get_schedule`.
- **Xong khi:** (1) cả bốn loại bài lên đúng page, đúng giờ khi máy đã tắt; (2) ngắt mạng giữa lúc gửi không tạo bài trùng; (3) bài lỡ giờ không tự đăng; (4) dời giờ, hủy, dừng khẩn cấp khớp với Facebook; (5) hai tài khoản không đăng nhầm page của nhau.

### GĐ4. Image Service và Video Service
Xem mục riêng ở trên, gồm cả điều kiện hoàn thành.

### GĐ5. Dashboard
- **Làm gì:** views, lượt theo dõi, tương tác theo page, bài, sản phẩm; views hiện trong lịch; báo cáo tuần.
- **Số liệu theo sản phẩm** cộng từ các bài của sản phẩm đó. Lượt theo dõi chỉ có theo page, vì một page có thể phục vụ nhiều sản phẩm.
- **Giờ đăng gợi ý:** so views sau 7 ngày theo khung giờ; page có dưới 20 bài thì ghi "chưa đủ dữ liệu".
- **Bài nên làm mới:** bài đăng hơn 90 ngày và thuộc nhóm 20% views cao nhất của page.
- **Khi thiếu số liệu:** để trống và ghi lý do, không hiện số 0.
- **MCP thêm:** `get_insights`, `get_weekly_report`, `save_report_note`.
- **Xong khi:** (1) số trên app khớp với Facebook cho một page và năm bài; (2) tắt máy ba ngày, mở lại thì số liệu được lấy bù; (3) page mới không có dữ liệu vẫn hiển thị đúng.

### GĐ6. Xu hướng
- **Làm gì:** danh sách xu hướng kèm nguồn, ngày, điểm hợp với từng sản phẩm và lý do; biến thành ý tưởng hoặc bài nháp. Bạn cũng nhập tay được.
- **Ai nghiên cứu:** Claude, khi bạn yêu cầu. Muốn định kỳ thì đặt lịch ở phía Claude, trên máy này; website không tự quét.
- **Nguồn là bắt buộc:** không có link thì app không nhận.
- **MCP thêm:** `save_trend`, `list_trends`, `score_trend`.
- **Xong khi:** từ một câu yêu cầu, Claude lưu được năm xu hướng có nguồn, chấm điểm theo hồ sơ, và một xu hướng trở thành bài nháp.

### GĐ7. Quảng cáo
- **Làm gì:** kế hoạch gồm mục tiêu, tổng budget, ngày bắt đầu và kết thúc, tệp khách, địa điểm, bài dùng làm quảng cáo. Gắn với một sản phẩm, hoặc để tự do.
- **Ba bước tách biệt:** nháp (bạn hoặc Claude) → **Duyệt** (app tạo trên Facebook ở trạng thái PAUSED) → **Bật** (bắt đầu tiêu tiền). Hai bước sau chỉ bạn bấm.
- **Trần chi tiêu:** dùng `lifetime_budget` cho cả campaign. Không dùng `daily_budget`, vì Facebook có thể [tiêu vượt tới 25% trong một ngày](https://developers.facebook.com/documentation/ads-commerce/marketing-api/bidding/overview/budgets). App hiện mức trung bình mỗi ngày để bạn tham khảo, và chặn khi tổng budget các campaign đang chạy vượt trần bạn đặt trong Cài đặt.
- **Không tạo trùng:** tạo dở giữa chừng thì lưu mã của từng phần đã tạo và làm tiếp từ đó.
- **MCP thêm:** `create_ad_draft`, `list_campaigns`, `get_ad_insights`.
- **Xong khi:** (1) tạo được đủ campaign ở trạng thái PAUSED mà không tiêu tiền; (2) sửa kế hoạch sau khi duyệt thì phải duyệt lại; (3) vượt trần thì bị chặn; (4) bật, dừng và đọc kết quả được với một campaign nhỏ do bạn đồng ý chi.

## Không làm (đã chốt)
- Harness Agent, khung chat, lớp gọi AI viết chữ trong app.
- Tự tối ưu workflow (giai đoạn 8 cũ), vì không còn workflow AI để tối ưu.
- Hộp thư chung cho bình luận và tin nhắn.
- Tự ẩn spam, cảnh báo bình luận tiêu cực hoặc khách hỏi mua.
- Cảnh báo khi token hết hạn, bài đăng lỗi hoặc tương tác tụt bất thường.

## Chi tiết giai đoạn 1: Nền tảng
**Trạng thái:** đã duyệt.

### Kết quả bạn dùng được
1. Tạo sản phẩm "App học từ vựng" trên website và điền hồ sơ.
2. Hoặc nhờ Claude: "đọc trang web này rồi soạn hồ sơ cho sản phẩm". Nháp hiện trên website để bạn sửa.
3. Bấm **Áp dụng**. Từ đó Claude đọc hồ sơ này mỗi khi làm việc với sản phẩm.
4. Gắn sản phẩm với fanpage và ghi mục tiêu riêng cho từng page.

**Chưa làm ở giai đoạn 1:** kết nối Facebook (fanpage nhập tay), viết bài, lịch, ảnh/video, số liệu, ads.

### Các cách đã cân nhắc
| Cách | Được | Mất |
|---|---|---|
| **A. Website + MCP (bạn chọn)** | Đơn giản nhất; dùng Claude sẵn có; website vẫn chạy đủ khi không có AI | Muốn AI làm việc thì phải mở Claude |
| B. Agent và chat trong app | Mọi thứ ở một nơi | Phải xây chat, vòng lặp, adapter cho từng AI |
| C. Website có nút "Viết bằng AI" gọi API | Không cần mở Claude | Cần API key và lớp gọi AI viết chữ |

### Giao diện
```
┌ Bibi ───────┬──────────────────────────────────────────────────────┐
│ SẢN PHẨM    │ App học từ vựng        [Hồ sơ] [Fanpage] [Phiên bản] │
│ > Từ vựng   │ Nháp · do Claude đề xuất                             │
│ > IELTS     │ Tính cách:  ...                                      │
│ FANPAGE     │ Giọng văn:  ...                                      │
│ NHẬT KÝ     │ Đối tượng:  ...                                      │
│ CÀI ĐẶT     │ Màu:        ■ ■ ■                                    │
│             │ Cần xác nhận: ...                                    │
│             │                              [Bỏ nháp] [Áp dụng]     │
└─────────────┴──────────────────────────────────────────────────────┘
```
Giao diện tiếng Việt. Ngôn ngữ nội dung ghi trong hồ sơ, mặc định tiếng Việt.

### Hồ sơ sản phẩm
| Trường | Nội dung |
|---|---|
| Tóm tắt | sản phẩm là gì, giải quyết việc gì |
| Đối tượng | một hoặc nhiều nhóm: mô tả, nỗi đau, mong muốn |
| Điểm khác biệt | danh sách |
| Tính cách | 3–5 tính từ, mỗi cái kèm một câu giải thích |
| Giọng văn | mô tả, cách xưng hô, nên dùng, không dùng, câu mẫu |
| Màu sắc | mã hex kèm vai trò (chính, phụ, nhấn) |
| Ngôn ngữ | mặc định tiếng Việt |
| Điều cấm | những gì không được nói hay hứa |
| Cần xác nhận | những điều Claude tự suy đoán |

**Quy tắc:**
- Claude chỉ tạo **nháp**; chỉ bạn, trên website, mới áp dụng được. Mỗi lần áp dụng tạo một phiên bản mới, bản cũ giữ nguyên.
- Mỗi sản phẩm có tối đa một nháp. Đề xuất mới của Claude sửa tiếp nháp đó, trừ khi bạn vừa sửa tay sau lúc Claude đọc: khi đó báo xung đột, không ghi đè.
- Mô tả công cụ MCP yêu cầu Claude ghi điều chưa chắc vào "Cần xác nhận". App không tự kiểm tra được đúng sai, nên bạn cần xem lại trước khi áp dụng.

- **Muốn áp dụng** thì phải có tóm tắt, ít nhất một đối tượng, giọng văn và ngôn ngữ; các ô khác có thể để trống. Nháp thì thiếu gì cũng lưu được.
- **Sản phẩm đã lưu trữ:** không hiện trong MCP và không nhận thay đổi cho tới khi khôi phục.

### Dữ liệu (MySQL)
Năm bảng: `products`, `product_profiles`, `fanpages`, `product_fanpages`, `activity_log`. Sơ đồ và ràng buộc ở mục "Cơ sở dữ liệu (ERD)".

### Kiến trúc
```
React (Vite) ─HTTP/OpenAPI─> FastAPI ┐
                                     ├─> services ─> MySQL (Docker)
Claude Code/Desktop ─stdio─> MCP ────┘
```
- **`services`** chứa toàn bộ quy tắc. API và MCP đều gọi qua đây, nên không có đường nào né được bước duyệt.
- **Khởi động:** một lệnh `./dev` bật MySQL, chạy migration, rồi bật API và giao diện. Docker chưa chạy thì báo rõ. Vite chuyển tiếp `/api` sang backend, nên trình duyệt chỉ thấy một địa chỉ và không cần CORS.
- **Thư viện:** Python 3.12 quản lý bằng `uv`, SQLAlchemy + Alembic, Pydantic, MCP Python SDK; React + TypeScript, `pnpm`, `openapi-typescript`, `openapi-fetch`.

### MCP server
Claude tự khởi động server qua stdio, không mở cổng mạng. Website không cần đang chạy, nhưng MySQL phải bật. Trang Cài đặt có sẵn đoạn cấu hình để dán.

- **Đọc:** `list_products`, `get_product` (kèm hồ sơ, nháp và mục tiêu từng fanpage), `list_fanpages`
- **Tạo:** `create_product`, `create_fanpage`, `link_product_fanpage` (cặp đã có mục tiêu thì từ chối, bạn sửa trên website)
- **Đề xuất:** `propose_product_profile` (tạo hoặc sửa nháp; phải gửi kèm `revision` đã đọc, hoặc 0 khi chưa có nháp)

Không có công cụ xóa, áp dụng hồ sơ, đọc key hay đổi cài đặt.

### Lỗi và an toàn
- **Mật khẩu MySQL:** sinh ngẫu nhiên lúc cài, lưu trong `.env` không commit.
- **Mạng:** API, giao diện và MySQL chỉ nghe ở `127.0.0.1`. API kiểm tra `Host` và `Origin` để trang web khác trong trình duyệt không gọi được.
- **Sao lưu:** app chưa tự sao lưu. Dữ liệu nằm trong volume Docker của MySQL; xóa volume là mất.
- **Giới hạn của bước duyệt:** nó chặn các công cụ MCP. Nếu bạn cho Claude Code chạy lệnh trên máy này, về kỹ thuật nó vẫn có thể gọi thẳng API hay database, nên hãy để ý quyền bạn cấp cho nó.

### Kiểm thử
- **Tự động:** quy tắc nháp/áp dụng/xung đột, giới hạn quyền của MCP, API trên MySQL thật chạy riêng cho test.
- **Hợp đồng:** `openapi.json` khớp với backend, `schema.d.ts` khớp với `openapi.json`, và frontend qua được kiểm tra kiểu.
- **Giao diện:** Playwright với backend thật, dữ liệu tạo bằng cách bấm trên giao diện; mọi nút, link, ô nhập đều phải được bấm hoặc gõ ít nhất một lần.
- **Bằng tay:** nối Claude Code thật và tạo một nháp.

### Xong khi
1. Tạo sản phẩm, điền, áp dụng và khôi phục hồ sơ được hoàn toàn trên website, không cần Claude.
2. Claude Code tạo được sản phẩm và nháp qua MCP; nháp hiện trên website, và MCP không có công cụ áp dụng.
3. Bạn sửa nháp sau khi Claude đọc thì đề xuất của Claude bị báo xung đột, không ghi đè.
4. Một sản phẩm gắn hai page với hai mục tiêu khác nhau, và Claude đọc ra đúng từng mục tiêu.
5. Database từ chối tạo nháp thứ hai hoặc bản đang dùng thứ hai cho cùng sản phẩm, kiểm tra trên MySQL thật.
6. Đổi tên một trường ở backend mà chưa cập nhật hợp đồng thì test báo lỗi; cập nhật rồi thì frontend báo lỗi kiểu ở đúng chỗ dùng trường đó.

### Điểm tôi tự quyết, bạn xem lại
1. Bỏ "Project", chỉ giữ "Sản phẩm".
2. Vẫn giữ Image Service và Video Service, vì chúng không phải agent.
3. Claude chỉ tạo nháp hồ sơ, không áp dụng được.
4. Fanpage nhập tay cho tới giai đoạn 3.
5. OpenAPI sinh từ code backend, không viết YAML tay.
6. Claude không có quyền "đăng ngay", kể cả ở page tự động; lên lịch sớm nhất 30 phút sau.
7. Ads chỉ dùng tổng budget, không dùng budget theo ngày.
8. Bài lỡ giờ không tự đăng muộn.

## Chi tiết giai đoạn 2: Nội dung

### Kết quả bạn dùng được
Trong mỗi sản phẩm có thêm bốn tab: **Ý tưởng**, **Chuỗi bài**, **Bài viết**, **Tài nguyên**. Bạn soạn bài có bản riêng cho từng fanpage, chọn câu mở đầu, gắn ảnh hoặc video, duyệt, rồi bấm "Chép nội dung" để tự đăng trong lúc chưa nối Facebook. Claude tạo và sửa được nháp qua MCP.

### Các cách đã cân nhắc
- **Chỗ đặt nội dung:** chọn đặt trong từng sản phẩm, vì bài, chuỗi, tài nguyên đều thuộc một sản phẩm. Trang chung cho mọi sản phẩm sẽ cần bộ lọc ở khắp nơi; lịch chung của mọi sản phẩm đã có ở GĐ3.
- **Câu mở đầu:** chọn lưu riêng danh sách phương án và câu đã chọn; chữ cuối cùng là câu đã chọn, một dòng trống, rồi thân bài. Nếu viết thẳng vào thân bài thì đổi phương án phải sửa tay.
- **Đọc file media:** chọn `ffprobe` cho cả ảnh lẫn video, vì GĐ3 và GĐ4 cũng cần nó. Thêm Pillow chỉ để đọc ảnh là thừa.

### Quy tắc
- **Bản cho fanpage:** fanpage phải đã gắn vào sản phẩm và chưa lưu trữ. Mỗi bài có tối đa một bản cho mỗi fanpage.
- **Trạng thái ở GĐ2:** Nháp và Đã duyệt. Bạn bấm "Bỏ duyệt" để đưa về Nháp rồi mới sửa được; khi GĐ3 có gửi bài, việc này chỉ làm được trước lúc gửi. Claude không duyệt, không bỏ duyệt, không sửa bài đã duyệt, không lưu trữ và không xóa.
- **Điều kiện duyệt:** có chữ; nếu có phương án mở đầu thì phải chọn một; bài chữ không có file; bài ảnh có 1 đến 10 ảnh và không có video; video và reel có đúng một video; tài nguyên đính kèm chưa lưu trữ. Chuẩn riêng của Facebook kiểm ở GĐ3.
- **Chống ghi đè:** mỗi bản có `revision`, lưu hay duyệt phải gửi đúng số đang đọc, sai thì báo `draft_conflict` và chữ đang gõ không mất.
- **Claude đổi danh sách câu mở đầu** mà câu bạn đã chọn không còn thì lựa chọn bị bỏ, bạn chọn lại. Claude không chọn thay bạn.
- **Lịch sử sửa:** mỗi lần thân bài hoặc câu đã chọn đổi thì lưu một bản kèm người viết. "Dùng lại bản này" chỉ đưa chữ vào ô soạn, bấm Lưu mới ghi.
- **Mẫu giọng văn:** từ các bản đã duyệt mới nhất của sản phẩm: bản Claude viết gần nhất (nếu có) và bản bạn duyệt.
- **Trùng bài cũ:** so các cụm ba từ liền nhau, bỏ qua hoa thường và dấu câu, giống từ 50% trở lên thì cảnh báo. So với các bài khác của cùng sản phẩm, kể cả bài đã lưu trữ, không so giữa các bản của một bài.
- **Tài nguyên:** nhận JPG, PNG, WebP (tối đa 30 MB) và MP4, MOV (tối đa 2 GB), kiểm bằng nội dung file chứ không theo đuôi. File nằm trong `storage/`, tên do app đặt. Chỉ lưu trữ, không xóa file.
- **Lưu trữ:** ý tưởng, chuỗi, bài, tài nguyên lưu trữ rồi thì không sửa được cho tới khi khôi phục, và Claude không thấy.

### MCP
Ngoài tám công cụ đã định còn thêm `list_series` và `get_post`, vì Claude cần tìm chuỗi có sẵn và đọc chữ cùng `revision` trước khi sửa. `create_post` và `update_draft` trả kèm danh sách bài giống.

### Khác với ERD dự kiến
- Chưa tạo `ideas.trend_id` (GĐ6), `assets.media_job_id` (GĐ4), `post_variants.scheduled_at`, `fb_post_id`, `error` (GĐ3), vì chưa có gì dùng tới.
- Thêm `archived_at` cho `ideas`, `series`, `posts`, `assets`; `audience` cho `series`; `chosen_hook` và `revision` cho `post_variants`; `chosen_hook` cho `post_revisions`; `original_name`, `mime`, `size_bytes` cho `assets`.

### Xong khi
1. Soạn tay được một chuỗi từ đầu tới cuối trên website.
2. Claude lưu được chuỗi 10 bài nháp qua MCP, mỗi fanpage một bản.
3. Claude không sửa được bài đã duyệt.

## Giới hạn từ Facebook ảnh hưởng thiết kế
- **Lịch:** Facebook chỉ nhận lịch [từ 10 phút đến 30 ngày](https://developers.facebook.com/documentation/pages-api/posts). Bài xa hơn (tháng sau, năm sau) hiện trong app là "Dự kiến"; khi còn dưới 30 ngày, app gửi sang Facebook trong lần mở kế tiếp, nên bạn cần mở app ít nhất vài tuần một lần. Reels tối đa [30 bài/24 giờ](https://developers.facebook.com/docs/video-api/guides/reels-publishing).
- **Số liệu:** Meta [đã lên lịch bỏ nhiều chỉ số reach/impressions trong 2026](https://developers.facebook.com/documentation/pages-api/platforminsights/page/deprecated-metrics), nên dashboard dựa vào media views và follows; sẽ đối chiếu bằng page thật ở giai đoạn 5.
- **Ads:** quản lý tài khoản quảng cáo của chính bạn thì [Standard Access là đủ](https://developers.facebook.com/docs/marketing-api/get-started/authorization). Đăng bài cũng vậy: theo tài liệu Meta, [Standard Access là đủ khi bạn có vai trò trong app](https://developers.facebook.com/documentation/development/graph-api/overview/access-levels); sẽ thử ở bước kiểm tra Facebook sớm.
- **Nội dung viral:** không trông vào việc tìm kiếm toàn Facebook qua API. Claude tìm trên web, tin tức rồi lưu vào app qua MCP, kết hợp số liệu page của bạn; không cào dữ liệu trái phép.

## Kiểm tra Facebook sớm (ngay sau GĐ1)
**Vì sao làm sớm:** [tài liệu Meta](https://developers.facebook.com/documentation/development/build-and-test/app-modes) ghi rằng bài tạo khi app ở chế độ Development chỉ người có vai trò trong app mới thấy. Nên app phải ở chế độ **Live**. Cùng trang đó ghi app Live chỉ xin được quyền đã qua App Review, trong khi trang [cấp quyền](https://developers.facebook.com/documentation/development/graph-api/overview/access-levels) ghi Standard Access là đủ cho người có vai trò. Hai trang không khớp nhau, phải thử mới biết.

**Cần từ bạn:** một app trên Meta for Developers, một page thử, và một tài khoản Facebook khác không có vai trò trong app để xem thử. Chuyển sang Live có thể cần link chính sách quyền riêng tư.

**Phải trả lời được:**
1. App Live, chưa App Review: có đăng được lên page của bạn, và người ngoài có thấy không? **Đây là câu quyết định.**
2. Lên lịch, dời giờ, hủy và xóa với từng loại: chữ, ảnh, video, reels. Về xóa bài, [một trang](https://developers.facebook.com/docs/graph-api/reference/page-post) ghi chỉ một số nhà phát triển được phép.
3. Giới hạn lịch là 30 ngày hay [75 ngày](https://developers.facebook.com/docs/graph-api/reference/page/feed/)? Reels có phải 29 ngày không? Trước khi biết, app dùng 30 và 29.
4. Đăng nhập từ `localhost` có cần cấu hình thêm không?
5. Những quyền nào thật sự bắt buộc? Đăng video có cần `publish_video` không?
6. App loại Business có tránh được vướng mắc Development/Live ở câu 1 không?

**Nếu câu 1 là không:** làm theo "Kế hoạch App Review" bên dưới; phương án lùi là app chỉ soạn bài và bạn chép sang Meta Business Suite. Giai đoạn 1 và 2 vẫn dùng được nguyên vẹn trong cả hai trường hợp.

## Kế hoạch App Review
**Khi nào cần nộp:** chỉ khi bước kiểm tra Facebook cho thấy bài không hiện công khai được. Meta ghi [App Review không bắt buộc](https://developers.facebook.com/docs/app-review) nếu mọi người dùng app đều có vai trò trong app, và [xác minh doanh nghiệp không bắt buộc để chuyển sang Live](https://developers.facebook.com/documentation/development/create-an-app/app-dashboard/basic-settings). Vì vậy phần chuẩn bị rẻ làm luôn, phần tốn công chỉ làm khi cần.

### Bước A. Chuẩn bị, làm cùng lúc kiểm tra Facebook
Phần lớn mục này cũng cần để chuyển app sang Live, nên không phí công dù không phải nộp.

| Việc | Ai làm |
|---|---|
| Tạo app; nếu Meta cho chọn loại thì chọn **Business**. Loại này [không có chế độ Development/Live](https://developers.facebook.com/documentation/development/create-an-app/app-dashboard/app-types), chỉ dựa vào mức truy cập, nên có thể tránh được vướng mắc trên | Bạn |
| Trang chính sách quyền riêng tư, điều khoản, hướng dẫn xóa dữ liệu: ba trang tĩnh có link công khai | Tôi soạn, bạn duyệt và đăng |
| Icon 1024×1024, tên app, danh mục, email liên hệ. Tên và icon không được chứa "Facebook", "FB" hay logo Meta | Tôi làm icon, bạn điền |
| App Purpose: chọn **Yourself or your own business** | Bạn |
| Kiểm tra bạn có doanh nghiệp hay hộ kinh doanh để xác minh không | Bạn |

### Bước B. Quyết định sau khi kiểm tra
- **Bài hiện công khai:** không nộp. Làm tiếp như kế hoạch.
- **Không hiện, và có giấy tờ kinh doanh:** bắt đầu xác minh doanh nghiệp ngay trong lúc làm GĐ2, vì [Advanced Access đòi bước này](https://developers.facebook.com/documentation/development/release/business-verification) và tôi không tìm thấy thời hạn Meta cam kết.
- **Không hiện, và không có giấy tờ:** nhiều khả năng không xin được Advanced Access. Dùng phương án soạn trong app rồi chép sang Meta Business Suite.

### Bước C. Chia đợt nộp
Chỉ xin quyền của tính năng đã chạy được; quyền cho tính năng sắp làm không được duyệt.

| Đợt | Nộp sau | Quyền | Video phải cho thấy |
|---|---|---|---|
| 1 | GĐ3 | `pages_show_list`, `pages_read_engagement`, `pages_manage_posts` | Đăng nhập, chọn page, đọc bài của page; tạo, sửa, xóa bài, rồi mở page xem kết quả |
| 2 | GĐ5 | `read_insights` | Số liệu page hiện trên dashboard |
| 3 | GĐ7 | `ads_read`, `ads_management` | Kết quả ads, và việc tạo, quản lý campaign |

Đợt 2 và 3 chỉ nộp nếu quyền đó không chạy được ở Standard Access. Không xin `publish_video`, vì [mô tả quyền](https://developers.facebook.com/docs/permissions) chỉ nói tới phát trực tiếp; nếu bước kiểm tra cho thấy đăng video bắt buộc có nó thì thêm vào đợt 1.

### Bước D. Cho người duyệt vào thử app
Meta [tự thử app bằng tài khoản của họ](https://developers.facebook.com/documentation/resp-plat-initiatives/individual-processes/app-review/submission-guide) và loại cả hồ sơ nếu không vào được, mà app này chạy trên máy bạn và không có đăng nhập. Cách làm:
- Chạy **một bản riêng để duyệt**: database riêng, dữ liệu do bạn nhập qua giao diện, tắt MCP. Không bao giờ mở bản thật ra internet.
- Đưa bản đó ra ngoài qua một đường hầm HTTPS có tên miền cố định, chặn bằng một mật khẩu dùng riêng cho đợt duyệt.
- Giữ máy bật và có mạng suốt thời gian chờ. Nếu không tiện, thuê máy chủ nhỏ cho bản này; khi đó phải làm thêm chỗ lưu token vì máy chủ không có Keychain.
- Có kết quả thì tắt đường hầm, xóa database và token của bản duyệt.

### Bước E. Hồ sơ nộp
1. Gọi thành công mỗi quyền ít nhất một lần trong 30 ngày trước khi nộp. Meta ghi nhận chậm tới 2 ngày; trước đó nút xin quyền còn mờ.
2. Mỗi quyền một đoạn mô tả riêng bằng tiếng Anh, không chép lại nhau: dùng ở màn hình nào, để làm gì, lưu dữ liệu gì.
3. Mỗi quyền một [video quay màn hình](https://developers.facebook.com/docs/app-review/submission-guide/screen-recordings): từ lúc chưa đăng nhập, qua màn hình cấp quyền, tới kết quả. Độ phân giải từ 1080, không cần tiếng. Giao diện giữ tiếng Việt và thêm phụ đề tiếng Anh, không làm bản tiếng Anh của app.
4. Hướng dẫn thử từng bước, kèm địa chỉ và mật khẩu của bản duyệt. Không đưa tài khoản Facebook cá nhân.
5. Trả lời câu hỏi về xử lý dữ liệu, rồi **bạn** bấm nộp và chấp nhận điều khoản.

**Thời gian:** Meta ghi có kết quả trong khoảng một tuần. Cộng 2 ngày ghi nhận, nên dành ít nhất 9 ngày cho mỗi lần nộp, chưa kể xác minh doanh nghiệp và nộp lại.

### Trong lúc chờ và sau khi duyệt
- GĐ3 vẫn làm và thử được, nhưng bài chỉ người có vai trò trong app thấy. Bài thật thì chép sang Meta Business Suite; GĐ4 làm tiếp bình thường.
- **Trước khi chuyển sang Live, xóa hết bài thử**, vì [bài tạo lúc Development sẽ hiện công khai](https://developers.facebook.com/documentation/development/build-and-test/app-modes).
- Chuyển sang Live rồi thử lại câu 1 của bước kiểm tra Facebook bằng tài khoản ngoài.
- Bị từ chối: đọc lý do, sửa đúng quyền đó, nộp lại. Bị từ chối hai lần vì cùng một lý do thì dừng và chuyển sang Meta Business Suite.
- Có Advanced Access thì mỗi năm phải làm [Data Use Checkup](https://developers.facebook.com/documentation/resp-plat-initiatives/individual-processes/data-use-checkup). Theo trang đó, app đã xuất bản theo "use case" cũng phải làm.

**Xong khi:** tài khoản Facebook không có vai trò trong app nhìn thấy bài đăng từ app, và bản duyệt đã được gỡ khỏi internet.

## An toàn
- Token và API key lưu trong macOS Keychain, không nằm trong database và không bao giờ trả qua MCP.
- Ads dùng tổng budget cố định cho mỗi campaign và một trần chung trong Cài đặt; tạo, tăng budget và bật luôn cần bạn bấm.
- Có nút dừng khẩn cấp cho toàn bộ việc đăng bài, và nhật ký mọi việc bạn và Claude đã làm.

**Bước tiếp theo:** bạn duyệt kế hoạch giai đoạn 1, rồi bắt đầu làm backend.
