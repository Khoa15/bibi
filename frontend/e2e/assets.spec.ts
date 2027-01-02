import type { Page, Request as PlaywrightRequest } from "@playwright/test";
import { expect, test } from "./fixtures";
import { callTool } from "./mcp";
import { clipMov, clipMp4, heavyClip, notMedia, photoJpg, photoPng, waitingPhotos } from "./media";

const EMPTY_ACTIVE = "Chưa có tài nguyên nào. Tải ảnh hoặc video lên để bắt đầu.";
const EMPTY_ARCHIVED = "Chưa có tài nguyên nào được lưu trữ.";
const EMPTY_FILTERED = "Không có tài nguyên nào khớp bộ lọc.";
const NOT_MEDIA = "Chỉ nhận ảnh JPG, PNG, WebP hoặc video MP4, MOV";

async function productId(name: string): Promise<number> {
  return ((await callTool("create_product", { name })) as { id: number }).id;
}

// A real click on the file input opens the chooser; the files are then set on that chooser.
async function chooseFiles(page: Page, files: string[]): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await page.getByTestId("asset-upload-input").click();
  (await chooser).setFiles(files);
}

function lineOf(page: Page, name: string) {
  return page.locator("li.upload-line", { hasText: name });
}

async function uploadAndWait(page: Page, files: string[], names: string[]): Promise<void> {
  await chooseFiles(page, files);
  for (const name of names) {
    await expect(lineOf(page, name).getByText("Đã tải lên")).toBeVisible();
  }
}

function cardOf(page: Page, name: string) {
  return page.locator("li.asset-card", { hasText: name });
}

test("chọn nhiều file: mỗi file một dòng, file lạ báo lỗi, file khác vẫn tải, Đóng bỏ dòng đã xong", async ({ page }) => {
  const id = await productId("Sản phẩm có ảnh");
  await page.goto(`/products/${id}/assets`);
  await expect(page.getByText(EMPTY_ACTIVE)).toBeVisible();

  await chooseFiles(page, [photoJpg(), notMedia(), photoPng(), clipMp4(), clipMov()]);
  await expect(lineOf(page, "ghi-chu.txt").getByText(NOT_MEDIA)).toBeVisible();
  for (const name of ["cay-xanh.jpg", "bien-bao.png", "gioi-thieu.mp4", "hau-truong.mov"]) {
    await expect(lineOf(page, name).getByText("Đã tải lên")).toBeVisible();
  }

  const image = cardOf(page, "cay-xanh.jpg").locator("img");
  await expect(image).toHaveAttribute("alt", "cay-xanh.jpg");
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(640);
  await expect(cardOf(page, "cay-xanh.jpg").getByText("640 × 480 px")).toBeVisible();
  const video = cardOf(page, "gioi-thieu.mp4").locator("video");
  await expect(video).toHaveAttribute("preload", "metadata");
  await expect(cardOf(page, "gioi-thieu.mp4").getByText("640 × 360 px · 0:02")).toBeVisible();

  await page.getByTestId("asset-upload-close").click();
  await expect(page.locator("li.upload-line")).toHaveCount(0);
  await expect(page.getByTestId("asset-upload-close")).toHaveCount(0);
});

test("lọc theo loại và theo thẻ, sửa thẻ của một video", async ({ page }) => {
  const id = await productId("Sản phẩm có thẻ");
  await page.goto(`/products/${id}/assets`);
  await uploadAndWait(page, [photoJpg(), clipMp4()], ["cay-xanh.jpg", "gioi-thieu.mp4"]);
  await expect(page.locator("li.asset-card")).toHaveCount(2);

  await page.getByTestId("asset-filter-video").click();
  await expect(page.locator("li.asset-card")).toHaveCount(1);
  await expect(cardOf(page, "gioi-thieu.mp4")).toBeVisible();
  await page.getByTestId("asset-filter-image").click();
  await expect(page.locator("li.asset-card")).toHaveCount(1);
  await expect(cardOf(page, "cay-xanh.jpg")).toBeVisible();
  await page.getByTestId("asset-filter-all").click();

  const video = cardOf(page, "gioi-thieu.mp4");
  await video.getByTestId("asset-edit-open").click();
  await page.getByTestId("asset-edit-tags").pressSequentially("bỏ đi");
  await page.locator("li.asset-card", { has: page.getByTestId("asset-edit-tags") }).getByTestId("asset-edit-cancel").click();
  await expect(page.getByTestId("asset-edit-tags")).toHaveCount(0);

  await video.getByTestId("asset-edit-open").click();
  const editor = page.locator("li.asset-card", { has: page.getByTestId("asset-edit-tags") });
  await page.getByTestId("asset-edit-tags").pressSequentially("mùa hè,  sản phẩm , ,mới");
  await editor.getByTestId("asset-edit-save").click();
  await expect(cardOf(page, "gioi-thieu.mp4").getByText("mùa hè, sản phẩm, mới")).toBeVisible();

  await page.getByTestId("asset-filter-tag").pressSequentially("sản phẩm");
  await page.getByTestId("asset-filter-tag").press("Enter");
  await expect(page.locator("li.asset-card")).toHaveCount(1);
  await expect(cardOf(page, "gioi-thieu.mp4")).toBeVisible();

  await page.getByTestId("asset-filter-tag").press("ControlOrMeta+A");
  await page.getByTestId("asset-filter-tag").pressSequentially("không có");
  await page.getByTestId("asset-filter-tag-apply").click();
  await expect(page.getByText(EMPTY_FILTERED)).toBeVisible();

  await page.getByTestId("asset-filter-tag").press("ControlOrMeta+A");
  await page.getByTestId("asset-filter-tag").press("Backspace");
  await page.getByTestId("asset-filter-tag").press("Enter");
  await expect(page.locator("li.asset-card")).toHaveCount(2);
});

test("lưu trữ rồi khôi phục tài nguyên", async ({ page }) => {
  const id = await productId("Sản phẩm lưu trữ tài nguyên");
  await page.goto(`/products/${id}/assets`);
  await uploadAndWait(page, [photoPng()], ["bien-bao.png"]);

  await cardOf(page, "bien-bao.png").getByTestId("asset-row-archive").click();
  await expect(page.getByText(EMPTY_ACTIVE)).toBeVisible();

  await page.getByTestId("asset-archived-toggle").click();
  await expect(page.getByTestId("asset-archived-toggle")).toHaveText("Xem mục đang dùng");
  const archived = cardOf(page, "bien-bao.png");
  await expect(archived.getByText("Đã lưu trữ")).toBeVisible();
  await expect(archived.getByTestId("asset-edit-open")).toBeDisabled();
  await archived.getByTestId("asset-row-restore").click();
  await expect(page.getByText(EMPTY_ARCHIVED)).toBeVisible();

  await page.getByTestId("asset-archived-toggle").click();
  await expect(cardOf(page, "bien-bao.png")).toBeVisible();
});

test("sản phẩm đã lưu trữ khóa tải lên, sửa thẻ và lưu trữ tài nguyên", async ({ page }) => {
  const id = await productId("Sản phẩm sẽ khóa");
  await page.goto(`/products/${id}/assets`);
  await uploadAndWait(page, [photoPng()], ["bien-bao.png"]);

  await page.goto(`/products/${id}`);
  await page.getByTestId("product-archive").click();
  await page.getByTestId("product-tab-assets").click();
  await expect(page.getByText("Sản phẩm đã lưu trữ, khôi phục trước khi tải lên hoặc sửa tài nguyên.")).toBeVisible();
  await expect(page.getByTestId("asset-upload-input")).toBeDisabled();
  await expect(cardOf(page, "bien-bao.png").getByTestId("asset-edit-open")).toBeDisabled();
  await expect(cardOf(page, "bien-bao.png").getByTestId("asset-row-archive")).toBeDisabled();
});

test("đang tải file thì rời trang phải hỏi: Ở lại giữ trang; Rời trang thì dừng, file chưa gửi không vào thư viện", async ({ page }) => {
  const id = await productId("Sản phẩm đang tải");
  await page.goto(`/products/${id}/assets`);
  await chooseFiles(page, [heavyClip(), ...waitingPhotos()]);
  await expect(lineOf(page, "nang.mp4").getByText("Đang tải lên")).toBeVisible();
  for (const name of ["cho-1.png", "cho-2.png"]) {
    await expect(lineOf(page, name).getByText("Đang chờ")).toBeVisible();
  }

  await page.getByTestId("nav-activity").click();
  await expect(page.getByTestId("asset-leave-stay")).toBeVisible();
  await page.getByTestId("asset-leave-stay").click();
  await expect(page).toHaveURL(new RegExp(`/products/${id}/assets$`));
  await expect(page.getByTestId("asset-leave-stay")).toBeHidden();

  // The request that was already sent may finish or be cut off; wait until it has ended either way.
  const isAssetPost = (request: PlaywrightRequest) =>
    request.method() === "POST" && /\/api\/products\/\d+\/assets$/.test(new URL(request.url()).pathname);
  for (const name of ["cho-1.png", "cho-2.png"]) {
    await expect(lineOf(page, name).getByText("Đang chờ")).toBeVisible();
  }
  const finished = page.waitForEvent("requestfinished", isAssetPost).catch(() => undefined);
  const failed = page.waitForEvent("requestfailed", isAssetPost).catch(() => undefined);
  await page.getByTestId("nav-activity").click();
  await expect(page.getByTestId("asset-leave-discard")).toBeVisible();
  await page.getByTestId("asset-leave-discard").click();
  await expect(page).toHaveURL(/\/activity$/);
  await Promise.race([finished, failed]);

  // Going back is in-app, so a stopped loop cannot be hidden by a reload. A new small upload,
  // which only finishes after the old queue would have sent its files, shows what the library holds.
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/products/${id}/assets$`));
  await expect(page.getByTestId("asset-upload-input")).toBeVisible();
  await chooseFiles(page, [photoJpg()]);
  await expect(lineOf(page, "cay-xanh.jpg").getByText("Đã tải lên")).toBeVisible();
  for (const name of ["cho-1.png", "cho-2.png"]) {
    await expect(cardOf(page, name)).toHaveCount(0);
  }
});
