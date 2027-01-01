import { expect, test } from "./fixtures";

test("bấm từng mục ở thanh bên, mở đúng trang", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/products$/);
  await expect(page.getByRole("heading", { level: 1, name: "Sản phẩm" })).toBeVisible();
  await expect(page.getByTestId("nav-products")).toHaveAttribute("aria-current", "page");

  await page.getByTestId("nav-fanpages").click();
  await expect(page).toHaveURL(/\/fanpages$/);
  await expect(page.getByRole("heading", { level: 1, name: "Fanpage" })).toBeVisible();
  await expect(page.getByTestId("nav-fanpages")).toHaveAttribute("aria-current", "page");

  await page.getByTestId("nav-activity").click();
  await expect(page).toHaveURL(/\/activity$/);
  await expect(page.getByRole("heading", { level: 1, name: "Nhật ký" })).toBeVisible();

  await page.getByTestId("nav-settings").click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole("heading", { level: 1, name: "Cài đặt" })).toBeVisible();

  await page.getByTestId("nav-products").click();
  await expect(page.getByRole("heading", { level: 1, name: "Sản phẩm" })).toBeVisible();
});

test('nhật ký trống hiện "Chưa có hoạt động nào"', async ({ page }) => {
  await page.goto("/activity");
  await expect(page.getByText("Chưa có hoạt động nào.")).toBeVisible();
});

test("cài đặt hiện cấu hình MCP thật và nút Sao chép đưa đúng nội dung vào clipboard", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/settings");

  const config = page.locator("pre");
  await expect(config).toContainText('"mcpServers"');
  await expect(config).toContainText("bibi.mcp_server");

  await page.getByTestId("settings-copy").click();
  await expect(page.getByText("Đã sao chép")).toBeVisible();

  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipboard).toBe(await config.textContent());
});

test("đường dẫn lạ có link quay về", async ({ page }) => {
  await page.goto("/khong-co-trang");
  await expect(page.getByRole("heading", { level: 1, name: "Không tìm thấy trang" })).toBeVisible();

  await page.getByTestId("not-found-home").click();
  await expect(page).toHaveURL(/\/products$/);
  await expect(page.getByRole("heading", { level: 1, name: "Sản phẩm" })).toBeVisible();
});
