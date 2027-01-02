import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { WEB_URL } from "./lane";
import { callTool } from "./mcp";

const LINK = `${WEB_URL}/settings`;
const EMPTY_ACTIVE = "Chưa có ý tưởng nào. Bấm Thêm ý tưởng để bắt đầu.";
const EMPTY_ARCHIVED = "Chưa có ý tưởng nào được lưu trữ.";

async function createProduct(name: string): Promise<number> {
  const product = (await callTool("create_product", { name })) as { id: number };
  return product.id;
}

async function retype(page: Page, testid: string, text: string): Promise<void> {
  const field = page.getByTestId(testid);
  await field.click();
  await field.press("ControlOrMeta+A");
  await field.pressSequentially(text);
}

async function addIdea(page: Page, content: string): Promise<void> {
  await page.getByTestId("idea-create-open").click();
  await page.getByTestId("idea-create-content").pressSequentially(content);
  await page.getByTestId("idea-create-submit").click();
  await expect(page.locator("li", { hasText: content })).toBeVisible();
}

test("thêm, sửa, hủy sửa, lưu trữ, khôi phục ý tưởng", async ({ page }) => {
  const productId = await createProduct("Sản phẩm có ý tưởng");
  await page.goto(`/products/${productId}/ideas`);
  await expect(page.getByText(EMPTY_ACTIVE)).toBeVisible();

  await page.getByTestId("idea-create-open").click();
  await page.getByTestId("idea-create-content").pressSequentially("Bỏ dở");
  await page.getByTestId("idea-create-cancel").click();
  await expect(page.getByTestId("idea-create-content")).toHaveCount(0);
  await expect(page.getByText(EMPTY_ACTIVE)).toBeVisible();

  await page.getByTestId("idea-create-open").click();
  await page.getByTestId("idea-create-content").pressSequentially("Quay video mở hộp sản phẩm");
  await page.getByTestId("idea-create-url").pressSequentially("https://www.facebook.com/trang-hop");
  await page.getByTestId("idea-create-submit").click();
  const row = page.locator("li", { hasText: "Quay video mở hộp sản phẩm" });
  await expect(row).toBeVisible();
  await expect(row.getByText("do bạn thêm")).toBeVisible();

  await page.reload();
  await expect(row).toBeVisible();

  await row.getByTestId("idea-edit-open").click();
  const editor = page.locator("li", { has: page.getByTestId("idea-edit-content") });
  await retype(page, "idea-edit-content", "Sửa tay ý tưởng");
  await editor.getByTestId("idea-edit-cancel").click();
  await expect(row.getByText("Quay video mở hộp sản phẩm")).toBeVisible();
  await expect(page.getByTestId("idea-edit-content")).toHaveCount(0);

  await row.getByTestId("idea-edit-open").click();
  await retype(page, "idea-edit-content", "Quay video so sánh hai loại");
  await retype(page, "idea-edit-url", "https://www.facebook.com/so-sanh");
  await editor.getByTestId("idea-edit-save").click();
  const edited = page.locator("li", { hasText: "Quay video so sánh hai loại" });
  await expect(edited).toBeVisible();
  await expect(edited.getByTestId("idea-row-url")).toHaveText("https://www.facebook.com/so-sanh");

  await edited.getByTestId("idea-row-archive").click();
  await expect(edited).toHaveCount(0);

  await page.getByTestId("idea-archived-toggle").click();
  await expect(page.getByTestId("idea-archived-toggle")).toHaveText("Xem mục đang dùng");
  const archived = page.locator("li", { hasText: "Quay video so sánh hai loại" });
  await expect(archived.getByText("Đã lưu trữ")).toBeVisible();
  await expect(archived.getByTestId("idea-edit-open")).toBeDisabled();
  await archived.getByTestId("idea-row-restore").click();
  await expect(page.getByText(EMPTY_ARCHIVED)).toBeVisible();

  await page.getByTestId("idea-archived-toggle").click();
  await expect(page.locator("li", { hasText: "Quay video so sánh hai loại" })).toBeVisible();
});

test("ý tưởng do Claude thêm ghi rõ nguồn; link mở tab mới đúng địa chỉ", async ({ page }) => {
  const productId = await createProduct("Sản phẩm nguồn");
  await callTool("create_idea", { product_id: productId, content: "Claude gợi ý chủ đề mùa hè" });
  await page.goto(`/products/${productId}/ideas`);
  const fromClaude = page.locator("li", { hasText: "Claude gợi ý chủ đề mùa hè" });
  await expect(fromClaude.getByText("do Claude thêm")).toBeVisible();

  await addIdea(page, "Bạn thêm có link");
  await page.getByTestId("idea-create-open").click();
  await page.getByTestId("idea-create-content").pressSequentially("Mở link thử");
  await page.getByTestId("idea-create-url").pressSequentially(LINK);
  await page.getByTestId("idea-create-submit").click();
  const link = page.locator("li", { hasText: "Mở link thử" }).getByTestId("idea-row-url");
  await expect(link).toHaveAttribute("href", LINK);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");

  // The popup is this app's own settings page; it is closed before it finishes loading.
  const popup = page.waitForEvent("popup");
  await link.click();
  await (await popup).close();
});

test("nội dung trống báo lỗi cạnh ô và đưa con trỏ vào ô đó, chữ khác vẫn còn", async ({ page }) => {
  const productId = await createProduct("Sản phẩm lỗi");
  await page.goto(`/products/${productId}/ideas`);
  await page.getByTestId("idea-create-open").click();
  await page.getByTestId("idea-create-url").pressSequentially("https://www.facebook.com/con-lai");
  await page.getByTestId("idea-create-submit").click();

  const content = page.getByTestId("idea-create-content");
  await expect(page.locator("#idea-create-content-error")).toHaveText("Không được để trống");
  await expect(content).toBeFocused();
  await expect(page.getByTestId("idea-create-url")).toHaveValue("https://www.facebook.com/con-lai");
});

test("sản phẩm đã lưu trữ: không còn nút thêm, nút sửa và lưu trữ ý tưởng bị khóa", async ({ page }) => {
  const productId = await createProduct("Sản phẩm sẽ lưu trữ");
  await callTool("create_idea", { product_id: productId, content: "Ý tưởng còn lại" });
  await page.goto(`/products/${productId}`);
  await page.getByTestId("product-archive").click();
  await expect(page.getByTestId("product-restore")).toBeVisible();

  await page.getByTestId("product-tab-ideas").click();
  await expect(page).toHaveURL(new RegExp(`/products/${productId}/ideas$`));
  await expect(page.getByText("Sản phẩm đã lưu trữ, khôi phục trước khi thêm hoặc sửa ý tưởng.")).toBeVisible();
  await expect(page.getByTestId("idea-create-open")).toHaveCount(0);
  const row = page.locator("li", { hasText: "Ý tưởng còn lại" });
  await expect(row.getByTestId("idea-edit-open")).toBeDisabled();
  await expect(row.getByTestId("idea-row-archive")).toBeDisabled();
});
