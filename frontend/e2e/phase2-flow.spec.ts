import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { photoJpg } from "./media";
import { SITE, fillField, pickOption } from "./posts-helpers";

const PRODUCT = "Hộp quà tre";
const PAGE_A = "Trang Nhà Xanh";
const PAGE_B = "Trang Cộng Đồng";
const IDEA = "Quay cảnh mở hộp quà tre";
const SERIES = "Ra mắt hộp quà";
const POST_ONE = "Hộp quà mở ra";
const POST_TWO = "Quy trình gói quà";
const PHOTO_NAME = "cay-xanh.jpg";

// Creates a product from the products page and returns its id from the address.
async function createProduct(page: Page): Promise<number> {
  await page.goto("/products");
  await page.getByTestId("product-create-open").click();
  await page.getByTestId("product-create-name").pressSequentially(PRODUCT);
  await page.getByTestId("product-create-submit").click();
  await expect(page).toHaveURL(/\/products\/\d+$/);
  return Number(new URL(page.url()).pathname.split("/")[2]);
}

async function createFanpage(page: Page, name: string, url: string): Promise<void> {
  await page.goto("/fanpages");
  await page.getByTestId("fanpage-create-open").click();
  await page.getByTestId("fanpage-create-name").pressSequentially(name);
  await page.getByTestId("fanpage-create-url").pressSequentially(url);
  await page.getByTestId("fanpage-create-submit").click();
  await expect(page.locator("li", { hasText: name })).toBeVisible();
}

async function linkFanpage(page: Page, name: string, goal: string): Promise<void> {
  await pickOption(page, "link-add-fanpage", name);
  await page.getByTestId("link-add-goal").pressSequentially(goal);
  await page.getByTestId("link-add-submit").click();
  const row = page.locator("li.link-row", { hasText: name });
  await expect(row).toBeVisible();
  await expect(row.getByText(goal)).toBeVisible();
}

// Writes one version: body, one hook picked, optionally a photo; saves it and checks the preview equals what was saved.
async function writeVariant(page: Page, fanpage: string, hook: string, body: string, withPhoto: boolean): Promise<string> {
  await page.getByTestId("post-variant-tab").filter({ hasText: fanpage }).click();
  await expect(page.locator("section.variant-editor")).toHaveAttribute("aria-label", `Bản cho ${fanpage}`);

  await fillField(page, "variant-body", body);
  await page.getByTestId("hook-add").click();
  await fillField(page, "hook-text", hook);
  await page.getByTestId("hook-pick").click();

  if (withPhoto) {
    await pickOption(page, "variant-type", "photo");
    await page.getByTestId("asset-picker-open").click();
    await page.getByTestId("asset-picker-item").click();
    await expect(page.getByTestId("asset-picker-item")).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("asset-picker-done").click();
    await expect(page.locator("li.asset-thumb", { hasText: PHOTO_NAME })).toBeVisible();
  }

  await expect(page.getByText("Còn thay đổi chưa lưu")).toBeVisible();
  await page.getByTestId("variant-save").click();
  await expect(page.getByText("Còn thay đổi chưa lưu")).toHaveCount(0);
  await expect(page.getByTestId("variant-approve")).toBeEnabled();

  const expected = `${hook}\n\n${body}`;
  await expect.poll(() => page.locator("section.preview .multiline").textContent()).toBe(expected);
  return expected;
}

// Approves the shown version, then copies it and checks the clipboard holds the approved text.
async function approveAndCopy(page: Page, expected: string): Promise<void> {
  await page.getByTestId("variant-approve").click();
  await expect(page.getByTestId("variant-body")).toHaveAttribute("readonly", "");
  await expect(page.getByTestId("variant-save")).toHaveCount(0);
  await page.getByTestId("variant-copy").click();
  await expect(page.getByText("Đã sao chép")).toBeVisible();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(expected);
}

// Fills the post form on the posts page and submits it; the editor of the new post opens.
async function submitPostForm(page: Page, title: string): Promise<void> {
  await page.getByTestId("post-create-title").pressSequentially(title);
  await pickOption(page, "post-create-series", SERIES);
  await page.locator("label", { hasText: PAGE_A }).getByTestId("post-create-fanpage").check();
  await page.locator("label", { hasText: PAGE_B }).getByTestId("post-create-fanpage").check();
  await page.getByTestId("post-create-submit").click();
  await expect(page).toHaveURL(/\/products\/\d+\/posts\/\d+$/);
  await expect(page.getByTestId("post-title")).toHaveValue(title);
}

test("xong khi 1 giai đoạn 2: từ ý tưởng tới hai bài đã duyệt, chỉ bằng thao tác trên website", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: SITE });

  // Product and two fanpages, both linked with their own goal.
  const productId = await createProduct(page);
  await createFanpage(page, PAGE_A, "https://www.facebook.com/trang-nha-xanh");
  await createFanpage(page, PAGE_B, "https://www.facebook.com/trang-cong-dong");
  await page.goto(`/products/${productId}`);
  await page.getByTestId("product-tab-fanpages").click();
  await expect(page.getByText("Sản phẩm này chưa gắn fanpage nào.")).toBeVisible();
  await linkFanpage(page, PAGE_A, "Tăng tương tác");
  await linkFanpage(page, PAGE_B, "Đưa người xem tới cửa hàng");
  await expect(page.locator("li.link-row")).toHaveCount(2);

  // An idea, then a series.
  await page.getByTestId("product-tab-ideas").click();
  await page.getByTestId("idea-create-open").click();
  await page.getByTestId("idea-create-content").pressSequentially(IDEA);
  await page.getByTestId("idea-create-submit").click();
  const ideaRow = page.locator("li", { hasText: IDEA });
  await expect(ideaRow).toBeVisible();
  await expect(ideaRow.getByText("do bạn thêm")).toBeVisible();

  await page.getByTestId("product-tab-series").click();
  await page.getByTestId("series-create-open").click();
  await page.getByTestId("series-create-title").pressSequentially(SERIES);
  await page.getByTestId("series-create-submit").click();
  await expect(page.locator("li", { hasText: SERIES })).toBeVisible();

  // A real photo, made by ffmpeg at run time, uploaded through the file chooser.
  await page.getByTestId("product-tab-assets").click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByTestId("asset-upload-input").click();
  (await chooser).setFiles(photoJpg());
  await expect(page.locator("li.upload-line", { hasText: PHOTO_NAME }).getByText("Đã tải lên")).toBeVisible();

  // The first post starts from the idea: the form shows it, and the post opens after saving.
  await page.getByTestId("product-tab-ideas").click();
  await ideaRow.getByTestId("idea-row-write").click();
  await expect(page).toHaveURL(/\/posts\?idea=\d+$/);
  await expect(page.getByText(IDEA)).toBeVisible();
  await expect(page.getByTestId("post-create-title")).toHaveValue("");
  await submitPostForm(page, POST_ONE);

  // Post one: version for page A with a photo, version for page B as text; each text and hook differs.
  const onePhotoA = await writeVariant(
    page,
    PAGE_A,
    "Mở hộp mà không cần kéo băng",
    "Hộp tre gói sẵn, chỉ cần rút một dải ruy băng là mở được.",
    true,
  );
  await approveAndCopy(page, onePhotoA);
  const oneB = await writeVariant(
    page,
    PAGE_B,
    "Nhà bạn có trẻ nhỏ?",
    "Hộp tre có nắp trượt an toàn, người lớn và trẻ em đều mở được.",
    false,
  );
  await approveAndCopy(page, oneB);

  // Post two, typed on the posts list: its own text and hooks.
  await page.getByTestId("product-tab-posts").click();
  await page.getByTestId("post-create-open").click();
  await submitPostForm(page, POST_TWO);
  const twoA = await writeVariant(
    page,
    PAGE_A,
    "Ba bước gói một hộp quà",
    "Đặt giấy kraft, xếp món đồ, buộc ruy băng xanh là xong.",
    false,
  );
  await approveAndCopy(page, twoA);
  const twoB = await writeVariant(
    page,
    PAGE_B,
    "Làm quà trong năm phút",
    "Mẫu gói này dành cho người bận rộn, đọc xong là làm được ngay.",
    false,
  );
  await approveAndCopy(page, twoB);

  // The posts list: both posts, the series on each, and every version approved.
  await page.getByTestId("product-tab-posts").click();
  await expect(page.getByTestId("post-row-title")).toHaveCount(2);
  for (const title of [POST_ONE, POST_TWO]) {
    const row = page.locator("li.post-row", { hasText: title });
    await expect(row.locator(".badge", { hasText: SERIES })).toBeVisible();
    await expect(row.locator(".variant-status li")).toHaveCount(2);
    await expect(row.getByText(`${PAGE_A}: Đã duyệt`, { exact: true })).toBeVisible();
    await expect(row.getByText(`${PAGE_B}: Đã duyệt`, { exact: true })).toBeVisible();
  }

  // The series: both posts in order, each with its versions.
  await page.getByTestId("product-tab-series").click();
  await page.locator("li", { hasText: SERIES }).getByTestId("series-row-open").click();
  await expect(page.locator("ol.series-posts > li strong")).toHaveText([POST_ONE, POST_TWO]);
  await expect(page.locator("ol.series-posts > li").nth(0)).toContainText(`${PAGE_A}: Đã duyệt`);
  await expect(page.locator("ol.series-posts > li").nth(1)).toContainText(`${PAGE_B}: Đã duyệt`);

  // The activity page: every step above is in the log, all by the person.
  await page.getByTestId("nav-activity").click();
  await expect(page).toHaveURL(/\/activity$/);
  const expectedLines = [
    `tạo sản phẩm "${PRODUCT}"`,
    `tạo fanpage "${PAGE_A}"`,
    `tạo fanpage "${PAGE_B}"`,
    `lưu mục tiêu của fanpage "${PAGE_A}" cho sản phẩm "${PRODUCT}"`,
    `thêm ý tưởng "${IDEA}"`,
    `tạo chuỗi bài "${SERIES}"`,
    `tải lên tài nguyên "${PHOTO_NAME}"`,
    `tạo bài "${POST_ONE}"`,
    `tạo bài "${POST_TWO}"`,
    `duyệt bản của fanpage "${PAGE_A}" trong bài "${POST_ONE}"`,
    `duyệt bản của fanpage "${PAGE_B}" trong bài "${POST_ONE}"`,
    `duyệt bản của fanpage "${PAGE_A}" trong bài "${POST_TWO}"`,
    `duyệt bản của fanpage "${PAGE_B}" trong bài "${POST_TWO}"`,
  ];
  const shown = () =>
    page.locator("li.activity-row").evaluateAll((items) =>
      items.map((item) => ({
        who: item.querySelector(".activity-who")?.textContent ?? "",
        text: item.querySelector(".activity-text")?.textContent ?? "",
      })),
    );
  await expect.poll(async () => (await shown()).map((row) => row.text)).toEqual(expect.arrayContaining(expectedLines));
  expect(new Set((await shown()).map((row) => row.who))).toEqual(new Set(["Bạn"]));
});
