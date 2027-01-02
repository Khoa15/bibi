import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { openSession, type McpSession } from "./mcp";

const EMPTY_ACTIVE = "Chưa có chuỗi bài nào. Bấm Tạo chuỗi bài để bắt đầu.";
const EMPTY_ARCHIVED = "Chưa có chuỗi bài nào được lưu trữ.";
const ORDER_CHANGED = "Danh sách bài đã thay đổi, hãy tải lại";
const MISSING = "Không tìm thấy chuỗi bài này.";

interface Variant {
  id: number;
  revision: number;
}

interface Post {
  id: number;
  variants: Variant[];
}

async function productWithPages(mcp: McpSession, name: string): Promise<{ productId: number; pageA: number; pageB: number }> {
  const product = (await mcp.call("create_product", { name })) as { id: number };
  const pageA = (await mcp.call("create_fanpage", { name: "Trang A", url: "https://www.facebook.com/trang-a" })) as {
    id: number;
  };
  const pageB = (await mcp.call("create_fanpage", { name: "Trang B", url: "https://www.facebook.com/trang-b" })) as {
    id: number;
  };
  for (const page of [pageA, pageB]) {
    await mcp.call("link_product_fanpage", { product_id: product.id, fanpage_id: page.id, goal: "Tăng tương tác" });
  }
  return { productId: product.id, pageA: pageA.id, pageB: pageB.id };
}

// Creates a post through the real MCP tool with one draft for each page.
async function makePost(
  mcp: McpSession,
  productId: number,
  seriesId: number,
  title: string,
  pages: { pageA: number; pageB: number },
): Promise<Post> {
  const created = (await mcp.call("create_post", {
    product_id: productId,
    series_id: seriesId,
    title,
    variants: [
      { fanpage_id: pages.pageA, body: `Nội dung A cho ${title}` },
      { fanpage_id: pages.pageB, body: `Nội dung B cho ${title}` },
    ],
  })) as { post: Post };
  return created.post;
}

async function approve(page: Page, variant: Variant): Promise<void> {
  const response = await page.request.post(`/api/variants/${variant.id}/approve`, {
    data: { revision: variant.revision },
  });
  expect(response.ok()).toBe(true);
}

async function retype(page: Page, testid: string, text: string): Promise<void> {
  const field = page.getByTestId(testid);
  await field.click();
  await field.press("ControlOrMeta+A");
  await field.pressSequentially(text);
}

// The rows of the ordered post list, top to bottom, as their titles.
async function postTitles(page: Page): Promise<string[]> {
  return page.locator("ol.series-posts > li strong").allTextContents();
}

test("tạo, sửa, lưu trữ, khôi phục chuỗi bài từ danh sách", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = ((await mcp.call("create_product", { name: "Sản phẩm có chuỗi" })) as { id: number }).id;
    await page.goto(`/products/${productId}`);
    await page.getByTestId("product-tab-series").click();
    await expect(page.getByText(EMPTY_ACTIVE)).toBeVisible();

    await page.getByTestId("series-create-open").click();
    await page.getByTestId("series-create-title").pressSequentially("Bỏ dở");
    await page.getByTestId("series-create-cancel").click();
    await expect(page.getByTestId("series-create-title")).toHaveCount(0);

    await page.getByTestId("series-create-open").click();
    await page.getByTestId("series-create-title").pressSequentially("Ra mắt sản phẩm");
    await page.getByTestId("series-create-event").pressSequentially("Ngày hội tháng sáu");
    await page.getByTestId("series-create-audience").pressSequentially("Người đi làm");
    await page.getByTestId("series-create-storyline").pressSequentially("Ba bài: vấn đề, giải pháp, lời mời");
    await page.getByTestId("series-create-submit").click();

    const row = page.locator("li", { hasText: "Ra mắt sản phẩm" });
    await expect(row.getByText("do bạn thêm")).toBeVisible();
    await expect(row.getByText("Ngày hội tháng sáu")).toBeVisible();
    await page.reload();
    await expect(row.getByText("Người đi làm")).toBeVisible();

    await row.getByTestId("series-edit-open").click();
    await retype(page, "series-edit-title", "Bỏ sửa");
    await page.locator("li", { has: page.getByTestId("series-edit-title") }).getByTestId("series-edit-cancel").click();
    await expect(page.getByTestId("series-edit-title")).toHaveCount(0);
    await expect(row.getByText("Ra mắt sản phẩm")).toBeVisible();

    await row.getByTestId("series-edit-open").click();
    const editor = page.locator("li", { has: page.getByTestId("series-edit-title") });
    await retype(page, "series-edit-title", "Ra mắt bản mới");
    await retype(page, "series-edit-event", "Ngày hội tháng bảy");
    await retype(page, "series-edit-audience", "Sinh viên");
    await retype(page, "series-edit-storyline", "Hai bài: vấn đề, lời mời");
    await editor.getByTestId("series-edit-save").click();
    const edited = page.locator("li", { hasText: "Ra mắt bản mới" });
    await expect(edited.getByText("Ngày hội tháng bảy")).toBeVisible();
    await expect(edited.getByText("Sinh viên")).toBeVisible();

    await edited.getByTestId("series-row-archive").click();
    await expect(edited).toHaveCount(0);

    await page.getByTestId("series-archived-toggle").click();
    const archived = page.locator("li", { hasText: "Ra mắt bản mới" });
    await expect(archived.getByText("Đã lưu trữ")).toBeVisible();
    await expect(archived.getByTestId("series-edit-open")).toBeDisabled();
    await archived.getByTestId("series-row-restore").click();
    await expect(page.getByText(EMPTY_ARCHIVED)).toBeVisible();

    await page.getByTestId("series-archived-toggle").click();
    await expect(page.locator("li", { hasText: "Ra mắt bản mới" })).toBeVisible();
  } finally {
    await mcp.close();
  }
});

test("mở chuỗi thấy bài theo thứ tự, Lên và Xuống đổi thứ tự, trạng thái từng trang", async ({ page }) => {
  const mcp = await openSession();
  try {
    const pages = await productWithPages(mcp, "Sản phẩm có bài");
    const series = (await mcp.call("create_series", { product_id: pages.productId, title: "Chuỗi ba bài" })) as {
      id: number;
    };
    const first = await makePost(mcp, pages.productId, series.id, "Bài một", pages);
    await makePost(mcp, pages.productId, series.id, "Bài hai", pages);
    await makePost(mcp, pages.productId, series.id, "Bài ba", pages);
    await approve(page, first.variants[0]);

    await page.goto(`/products/${pages.productId}/series`);
    await page.locator("li", { hasText: "Chuỗi ba bài" }).getByTestId("series-row-open").click();
    await expect(page.getByRole("heading", { name: "Chuỗi ba bài" })).toBeVisible();
    await expect(page.getByText("do Claude thêm")).toBeVisible();
    await expect.poll(() => postTitles(page)).toEqual(["Bài một", "Bài hai", "Bài ba"]);
    await expect(page.locator("ol.series-posts li", { hasText: "Bài một" })).toContainText("Trang A: Đã duyệt");
    await expect(page.locator("ol.series-posts li", { hasText: "Bài một" })).toContainText("Trang B: Nháp");

    const rows = page.locator("ol.series-posts > li");
    await expect(rows.first().getByTestId("series-post-up")).toBeDisabled();
    await expect(rows.last().getByTestId("series-post-down")).toBeDisabled();

    await rows.last().getByTestId("series-post-up").click();
    await expect.poll(() => postTitles(page)).toEqual(["Bài một", "Bài ba", "Bài hai"]);
    await expect(page.locator(".post-position").last()).toHaveText("3");

    await page.locator("ol.series-posts > li", { hasText: "Bài một" }).getByTestId("series-post-down").click();
    await expect.poll(() => postTitles(page)).toEqual(["Bài ba", "Bài một", "Bài hai"]);
    await page.getByRole("link", { name: "Về danh sách chuỗi bài" }).click();
    await expect(page.getByTestId("series-create-open")).toBeVisible();
  } finally {
    await mcp.close();
  }
});

test("sắp xếp khi có bài mới thêm từ MCP: báo lỗi và tải lại danh sách", async ({ page }) => {
  const mcp = await openSession();
  try {
    const pages = await productWithPages(mcp, "Sản phẩm sắp xếp");
    const series = (await mcp.call("create_series", { product_id: pages.productId, title: "Chuỗi lệch" })) as {
      id: number;
    };
    await makePost(mcp, pages.productId, series.id, "Bài đầu", pages);
    await makePost(mcp, pages.productId, series.id, "Bài giữa", pages);

    await page.goto(`/products/${pages.productId}/series`);
    await page.locator("li", { hasText: "Chuỗi lệch" }).getByTestId("series-row-open").click();
    await expect.poll(() => postTitles(page)).toEqual(["Bài đầu", "Bài giữa"]);

    await makePost(mcp, pages.productId, series.id, "Bài mới từ Claude", pages);
    await page.locator("ol.series-posts > li", { hasText: "Bài giữa" }).getByTestId("series-post-up").click();
    await expect(page.getByText(ORDER_CHANGED)).toBeVisible();
    await expect.poll(() => postTitles(page)).toEqual(["Bài đầu", "Bài giữa", "Bài mới từ Claude"]);
  } finally {
    await mcp.close();
  }
});

test("mã chuỗi không thuộc sản phẩm này báo không tìm thấy, có link về danh sách", async ({ page }) => {
  const mcp = await openSession();
  try {
    const mine = (await mcp.call("create_product", { name: "Sản phẩm của tôi" })) as { id: number };
    const other = (await mcp.call("create_product", { name: "Sản phẩm khác" })) as { id: number };
    const series = (await mcp.call("create_series", { product_id: mine.id, title: "Chuỗi của sản phẩm kia" })) as {
      id: number;
    };

    await page.goto(`/products/${other.id}/series/${series.id}`);
    await expect(page.getByText(MISSING)).toBeVisible();
    await page.getByTestId("series-back").click();
    await expect(page).toHaveURL(new RegExp(`/products/${other.id}/series$`));
    await expect(page.getByText(EMPTY_ACTIVE)).toBeVisible();
  } finally {
    await mcp.close();
  }
});

test("chuỗi đã lưu trữ khóa sắp xếp; sản phẩm đã lưu trữ khóa tạo và sửa chuỗi", async ({ page }) => {
  const mcp = await openSession();
  try {
    const pages = await productWithPages(mcp, "Sản phẩm khóa");
    const series = (await mcp.call("create_series", { product_id: pages.productId, title: "Chuỗi sẽ lưu trữ" })) as {
      id: number;
    };
    await makePost(mcp, pages.productId, series.id, "Bài khóa", pages);
    await mcp.call("create_series", { product_id: pages.productId, title: "Chuỗi còn dùng" });

    await page.goto(`/products/${pages.productId}/series`);
    await page.locator("li", { hasText: "Chuỗi sẽ lưu trữ" }).getByTestId("series-row-archive").click();
    await page.getByTestId("series-archived-toggle").click();
    await page.locator("li", { hasText: "Chuỗi sẽ lưu trữ" }).getByTestId("series-row-open").click();
    await expect(page.getByText("Chuỗi bài đã lưu trữ, khôi phục trước khi sắp xếp lại bài.")).toBeVisible();
    await expect(page.getByTestId("series-post-up").first()).toBeDisabled();
    await expect(page.getByTestId("series-post-down").first()).toBeDisabled();

    await page.goto(`/products/${pages.productId}`);
    await page.getByTestId("product-archive").click();
    await page.getByTestId("product-tab-series").click();
    await expect(page.getByText("Sản phẩm đã lưu trữ, khôi phục trước khi thêm hoặc sửa chuỗi bài.")).toBeVisible();
    await expect(page.getByTestId("series-create-open")).toHaveCount(0);
    await expect(page.locator("li", { hasText: "Chuỗi còn dùng" }).getByTestId("series-edit-open")).toBeDisabled();
  } finally {
    await mcp.close();
  }
});

test("số thứ tự là số hàng: sau lưu trữ, Lên và khôi phục không hiện 1, 2, 2", async ({ page }) => {
  const mcp = await openSession();
  try {
    const pages = await productWithPages(mcp, "Sản phẩm số thứ tự");
    const series = (await mcp.call("create_series", { product_id: pages.productId, title: "Chuỗi số thứ tự" })) as {
      id: number;
    };
    await makePost(mcp, pages.productId, series.id, "Bài một", pages);
    const second = await makePost(mcp, pages.productId, series.id, "Bài hai", pages);
    await makePost(mcp, pages.productId, series.id, "Bài ba", pages);

    const archived = await page.request.post(`/api/posts/${second.id}/archive`);
    expect(archived.ok()).toBe(true);
    await page.goto(`/products/${pages.productId}/series`);
    await page.locator("li", { hasText: "Chuỗi số thứ tự" }).getByTestId("series-row-open").click();
    await expect.poll(() => postTitles(page)).toEqual(["Bài một", "Bài ba"]);

    await page.locator("ol.series-posts > li").last().getByTestId("series-post-up").click();
    await expect.poll(() => postTitles(page)).toEqual(["Bài ba", "Bài một"]);

    const restored = await page.request.post(`/api/posts/${second.id}/restore`);
    expect(restored.ok()).toBe(true);
    await page.reload();
    await expect.poll(() => postTitles(page)).toHaveLength(3);
    await expect.poll(() => page.locator(".post-position").allTextContents()).toEqual(["1", "2", "3"]);
  } finally {
    await mcp.close();
  }
});
