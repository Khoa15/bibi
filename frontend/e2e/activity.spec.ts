import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { setTable } from "./dbfault";
import { openSession } from "./mcp";
import { photoJpg } from "./media";

const PAGE_SIZE = 50;

interface Row {
  who: string;
  text: string;
}

function productRow(who: "Bạn" | "Claude", name: string): Row {
  return { who, text: `tạo sản phẩm "${name}"` };
}

async function createProductInUi(page: Page, name: string): Promise<void> {
  await page.goto("/products");
  await page.getByTestId("product-create-open").click();
  await page.getByTestId("product-create-name").pressSequentially(name);
  await page.getByTestId("product-create-submit").click();
  await expect(page).toHaveURL(/\/products\/\d+$/);
}

// Reads every row on the page, in the order shown.
async function shownRows(page: Page): Promise<Row[]> {
  return page.locator("li.activity-row").evaluateAll((items) =>
    items.map((item) => ({
      who: item.querySelector(".activity-who")?.textContent ?? "",
      text: item.querySelector(".activity-text")?.textContent ?? "",
    })),
  );
}

test("nhật ký phân biệt Bạn và Claude, nút Xem thêm tải tiếp không trùng dòng", async ({ page }) => {
  // The app records rows oldest first; the page shows them newest first.
  const history: Row[] = [];
  const session = await openSession();
  try {
    await createProductInUi(page, "Bạn tạo đầu");
    history.push(productRow("Bạn", "Bạn tạo đầu"));
    for (let i = 1; i <= 55; i += 1) {
      const name = `Claude ${String(i).padStart(2, "0")}`;
      await session.call("create_product", { name });
      history.push(productRow("Claude", name));
    }
    await createProductInUi(page, "Bạn tạo cuối");
    history.push(productRow("Bạn", "Bạn tạo cuối"));
    const newestFirst = [...history].reverse();

    await page.goto("/activity");
    await expect(page.locator("li.activity-row")).toHaveCount(PAGE_SIZE);
    expect(await shownRows(page)).toEqual(newestFirst.slice(0, PAGE_SIZE));

    // A row that arrives after the first page is loaded must not show up on the next page.
    await session.call("create_product", { name: "Claude giữa chừng" });
    await page.getByTestId("activity-load-more").click();
    await expect(page.getByTestId("activity-load-more")).toHaveCount(0);
    expect(await shownRows(page)).toEqual(newestFirst);

    await page.reload();
    await expect(page.locator("li.activity-row")).toHaveCount(PAGE_SIZE);
    await page.getByTestId("activity-load-more").click();
    await expect(page.getByTestId("activity-load-more")).toHaveCount(0);
    expect(await shownRows(page)).toEqual([productRow("Claude", "Claude giữa chừng"), ...newestFirst]);
  } finally {
    await session.close();
  }
});

test.describe("Xem thêm lỗi giữa chừng", () => {
  test.use({ allowedServerErrors: [500] });

  test("lỗi khi Xem thêm giữ các dòng đã có; Thử lại tải đủ, không trùng dòng", async ({ page }) => {
    const session = await openSession();
    try {
      for (let i = 1; i <= PAGE_SIZE + 1; i += 1) {
        await session.call("create_product", { name: `Dòng ${i}` });
      }
    } finally {
      await session.close();
    }

    await page.goto("/activity");
    await expect(page.locator("li.activity-row")).toHaveCount(PAGE_SIZE);

    setTable("activity_log", "hide");
    try {
      await page.getByTestId("activity-load-more").click();
      await expect(page.getByRole("alert")).toBeVisible();
      await expect(page.locator("li.activity-row")).toHaveCount(PAGE_SIZE);
      await expect(page.getByTestId("activity-load-more")).toBeVisible();
    } finally {
      setTable("activity_log", "show");
    }

    await page.getByTestId("load-retry").click();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.locator("li.activity-row")).toHaveCount(PAGE_SIZE);
    await page.getByTestId("activity-load-more").click();
    await expect(page.getByTestId("activity-load-more")).toHaveCount(0);
    const texts = (await shownRows(page)).map((row) => row.text);
    expect(texts).toHaveLength(PAGE_SIZE + 1);
    expect(new Set(texts).size).toBe(PAGE_SIZE + 1);
  });
});

test("nhật ký có câu riêng cho ý tưởng, chuỗi, bài, bản và tài nguyên", async ({ page }) => {
  const session = await openSession();
  try {
    const product = (await session.call("create_product", { name: "Sản phẩm nhật ký" })) as { id: number };
    const fanpage = (await session.call("create_fanpage", {
      name: "Trang nhật ký",
      url: "https://www.facebook.com/trang-nhat-ky",
    })) as { id: number };
    await session.call("link_product_fanpage", {
      product_id: product.id,
      fanpage_id: fanpage.id,
      goal: "Ghi nhật ký",
    });
    await session.call("create_idea", { product_id: product.id, content: "Ý tưởng từ Claude" });
    const series = (await session.call("create_series", { product_id: product.id, title: "Chuỗi nhật ký" })) as {
      id: number;
    };
    const first = (await session.call("create_post", {
      product_id: product.id,
      series_id: series.id,
      title: "Bài nhật ký một",
      variants: [{ fanpage_id: fanpage.id, body: "Nội dung bài một" }],
    })) as { post: { id: number } };
    const second = (await session.call("create_post", {
      product_id: product.id,
      series_id: series.id,
      title: "Bài nhật ký hai",
      variants: [],
    })) as { post: { id: number } };

    // The actions that have no tool yet go through the HTTP API, which records them as the person.
    const firstPost = (await (await page.request.get(`/api/posts/${first.post.id}`)).json()) as {
      variants: { id: number; revision: number }[];
    };
    const variant = firstPost.variants[0];
    await page.request.post(`/api/variants/${variant.id}/approve`, { data: { revision: variant.revision } });
    await page.request.post(`/api/posts/${second.post.id}/variants`, { data: { fanpage_id: fanpage.id } });
    await page.request.put(`/api/series/${series.id}/order`, {
      data: { post_ids: [second.post.id, first.post.id] },
    });
    const upload = await page.request.post(`/api/products/${product.id}/assets`, {
      multipart: { file: { name: "cay-xanh.jpg", mimeType: "image/jpeg", buffer: readFileSync(photoJpg()) } },
    });
    const asset = (await upload.json()) as { id: number };
    await page.request.patch(`/api/assets/${asset.id}`, { data: { tags: ["mùa hè"] } });

    await page.goto("/activity");
    await expect(page.locator("li.activity-row").first()).toBeVisible();
    const rows = await shownRows(page);
    const expected: Row[] = [
      { who: "Claude", text: 'tạo sản phẩm "Sản phẩm nhật ký"' },
      { who: "Claude", text: 'thêm ý tưởng "Ý tưởng từ Claude"' },
      { who: "Claude", text: 'tạo chuỗi bài "Chuỗi nhật ký"' },
      { who: "Claude", text: 'tạo bài "Bài nhật ký một"' },
      { who: "Claude", text: 'tạo bài "Bài nhật ký hai"' },
      { who: "Bạn", text: 'duyệt bản của fanpage "Trang nhật ký" trong bài "Bài nhật ký một"' },
      { who: "Bạn", text: 'thêm bản cho fanpage "Trang nhật ký" trong bài "Bài nhật ký hai"' },
      { who: "Bạn", text: 'sắp xếp lại các bài trong chuỗi "Chuỗi nhật ký"' },
      { who: "Bạn", text: 'tải lên tài nguyên "cay-xanh.jpg"' },
      { who: "Bạn", text: 'sửa thẻ của tài nguyên "cay-xanh.jpg"' },
    ];
    for (const row of expected) expect(rows).toContainEqual(row);
  } finally {
    await session.close();
  }
});
