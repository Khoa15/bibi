# Bibi

Bibi là ứng dụng chạy trên máy bạn để quản lý sản phẩm, hồ sơ sản phẩm và fanpage Facebook cho marketing. Claude có thể đọc dữ liệu qua MCP và đề xuất hồ sơ nháp, nhưng chỉ bạn mới áp dụng nháp trên website.

## Cần cài

- Docker hoặc OrbStack, để chạy MySQL.
- uv, để chạy backend Python.
- Node 26 và pnpm 11, để chạy website và các test giao diện.
- ffmpeg, để có lệnh ffprobe. Tải ảnh và video lên cần lệnh này; cài bằng `brew install ffmpeg`.

## Chạy và dừng

Mở Terminal ở thư mục dự án rồi chạy:

```
./dev
```

Lần đầu, lệnh tự tạo file `.env` với mật khẩu ngẫu nhiên. File này không được đưa lên git.

Để dừng, nhấn Ctrl-C trong cửa sổ đang chạy `./dev`. MySQL vẫn chạy nền. Muốn tắt hẳn MySQL, chạy:

```
docker compose -f compose.yaml stop
```

Sau khi cập nhật code, chạy lại `./dev` để database có bảng mới. Lệnh này chạy migration cho database `bibi`.

Nếu website báo "Chưa kết nối được database", MySQL đã tắt. Chạy `./dev db` ở một Terminal khác, rồi bấm Thử lại trên website. Không cần chạy lại `./dev`, vì API và website vẫn đang chạy.

## Địa chỉ

- Website: http://127.0.0.1:5173
- Trang API và thử API: http://127.0.0.1:8000/docs
- MySQL: 127.0.0.1, cổng 3307, user `bibi`. Mật khẩu nằm trong file `.env`.

## Nối Claude

Claude chỉ kết nối được khi MySQL đang chạy. Chạy `./dev` hoặc `./dev db` trước.

**Claude Code.** Chạy một lần trong Terminal, thay `/duong-dan-toi/bibi/backend` bằng đường dẫn thật tới thư mục `backend` của dự án:

```
claude mcp add bibi -- uv --directory /duong-dan-toi/bibi/backend run python -m bibi.mcp_server
```

**Claude Desktop.** Chạy `which uv` để biết đường dẫn uv. Mở file `~/Library/Application Support/Claude/claude_desktop_config.json` và thêm mục `bibi` vào `mcpServers`, thay các đường dẫn cho đúng:

```
{
  "mcpServers": {
    "bibi": {
      "command": "/duong-dan-toi/uv",
      "args": ["--directory", "/duong-dan-toi/bibi/backend", "run", "python", "-m", "bibi.mcp_server"]
    }
  }
}
```

Sau đó khởi động lại Claude Desktop.

## Ý tưởng, chuỗi bài và bài viết

Mỗi sản phẩm có bốn phần:

- **Ý tưởng**: ghi lại ý hay, có thể kèm link. Claude thêm được ý tưởng và xem danh sách.
- **Chuỗi bài**: nhóm các bài theo một sự kiện hoặc một đối tượng. Claude tạo và xem được chuỗi.
- **Bài viết**: một bài có một bản cho từng fanpage. Mỗi bản có chữ, loại bài (chữ, ảnh, video, reel), tài nguyên đính kèm và vài câu mở đầu để bạn chọn. Claude viết bản nháp, sửa nháp, xem bài và xem mẫu giọng văn. Bạn duyệt hoặc bỏ duyệt trên website. Khi một bản đã duyệt, bấm Chép nội dung để đưa chữ sang Facebook.
- **Tài nguyên**: ảnh và video tải lên cho sản phẩm. Claude xem danh sách và gắn vào bản qua mã tài nguyên, nhưng không tải file lên.

Claude không duyệt, không bỏ duyệt, không lưu trữ hay xóa bài, và không áp dụng hồ sơ. Những việc đó bạn làm trên website.

## Lệnh ./dev

- `./dev`: chạy MySQL, cập nhật bảng dữ liệu rồi chạy API và website.
- `./dev db`: chỉ chạy MySQL và cập nhật bảng dữ liệu.
- `./dev contract`: ghi lại `contracts/openapi.json` từ API, rồi sinh lại kiểu dữ liệu cho website.
- `./dev test`: chạy test đơn vị, test tích hợp, kiểm tra kiểu TypeScript, kiểm tra kiểu API khớp hợp đồng và kiểm tra không có mock. Chạy xong in kết quả từng phần; phần nào hỏng thì lệnh thoát với mã lỗi.
- `./dev e2e`: chạy test giao diện bằng Playwright với API và website thật. Lệnh xóa và tạo lại database của làn, không đụng tới `bibi`. Không thêm tham số thì chia cả bộ cho ba làn 2, 3, 4 chạy song song rồi kiểm tra mọi nút đã được bấm; thêm tham số thì chạy các test được chọn trong làn `BIBI_E2E_LANE` (mặc định 1), ví dụ `BIBI_E2E_LANE=2 ./dev e2e shell.spec.ts`. Làn 1 dùng cổng 8001 và 5174, database `bibi_e2e`; làn 2 đến 4 dùng cổng 8102 đến 8104, 5202 đến 5204, database `bibi_2_e2e` đến `bibi_4_e2e`.
- `./dev check-no-mock`: chỉ kiểm tra không có mock trong `backend/` và `frontend/`.

## Dữ liệu

Dữ liệu nằm trong Docker volume `bibi_bibi-mysql`. Trong `compose.yaml`, volume này tên là `bibi-mysql`, và Docker thêm tên dự án `bibi_` phía trước.

Ảnh và video tải lên nằm trong thư mục `storage/` ở gốc dự án, chia hai thư mục con `images` và `videos`. Muốn đổi chỗ, đặt `BIBI_STORAGE_DIR` trong file `.env` rồi chạy lại `./dev`. Database chỉ nhớ từng tài nguyên, file nằm ở `storage/`, nên khi sao lưu phải sao lưu cả hai cùng lúc.

Xóa volume này là xóa toàn bộ dữ liệu, không khôi phục được. Cách xóa, chỉ ảnh hưởng tới dự án này:

```
docker compose -f compose.yaml down -v
```

## Chạy test

```
./dev test
```

Lệnh cần MySQL, nên tự bật MySQL trước, không đụng tới database `bibi`.
