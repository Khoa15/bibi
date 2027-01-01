import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { setTable } from "./dbfault";
import { openSession } from "./mcp";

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
