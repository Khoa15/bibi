import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { WEB_URL } from "./lane";

const LINK = `${WEB_URL}/settings`;
const EMPTY_TEXT = "Chưa có sản phẩm nào. Bấm Tạo sản phẩm để bắt đầu.";

async function createProduct(page: Page, name: string): Promise<void> {
  await page.goto("/products");
  await page.getByTestId("product-create-open").click();
  await page.getByTestId("product-create-name").pressSequentially(name);
  await page.getByTestId("product-create-submit").click();
  await expect(page).toHaveURL(/\/products\/\d+$/);
}

async function retype(page: Page, testid: string, text: string): Promise<void> {
  const field = page.getByTestId(testid);
  await field.click();
  await field.press("ControlOrMeta+A");
  await field.pressSequentially(text);
}

// The outside page is this app's own settings page, and the popup closes before it finishes loading.
async function openLinkInPopup(page: Page, testid: string): Promise<void> {
  const popup = page.waitForEvent("popup");
  await page.getByTestId(testid).click();
  await (await popup).close();
}

test("danh sách trống có lời mời tạo sản phẩm", async ({ page }) => {
  await page.goto("/products");
  await expect(page.getByText(EMPTY_TEXT)).toBeVisible();

  await page.getByTestId("product-create-open").click();
  await expect(page.getByTestId("product-create-name")).toBeVisible();
});

test("tạo sản phẩm với tên, mô tả, link; tải lại trang vẫn còn", async ({ page }) => {
  await page.goto("/products");
  await page.getByTestId("product-create-open").click();
  await page.getByTestId("product-create-name").pressSequentially("App học từ vựng");
  await page.getByTestId("product-create-description").pressSequentially("Dòng đầu\nDòng hai");
  await page.getByTestId("product-create-url").pressSequentially(LINK);
  await page.getByTestId("product-create-submit").click();

  await expect(page).toHaveURL(/\/products\/\d+$/);
  await expect(page.getByRole("heading", { level: 1, name: "App học từ vựng" })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "App học từ vựng" })).toBeVisible();
  await expect(page.getByText("Dòng đầu")).toBeVisible();
  const link = page.getByTestId("product-url-link");
  await expect(link).toHaveAttribute("href", LINK);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  await expect(link).toHaveText(LINK);
  await openLinkInPopup(page, "product-url-link");

  await page.goto("/products");
  await expect(page.getByTestId("product-row-link")).toHaveText("App học từ vựng");
});

test("bấm đúp nút Tạo chỉ sinh một sản phẩm", async ({ page }) => {
  await page.goto("/products");
  await page.getByTestId("product-create-open").click();
  await page.getByTestId("product-create-name").pressSequentially("Sản phẩm đúp");
  await page.getByTestId("product-create-submit").dblclick();
  await expect(page).toHaveURL(/\/products\/\d+$/);

  await page.goto("/products");
  await expect(page.getByTestId("product-row-link")).toHaveCount(1);
  await page.goto("/activity");
  await expect(page.getByText('tạo sản phẩm "Sản phẩm đúp"')).toHaveCount(1);
});

test("tên trống và link sai báo lỗi cạnh ô, không mất chữ đã gõ", async ({ page }) => {
  await page.goto("/products");
  await page.getByTestId("product-create-open").click();
  const name = page.getByTestId("product-create-name");
  const url = page.getByTestId("product-create-url");
  await name.pressSequentially("   ");
  await url.pressSequentially("abc");
  await page.getByTestId("product-create-submit").click();

  await expect(page.getByText("Không được để trống")).toBeVisible();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("   ");

  await expect(page.getByText("URL phải bắt đầu bằng http:// hoặc https:// và có tên miền")).toBeVisible();
  await expect(url).toHaveAttribute("aria-invalid", "true");
  await expect(url).toHaveValue("abc");
});

test("hủy form tạo không lưu gì", async ({ page }) => {
  await page.goto("/products");
  await page.getByTestId("product-create-open").click();
  await page.getByTestId("product-create-name").pressSequentially("Không lưu");
  await page.getByTestId("product-create-cancel").click();

  await expect(page.getByTestId("product-create-name")).toHaveCount(0);
  await expect(page.getByText(EMPTY_TEXT)).toBeVisible();
  await page.goto("/activity");
  await expect(page.getByText("Chưa có hoạt động nào.")).toBeVisible();
});

test("sửa tên, thanh bên đổi theo", async ({ page }) => {
  await createProduct(page, "Tên cũ");

  await page.getByTestId("product-edit").click();
  await retype(page, "product-edit-name", "Tên bỏ dở");
  await page.getByTestId("product-edit-cancel").click();
  await expect(page.getByRole("heading", { level: 1, name: "Tên cũ" })).toBeVisible();
  await expect(page.getByTestId("nav-product")).toHaveText("Tên cũ");

  await page.getByTestId("product-edit").click();
  await retype(page, "product-edit-name", "Tên mới");
  await retype(page, "product-edit-description", "Mô tả mới");
  await retype(page, "product-edit-url", LINK);
  await page.getByTestId("product-edit-save").click();
  await expect(page.getByRole("heading", { level: 1, name: "Tên mới" })).toBeVisible();
  await expect(page.getByTestId("nav-product")).toHaveText("Tên mới");

  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Tên mới" })).toBeVisible();
  await expect(page.getByText("Mô tả mới")).toBeVisible();
  await expect(page.getByTestId("nav-product")).toHaveText("Tên mới");

  await page.getByTestId("nav-product").click();
  await expect(page).toHaveURL(/\/products\/\d+$/);
  await expect(page.getByRole("heading", { level: 1, name: "Tên mới" })).toBeVisible();
});

test("lưu trữ rồi khôi phục từ bộ lọc Đã lưu trữ; khi đang lưu trữ các nút sửa bị khóa", async ({ page }) => {
  await createProduct(page, "Sản phẩm lưu trữ");

  await page.getByTestId("product-archive").click();
  await expect(page.getByText("Sản phẩm này đã được lưu trữ.")).toBeVisible();
  await expect(page.getByTestId("product-edit")).toBeDisabled();
  await expect(page.getByTestId("nav-product")).toHaveCount(0);

  await page.reload();
  await expect(page.getByText("Sản phẩm này đã được lưu trữ.")).toBeVisible();
  await expect(page.getByTestId("product-edit")).toBeDisabled();
  await page.getByTestId("product-restore").click();
  await expect(page.getByTestId("product-edit")).toBeEnabled();
  await expect(page.getByTestId("nav-product")).toHaveText("Sản phẩm lưu trữ");

  await page.getByTestId("product-archive").click();
  await page.goto("/products");
  await expect(page.getByText(EMPTY_TEXT)).toBeVisible();
  await page.getByTestId("products-filter-archived").click();
  await expect(page.getByTestId("product-row-link")).toHaveText("Sản phẩm lưu trữ");
  await page.getByTestId("product-row-restore").click();
  await expect(page.getByTestId("product-row-restore")).toHaveCount(0);
  await expect(page.getByText("Chưa có sản phẩm nào được lưu trữ.")).toBeVisible();

  await page.getByTestId("products-filter-active").click();
  await expect(page.getByTestId("product-row-link")).toHaveText("Sản phẩm lưu trữ");
});

test("mã sản phẩm sai hoặc không tìm thấy có link về danh sách", async ({ page }) => {
  await page.goto("/products/abc");
  await expect(page.getByText("Mã sản phẩm không hợp lệ.")).toBeVisible();
  await page.getByTestId("product-back-list").click();
  await expect(page).toHaveURL(/\/products$/);

  await page.goto("/products/999999");
  await expect(page.getByText("Không tìm thấy sản phẩm này.")).toBeVisible();
});

test("đang sửa sản phẩm này mà chuyển sang sản phẩm khác thì form không mang theo chữ cũ", async ({ page }) => {
  await createProduct(page, "Sản phẩm A");
  await createProduct(page, "Sản phẩm B");

  await page.getByTestId("nav-product").filter({ hasText: "Sản phẩm A" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Sản phẩm A" })).toBeVisible();
  await page.getByTestId("product-edit").click();
  await retype(page, "product-edit-name", "Chữ đang gõ cho A");

  await page.getByTestId("nav-product").filter({ hasText: "Sản phẩm B" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Sản phẩm B" })).toBeVisible();
  await expect(page.getByTestId("product-edit-name")).toHaveCount(0);

  await page.getByTestId("product-edit").click();
  await expect(page.getByTestId("product-edit-name")).toHaveValue("Sản phẩm B");
  await page.getByTestId("product-edit-cancel").click();

  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Sản phẩm B" })).toBeVisible();
  await page.getByTestId("nav-product").filter({ hasText: "Sản phẩm A" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Sản phẩm A" })).toBeVisible();
  await expect(page.getByTestId("product-edit-name")).toHaveCount(0);
});
