import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api, messageOf, unwrap } from "../api/client";
import { LoadError } from "../components/LoadError";

type CopyState = "idle" | "copied" | "refused";

export function SettingsPage() {
  const config = useQuery({
    queryKey: ["mcp-config"],
    queryFn: () => unwrap(api.GET("/api/mcp-config")),
  });
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const data = config.data;

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopyState("copied");
    } catch {
      setCopyState("refused");
    }
  }

  return (
    <section>
      <h1>Cài đặt</h1>
      <h2>Kết nối Claude qua MCP</h2>
      <p>
        Thêm đoạn cấu hình dưới đây vào Claude Code hoặc Claude Desktop. Sau đó Claude đọc được sản phẩm, hồ sơ và
        fanpage, tạo sản phẩm hoặc fanpage mới, và đề xuất hồ sơ nháp; chỉ bạn mới áp dụng được nháp. Sau khi thêm,
        khởi động lại Claude.
      </p>
      {config.isPending && <p role="status">Đang tải cấu hình…</p>}
      {config.isError && <LoadError message={messageOf(config.error)} onRetry={() => void config.refetch()} />}
      {data && (
        <>
          <pre className="code-block">{data.json_text}</pre>
          <div className="actions">
            <button type="button" data-testid="settings-copy" onClick={() => void copy(data.json_text)}>
              Sao chép
            </button>
            {copyState === "copied" && <span role="status">Đã sao chép</span>}
            {copyState === "refused" && (
              <span role="alert">
                Trình duyệt không cho phép ghi vào clipboard. Hãy chọn đoạn cấu hình ở trên và sao chép thủ công.
              </span>
            )}
          </div>
        </>
      )}
    </section>
  );
}
