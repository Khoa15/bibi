import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { WEB_URL } from "./lane";

const LINK = `${WEB_URL}/settings`;

async function createProduct(page: Page, name: string): Promise<void> {
  await page.goto("/products");
  await page.getByTestId("product-create-open").click();
  await page.getByTestId("product-create-name").pressSequentially(name);
  await page.getByTestId("product-create-submit").click();
  await expect(page).toHaveURL(/\/products\/\d+$/);
}

async function createFanpage(page: Page, name: string, url: string): Promise<void> {
  await page.goto("/fanpages");
  await page.getByTestId("fanpage-create-open").click();
  await page.getByTestId("fanpage-create-name").pressSequentially(name);
  await page.getByTestId("fanpage-create-url").pressSequentially(url);
  await page.getByTestId("fanpage-create-submit").click();
  await expect(page.locator("li", { hasText: name })).toBeVisible();
}

async function retype(page: Page, testid: string, text: string): Promise<void> {
  const field = page.getByTestId(testid);
  await field.click();
  await field.press("ControlOrMeta+A");
  await field.pressSequentially(text);
}

test("tạo, sửa, hủy sửa, lưu trữ, khôi phục fanpage", async ({ page }) => {
  await page.goto("/fanpages");
  await expect(page.getByText("Chưa có fanpage nào. Bấm Tạo fanpage để bắt đầu.")).toBeVisible();

  await page.getByTestId("fanpage-create-open").click();
  await page.getByTestId("fanpage-create-name").pressSequentially("Bỏ dở");
  await page.getByTestId("fanpage-create-cancel").click();
  await expect(page.getByTestId("fanpage-create-name")).toHaveCount(0);
  await expect(page.getByText("Chưa có fanpage nào. Bấm Tạo fanpage để bắt đầu.")).toBeVisible();

  await page.getByTestId("fanpage-create-open").click();
  await page.getByTestId("fanpage-create-name").pressSequentially("Trang học tiếng Anh");
  await page.getByTestId("fanpage-create-url").pressSequentially("https://www.facebook.com/trang-hoc");
  await page.getByTestId("fanpage-create-notes").pressSequentially("Nhập tay");
  await page.getByTestId("fanpage-create-submit").click();

  const row = page.locator("li", { hasText: "Trang học tiếng Anh" });
  await expect(row).toBeVisible();
  await page.reload();
  await expect(row).toBeVisible();
  await expect(row.getByText("Nhập tay")).toBeVisible();

  await row.getByTestId("fanpage-edit-open").click();
  await retype(page, "fanpage-edit-name", "Trang bỏ dở");
  await row.getByTestId("fanpage-edit-cancel").click();
  await expect(row.getByText("Trang học tiếng Anh", { exact: true })).toBeVisible();
  await expect(page.getByTestId("fanpage-edit-name")).toHaveCount(0);

  await row.getByTestId("fanpage-edit-open").click();
  await retype(page, "fanpage-edit-name", "Trang tiếng Anh");
  await retype(page, "fanpage-edit-url", "https://www.facebook.com/tieng-anh");
  await retype(page, "fanpage-edit-notes", "Đã sửa tay");
  await page.getByTestId("fanpage-edit-save").click();
  await page.reload();
  const edited = page.locator("li", { hasText: "Trang tiếng Anh" });
  await expect(edited.getByText("Đã sửa tay")).toBeVisible();

  await edited.getByTestId("fanpage-row-archive").click();
  await expect(edited).toHaveCount(0);

  await page.getByTestId("fanpages-filter-archived").click();
  const archived = page.locator("li", { hasText: "Trang tiếng Anh" });
  await expect(archived.getByText("Đã lưu trữ")).toBeVisible();
  await expect(archived.getByTestId("fanpage-edit-open")).toBeDisabled();
  await archived.getByTestId("fanpage-row-restore").click();
  await expect(page.getByText("Chưa có fanpage nào được lưu trữ.")).toBeVisible();

  await page.getByTestId("fanpages-filter-active").click();
  await expect(page.locator("li", { hasText: "Trang tiếng Anh" })).toBeVisible();
});

test("link fanpage mở tab mới đúng địa chỉ", async ({ page }) => {
  await createFanpage(page, "Trang thử link", LINK);

  const link = page.getByTestId("fanpage-row-url");
  await expect(link).toHaveAttribute("href", LINK);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  await expect(link).toHaveText(LINK);

  // The popup is this app's own settings page; it is closed before it finishes loading.
  const popup = page.waitForEvent("popup");
  await link.click();
  await (await popup).close();
});

test("một sản phẩm gắn hai page với hai mục tiêu; sửa mục tiêu; gỡ một page", async ({ page }) => {
  await createFanpage(page, "Fanpage một", LINK);
  await createFanpage(page, "Fanpage hai", "https://www.facebook.com/hai");
  await createProduct(page, "Sản phẩm nhiều page");
  await page.getByTestId("product-tab-fanpages").click();

  await page.getByTestId("link-add-fanpage").click();
  await page.getByTestId("link-add-fanpage").selectOption({ label: "Fanpage một" });
  await page.getByTestId("link-add-goal").pressSequentially("Tăng lượt tải app");
  await page.getByTestId("link-add-audience").pressSequentially("Người học ngoại ngữ");
  await page.getByTestId("link-add-submit").click();
  await expect(page.getByText("Tăng lượt tải app")).toBeVisible();

  await page.getByTestId("link-add-fanpage").click();
  await page.getByTestId("link-add-fanpage").selectOption({ label: "Fanpage hai" });
  await page.getByTestId("link-add-goal").pressSequentially("Tư vấn trong inbox");
  await page.getByTestId("link-add-submit").click();

  const one = page.locator("li", { hasText: "Fanpage một" });
  const two = page.locator("li", { hasText: "Fanpage hai" });
  await expect(one.getByText("Tăng lượt tải app")).toBeVisible();
  await expect(two.getByText("Tư vấn trong inbox")).toBeVisible();
  await expect(page.getByText("Tất cả fanpage đang dùng đã được gắn vào sản phẩm này.")).toBeVisible();

  // The popup is this app's own settings page; it is closed before it finishes loading.
  const popup = page.waitForEvent("popup");
  await one.getByTestId("link-fanpage-url").click();
  await (await popup).close();

  await one.getByTestId("link-edit-open").click();
  await retype(page, "link-edit-goal", "Bỏ dở");
  await one.getByTestId("link-edit-cancel").click();
  await expect(one.getByText("Tăng lượt tải app")).toBeVisible();

  await one.getByTestId("link-edit-open").click();
  await retype(page, "link-edit-goal", "Tăng lượt tải và đăng ký");
  await retype(page, "link-edit-audience", "Người học từ vựng");
  await one.getByTestId("link-edit-save").click();
  await page.reload();
  await expect(page.locator("li", { hasText: "Fanpage một" }).getByText("Tăng lượt tải và đăng ký")).toBeVisible();

  await two.getByTestId("link-remove-open").click();
  await two.getByTestId("link-remove-cancel").click();
  await expect(two.getByTestId("link-remove-open")).toBeVisible();

  await two.getByTestId("link-remove-open").click();
  await two.getByTestId("link-remove-confirm").click();
  await expect(page.locator("li", { hasText: "Fanpage hai" })).toHaveCount(0);
  await expect(page.getByTestId("link-add-fanpage")).toBeVisible();

  await page.goto("/fanpages");
  await page.locator("li", { hasText: "Fanpage một" }).getByTestId("fanpage-row-archive").click();
  await expect(page.locator("li", { hasText: "Fanpage một" })).toHaveCount(0);

  await page.goto("/products");
  await page.getByTestId("product-row-link").click();
  await page.getByTestId("product-tab-fanpages").click();
  const archived = page.locator("li", { hasText: "Fanpage một" });
  await expect(archived.getByText("Đã lưu trữ")).toBeVisible();
  await expect(archived.getByTestId("link-edit-open")).toBeDisabled();
  await expect(archived.getByTestId("link-remove-open")).toBeEnabled();
});

test("chưa có fanpage nào thì tab Fanpage dẫn sang trang tạo fanpage", async ({ page }) => {
  await createProduct(page, "Sản phẩm chưa có page");
  await page.getByTestId("product-tab-fanpages").click();
  await expect(page.getByText("Chưa có fanpage nào đang dùng.")).toBeVisible();

  await page.getByTestId("fanpage-tab-to-fanpages").click();
  await expect(page).toHaveURL(/\/fanpages$/);
  await expect(page.getByRole("heading", { level: 1, name: "Fanpage" })).toBeVisible();
});

test("hai sản phẩm cùng gắn một page: đang sửa mục tiêu ở sản phẩm này thì sang sản phẩm khác không mang chữ cũ", async ({ page }) => {
  await createFanpage(page, "Fanpage chung", LINK);
  await createProduct(page, "Sản phẩm X");
  await page.getByTestId("product-tab-fanpages").click();
  await page.getByTestId("link-add-fanpage").selectOption({ label: "Fanpage chung" });
  await page.getByTestId("link-add-goal").pressSequentially("Mục tiêu X");
  await page.getByTestId("link-add-submit").click();
  await expect(page.getByText("Mục tiêu X")).toBeVisible();

  await createProduct(page, "Sản phẩm Y");
  await page.getByTestId("product-tab-fanpages").click();
  await page.getByTestId("link-add-fanpage").selectOption({ label: "Fanpage chung" });
  await page.getByTestId("link-add-goal").pressSequentially("Mục tiêu Y");
  await page.getByTestId("link-add-submit").click();
  await expect(page.getByText("Mục tiêu Y")).toBeVisible();

  await page.getByTestId("nav-product").filter({ hasText: "Sản phẩm X" }).click();
  await page.getByTestId("product-tab-fanpages").click();
  await expect(page.getByText("Mục tiêu X")).toBeVisible();
  await page.getByTestId("link-edit-open").click();
  await retype(page, "link-edit-goal", "Chữ đang gõ cho X");

  await page.getByTestId("nav-product").filter({ hasText: "Sản phẩm Y" }).click();
  await page.getByTestId("product-tab-fanpages").click();
  await expect(page.getByText("Mục tiêu Y")).toBeVisible();
  await expect(page.getByTestId("link-edit-goal")).toHaveCount(0);

  await page.reload();
  await expect(page.getByText("Mục tiêu Y")).toBeVisible();
  await expect(page.getByTestId("link-edit-goal")).toHaveCount(0);
});

test("bấm đúp Gắn fanpage chỉ gắn một lần và không báo lỗi", async ({ page }) => {
  await createFanpage(page, "Fanpage đúp", LINK);
  await createProduct(page, "Sản phẩm đúp");
  await page.getByTestId("product-tab-fanpages").click();
  await page.getByTestId("link-add-fanpage").selectOption({ label: "Fanpage đúp" });
  await page.getByTestId("link-add-goal").pressSequentially("Mục tiêu một lần");
  await page.getByTestId("link-add-submit").dblclick();

  await expect(page.locator("li", { hasText: "Fanpage đúp" })).toHaveCount(1);
  await expect(page.getByText("Mục tiêu một lần")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("gõ mục tiêu tiếp ngay sau khi gắn page đầu xong: chữ gõ không bị mất", async ({ page }) => {
  await createFanpage(page, "Fanpage đầu", LINK);
  await createFanpage(page, "Fanpage sau", "https://www.facebook.com/sau");
  await createProduct(page, "Sản phẩm gắn liên tiếp");
  await page.getByTestId("product-tab-fanpages").click();

  await page.getByTestId("link-add-fanpage").selectOption({ label: "Fanpage đầu" });
  await page.getByTestId("link-add-goal").pressSequentially("Mục tiêu đầu");
  await page.getByTestId("link-add-submit").click();
  // Wait for what the user sees: the first link is saved and the goal field is cleared and editable again.
  await expect(page.getByTestId("link-add-goal")).toHaveValue("");
  await expect(page.getByTestId("link-add-goal")).toBeEditable();

  await page.getByTestId("link-add-fanpage").selectOption({ label: "Fanpage sau" });
  await page.getByTestId("link-add-goal").pressSequentially("Tư vấn trong inbox");
  await page.getByTestId("link-add-submit").click();
  await expect(page.locator("li", { hasText: "Fanpage sau" })).toBeVisible();

  await page.reload();
  await expect(page.locator("li", { hasText: "Fanpage sau" })).toContainText("Mục tiêu: Tư vấn trong inbox");
  await expect(page.locator("li", { hasText: "Fanpage đầu" })).toContainText("Mục tiêu: Mục tiêu đầu");
});
