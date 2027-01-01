import { useInfiniteQuery } from "@tanstack/react-query";
import { api, messageOf, unwrap } from "../api/client";

const PAGE_SIZE = 50;

const timeParts = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function formatTime(iso: string): string {
  const parts: Record<string, string> = {};
  for (const part of timeParts.formatToParts(new Date(iso))) parts[part.type] = part.value;
  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
}

type Details = Record<string, unknown> | null;

function field(details: Details, key: string): string {
  const value = details?.[key];
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

const DESCRIPTIONS: Record<string, (details: Details) => string> = {
  "product.create": (d) => `tạo sản phẩm "${field(d, "name")}"`,
  "product.update": (d) => `sửa sản phẩm "${field(d, "name")}"`,
  "product.archive": (d) => `lưu trữ sản phẩm "${field(d, "name")}"`,
  "product.restore": (d) => `khôi phục sản phẩm "${field(d, "name")}"`,
  "profile.draft_save": (d) => `lưu bản nháp hồ sơ của "${field(d, "name")}"`,
  "profile.draft_discard": (d) => `bỏ bản nháp hồ sơ của "${field(d, "name")}"`,
  "profile.apply": (d) => `áp dụng hồ sơ phiên bản ${field(d, "version")} cho "${field(d, "name")}"`,
  "profile.restore": (d) =>
    `khôi phục hồ sơ "${field(d, "name")}" về phiên bản ${field(d, "from_version")}, thành phiên bản ${field(d, "version")}`,
  "fanpage.create": (d) => `tạo fanpage "${field(d, "name")}"`,
  "fanpage.update": (d) => `sửa fanpage "${field(d, "name")}"`,
  "fanpage.archive": (d) => `lưu trữ fanpage "${field(d, "name")}"`,
  "fanpage.restore": (d) => `khôi phục fanpage "${field(d, "name")}"`,
  "link.save": (d) => `gắn fanpage "${field(d, "fanpage_name")}" vào sản phẩm "${field(d, "name")}"`,
  "link.remove": (d) => `bỏ fanpage "${field(d, "fanpage_name")}" khỏi sản phẩm "${field(d, "name")}"`,
};

// An action without a sentence shows its raw name, so a new action never breaks the page.
export function describeAction(action: string, details: Details): string {
  return Object.hasOwn(DESCRIPTIONS, action) ? DESCRIPTIONS[action](details) : action;
}

export function ActivityPage() {
  const activity = useInfiniteQuery({
    queryKey: ["activity"],
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam }) =>
      unwrap(api.GET("/api/activity", { params: { query: { limit: PAGE_SIZE, before_id: pageParam } } })),
    getNextPageParam: (lastPage) => lastPage.next_before_id ?? undefined,
  });

  if (activity.isPending) {
    return (
      <section>
        <h1>Nhật ký</h1>
        <p role="status">Đang tải nhật ký…</p>
      </section>
    );
  }

  if (activity.isError) {
    return (
      <section>
        <h1>Nhật ký</h1>
        <p role="alert">{messageOf(activity.error)}</p>
        <button type="button" data-testid="activity-retry" onClick={() => void activity.refetch()}>
          Thử lại
        </button>
      </section>
    );
  }

  const items = activity.data.pages.flatMap((page) => page.items);

  return (
    <section>
      <h1>Nhật ký</h1>
      {items.length === 0 ? (
        <p>Chưa có hoạt động nào.</p>
      ) : (
        <ol className="activity-list">
          {items.map((item) => (
            <li key={item.id} className="activity-row">
              <span className="activity-who">{item.actor === "user" ? "Bạn" : "Claude"}</span>
              <span className="activity-text">{describeAction(item.action, item.details)}</span>
              <time dateTime={item.created_at}>{formatTime(item.created_at)}</time>
            </li>
          ))}
        </ol>
      )}
      {activity.hasNextPage && (
        <button
          type="button"
          data-testid="activity-load-more"
          disabled={activity.isFetchingNextPage}
          onClick={() => void activity.fetchNextPage()}
        >
          Xem thêm
        </button>
      )}
    </section>
  );
}
