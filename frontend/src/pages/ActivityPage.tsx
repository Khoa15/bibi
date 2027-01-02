import { useInfiniteQuery } from "@tanstack/react-query";
import { api, messageOf, unwrap } from "../api/client";
import { LoadError } from "../components/LoadError";
import { formatTime } from "../lib/time";

const PAGE_SIZE = 50;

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
  "link.save": (d) => `lưu mục tiêu của fanpage "${field(d, "fanpage_name")}" cho sản phẩm "${field(d, "name")}"`,
  "link.remove": (d) => `bỏ fanpage "${field(d, "fanpage_name")}" khỏi sản phẩm "${field(d, "name")}"`,
  "idea.create": (d) => `thêm ý tưởng "${field(d, "name")}"`,
  "idea.update": (d) => `sửa ý tưởng "${field(d, "name")}"`,
  "idea.archive": (d) => `lưu trữ ý tưởng "${field(d, "name")}"`,
  "idea.restore": (d) => `khôi phục ý tưởng "${field(d, "name")}"`,
  "series.create": (d) => `tạo chuỗi bài "${field(d, "name")}"`,
  "series.update": (d) => `sửa chuỗi bài "${field(d, "name")}"`,
  "series.archive": (d) => `lưu trữ chuỗi bài "${field(d, "name")}"`,
  "series.restore": (d) => `khôi phục chuỗi bài "${field(d, "name")}"`,
  "series.reorder": (d) => `sắp xếp lại các bài trong chuỗi "${field(d, "name")}"`,
  "post.create": (d) => `tạo bài "${field(d, "name")}"`,
  "post.update": (d) => `sửa bài "${field(d, "name")}"`,
  "post.archive": (d) => `lưu trữ bài "${field(d, "name")}"`,
  "post.restore": (d) => `khôi phục bài "${field(d, "name")}"`,
  "variant.add": (d) => `thêm bản cho fanpage "${field(d, "fanpage_name")}" trong bài "${field(d, "name")}"`,
  "variant.update": (d) => `sửa bản của fanpage "${field(d, "fanpage_name")}" trong bài "${field(d, "name")}"`,
  "variant.remove": (d) => `bỏ bản của fanpage "${field(d, "fanpage_name")}" khỏi bài "${field(d, "name")}"`,
  "variant.approve": (d) => `duyệt bản của fanpage "${field(d, "fanpage_name")}" trong bài "${field(d, "name")}"`,
  "variant.unapprove": (d) => `bỏ duyệt bản của fanpage "${field(d, "fanpage_name")}" trong bài "${field(d, "name")}"`,
  "asset.create": (d) => `tải lên tài nguyên "${field(d, "name")}"`,
  "asset.update": (d) => `sửa thẻ của tài nguyên "${field(d, "name")}"`,
  "asset.archive": (d) => `lưu trữ tài nguyên "${field(d, "name")}"`,
  "asset.restore": (d) => `khôi phục tài nguyên "${field(d, "name")}"`,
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

  // A failed background load keeps the rows already shown; the error sits above them.
  const failure = activity.isError ? (
    <LoadError message={messageOf(activity.error)} onRetry={() => void activity.refetch()} />
  ) : null;

  if (activity.data === undefined) {
    return (
      <section>
        <h1>Nhật ký</h1>
        {failure}
      </section>
    );
  }

  const items = activity.data.pages.flatMap((page) => page.items);

  return (
    <section>
      <h1>Nhật ký</h1>
      {failure}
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
