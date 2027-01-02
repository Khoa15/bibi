import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { callTool } from "./mcp";
import { setTable } from "./dbfault";

const SUMMARY = "App học từ vựng giúp bạn nhớ từ mới mỗi ngày.";
const LABEL_EMPTY = "Chưa có hồ sơ";
const LABEL_YOU = "Nháp · do bạn sửa";
const LABEL_CLAUDE = "Nháp · do Claude đề xuất";
const LABEL_ACTIVE_1 = "Đang dùng · phiên bản 1";
const CONFLICT = "Nháp đã thay đổi từ lúc bạn đọc. Chữ bạn đang gõ vẫn còn ở đây.";

function productIdOf(page: Page): number {
  const match = /\/products\/(\d+)/.exec(new URL(page.url()).pathname);
  if (match === null) throw new Error(`Không thấy mã sản phẩm trong ${page.url()}`);
  return Number(match[1]);
}

async function createProduct(page: Page, name: string): Promise<number> {
  await page.goto("/products");
  await page.getByTestId("product-create-open").click();
  await page.getByTestId("product-create-name").pressSequentially(name);
  await page.getByTestId("product-create-submit").click();
  await expect(page).toHaveURL(/\/products\/\d+$/);
  return productIdOf(page);
}

async function typeIn(page: Page, testid: string, text: string, index = 0): Promise<void> {
  const field = page.getByTestId(testid).nth(index);
  // Fields are read-only while a save is running; typing then would lose the first letters.
  await expect(field).toBeEditable();
  await field.click();
  await field.pressSequentially(text);
}

async function retype(page: Page, testid: string, text: string, index = 0): Promise<void> {
  const field = page.getByTestId(testid).nth(index);
  // Fields are read-only while a save is running; typing then would lose the first letters.
  await expect(field).toBeEditable();
  await field.click();
  await field.press("ControlOrMeta+A");
  await field.pressSequentially(text);
}

// The three parts that apply needs, typed by hand.
async function fillRequired(page: Page, summary: string): Promise<void> {
  await typeIn(page, "profile-summary", summary);
  await page.getByTestId("profile-audience-add").click();
  await typeIn(page, "profile-audience-description", "Người đi làm bận rộn");
  await typeIn(page, "profile-voice-description", "Thân thiện, gần gũi");
}

// Claude's side of the work: read the draft revision through MCP, then propose, as the tool description asks.
async function claudeProposes(productId: number, content: Record<string, unknown>): Promise<void> {
  const detail = (await callTool("get_product", { product_id: productId })) as { draft_revision: number };
  await callTool("propose_product_profile", { product_id: productId, content, revision: detail.draft_revision });
}

test("điền mọi ô hồ sơ, lưu, tải lại, áp dụng thành phiên bản 1", async ({ page }) => {
  await createProduct(page, "Từ vựng");
  await expect(page.getByText(LABEL_EMPTY, { exact: true })).toBeVisible();

  await typeIn(page, "profile-needs-confirmation", "Giá 99.000đ có đúng không?");
  await typeIn(page, "profile-summary", SUMMARY);

  await page.getByTestId("profile-audience-add").click();
  await typeIn(page, "profile-audience-description", "Người đi làm bận rộn");
  await typeIn(page, "profile-audience-pains", "Quên từ sau vài ngày\nKhông có thời gian học", 0);
  await typeIn(page, "profile-audience-desires", "Nói tự tin khi giao tiếp", 0);
  await page.getByTestId("profile-audience-add").click();
  await typeIn(page, "profile-audience-description", "Học sinh cấp 2", 1);
  await page.getByTestId("profile-audience-remove").nth(1).click();
  await expect(page.getByTestId("profile-audience-description")).toHaveCount(1);

  await typeIn(page, "profile-differentiators", "Ôn theo thẻ\nNhắc học đúng giờ");

  for (let i = 0; i < 5; i += 1) await page.getByTestId("profile-personality-add").click();
  await expect(page.getByTestId("profile-personality-add")).toBeDisabled();
  await page.getByTestId("profile-trait-remove").nth(4).click();
  await expect(page.getByTestId("profile-personality-add")).toBeEnabled();
  const traits = [
    ["Thân thiện", "Luôn động viên người học"],
    ["Kiên nhẫn", "Giải thích lại khi cần"],
    ["Vui vẻ", "Dùng ví dụ hài hước"],
    ["Chu đáo", "Nhắc việc đúng lúc"],
  ];
  for (const [index, [adjective, explanation]] of traits.entries()) {
    await typeIn(page, "profile-trait-adjective", adjective, index);
    await typeIn(page, "profile-trait-explanation", explanation, index);
  }

  await typeIn(page, "profile-voice-description", "Gần gũi, rõ ràng, không kiểu cách");
  await typeIn(page, "profile-voice-pronouns", "mình - bạn");
  await typeIn(page, "profile-voice-do", "Dùng ví dụ đời thường\nXưng hô thân mật");
  await typeIn(page, "profile-voice-dont", "Hứa hẹn kết quả tuyệt đối");
  await typeIn(page, "profile-voice-samples", "Cùng học thêm 5 từ hôm nay nhé!");

  await page.getByTestId("profile-color-add").click();
  await typeIn(page, "profile-color-hex", "#1F6464", 0);
  await page.getByTestId("profile-color-add").click();
  await typeIn(page, "profile-color-hex", "#F2A541", 1);
  await page.getByTestId("profile-color-role").nth(1).click();
  await page.getByTestId("profile-color-role").nth(1).selectOption({ label: "Nhấn" });
  await page.getByTestId("profile-color-add").click();
  await page.getByTestId("profile-color-remove").nth(2).click();
  await expect(page.getByTestId("profile-color-hex")).toHaveCount(2);
  await expect(page.locator(".color-swatch")).toHaveCount(2);

  await retype(page, "profile-language", "vi");
  await typeIn(page, "profile-prohibitions", "Hứa đạt điểm cao\nSo sánh trực tiếp với đối thủ");

  await page.getByTestId("profile-save-draft").click();
  await expect(page.getByText(LABEL_YOU, { exact: true })).toBeVisible();
  await expect(page.getByText("Có thay đổi chưa lưu")).toHaveCount(0);

  await page.reload();
  await expect(page.getByText(LABEL_YOU, { exact: true })).toBeVisible();
  await expect(page.getByTestId("profile-needs-confirmation")).toHaveValue("Giá 99.000đ có đúng không?");
  await expect(page.getByTestId("profile-summary")).toHaveValue(SUMMARY);
  await expect(page.getByTestId("profile-audience-description")).toHaveValue("Người đi làm bận rộn");
  await expect(page.getByTestId("profile-audience-pains")).toHaveValue("Quên từ sau vài ngày\nKhông có thời gian học");
  await expect(page.getByTestId("profile-audience-desires")).toHaveValue("Nói tự tin khi giao tiếp");
  await expect(page.getByTestId("profile-differentiators")).toHaveValue("Ôn theo thẻ\nNhắc học đúng giờ");
  await expect(page.getByTestId("profile-trait-adjective")).toHaveCount(4);
  await expect(page.getByTestId("profile-trait-explanation").nth(3)).toHaveValue("Nhắc việc đúng lúc");
  await expect(page.getByTestId("profile-voice-pronouns")).toHaveValue("mình - bạn");
  await expect(page.getByTestId("profile-voice-do")).toHaveValue("Dùng ví dụ đời thường\nXưng hô thân mật");
  await expect(page.getByTestId("profile-color-hex").nth(1)).toHaveValue("#F2A541");
  await expect(page.getByTestId("profile-color-role").nth(1)).toHaveValue("accent");
  await expect(page.getByTestId("profile-prohibitions")).toHaveValue("Hứa đạt điểm cao\nSo sánh trực tiếp với đối thủ");

  await page.getByTestId("profile-apply").click();
  await expect(page.getByText(LABEL_ACTIVE_1, { exact: true })).toBeVisible();
  await expect(page.getByTestId("profile-apply")).toBeDisabled();
  await page.reload();
  await expect(page.getByText(LABEL_ACTIVE_1, { exact: true })).toBeVisible();
  await expect(page.getByTestId("profile-summary")).toHaveValue(SUMMARY);
});

test("áp dụng khi thiếu trường chỉ rõ Tóm tắt, Đối tượng, Giọng văn", async ({ page }) => {
  await createProduct(page, "Thiếu trường");
  await typeIn(page, "profile-differentiators", "Ôn theo thẻ");
  await page.getByTestId("profile-save-draft").click();
  await expect(page.getByText(LABEL_YOU, { exact: true })).toBeVisible();

  await page.getByTestId("profile-apply").click();
  await expect(page.getByText("Còn thiếu: Tóm tắt, Đối tượng, Giọng văn", { exact: true })).toBeVisible();
  await expect(page.getByText(LABEL_YOU, { exact: true })).toBeVisible();
});

test("bấm đúp Áp dụng chỉ sinh một phiên bản", async ({ page }) => {
  await createProduct(page, "Bấm đúp");
  await fillRequired(page, "Đồ uống ít đường");
  await page.getByTestId("profile-save-draft").click();
  await expect(page.getByText(LABEL_YOU, { exact: true })).toBeVisible();

  await page.getByTestId("profile-apply").dblclick();
  await expect(page.getByText(LABEL_ACTIVE_1, { exact: true })).toBeVisible();
  await page.getByTestId("product-tab-versions").click();
  await expect(page.getByTestId("version-open")).toHaveCount(1);
  await expect(page.getByText("Phiên bản 2")).toHaveCount(0);
});

test("nháp do Claude gửi qua MCP hiện nhãn và phần Cần xác nhận", async ({ page }) => {
  const productId = await createProduct(page, "Nháp Claude");
  await claudeProposes(productId, {
    summary: "Ứng dụng học từ vựng theo thẻ",
    audiences: [{ description: "Người đi làm", pains: ["Quên từ"], desires: [] }],
    voice: { description: "Thân thiện" },
    needs_confirmation: ["Giá 99.000đ có đúng không?"],
  });

  await page.reload();
  await expect(page.getByText(LABEL_CLAUDE, { exact: true })).toBeVisible();
  await expect(page.getByLabel("Cần xác nhận")).toHaveValue("Giá 99.000đ có đúng không?");
  await expect(page.getByTestId("profile-summary")).toHaveValue("Ứng dụng học từ vựng theo thẻ");
});

test("so sánh chỉ hiện trường khác nhau", async ({ page }) => {
  await createProduct(page, "So sánh");
  await fillRequired(page, "Tóm tắt cũ của đồ uống");
  await page.getByTestId("profile-save-draft").click();
  await page.getByTestId("profile-apply").click();
  await expect(page.getByText(LABEL_ACTIVE_1, { exact: true })).toBeVisible();

  await retype(page, "profile-summary", "Tóm tắt mới của đồ uống");
  await page.getByTestId("profile-compare-toggle").click();
  const table = page.getByRole("table");
  await expect(table.getByRole("rowheader", { name: "Tóm tắt", exact: true })).toBeVisible();
  await expect(table.getByRole("row")).toHaveCount(2);
  await expect(table.getByRole("cell", { name: "Tóm tắt cũ của đồ uống", exact: true })).toBeVisible();
  await expect(table.getByRole("cell", { name: "Tóm tắt mới của đồ uống", exact: true })).toBeVisible();
  await expect(table.getByText("Giọng văn")).toHaveCount(0);

  await page.getByTestId("profile-save-draft").click();
  await retype(page, "profile-summary", "Tóm tắt cũ của đồ uống");
  await page.getByTestId("profile-save-draft").click();
  await expect(page.getByText("Không có khác biệt so với bản đang dùng.", { exact: true })).toBeVisible();
});

test("Claude đổi nháp lúc đang gõ: giữ chữ, Tải bản mới", async ({ page }) => {
  const productId = await createProduct(page, "Xung đột một");
  await typeIn(page, "profile-summary", "Chữ tôi đang gõ");
  await claudeProposes(productId, { summary: "Bản Claude đề xuất" });

  await page.getByTestId("profile-save-draft").click();
  await expect(page.getByText(CONFLICT, { exact: true })).toBeVisible();
  await expect(page.getByTestId("profile-summary")).toHaveValue("Chữ tôi đang gõ");

  await page.getByTestId("profile-conflict-reload").click();
  await expect(page.getByTestId("profile-summary")).toHaveValue("Bản Claude đề xuất");
  await expect(page.getByText(LABEL_CLAUDE, { exact: true })).toBeVisible();
  await expect(page.getByText(CONFLICT, { exact: true })).toHaveCount(0);
});

test("Claude đổi nháp lúc đang gõ: Ghi đè bằng bản của tôi", async ({ page }) => {
  const productId = await createProduct(page, "Xung đột hai");
  await typeIn(page, "profile-summary", "Chữ tôi đang gõ");
  await claudeProposes(productId, { summary: "Bản Claude đề xuất" });

  await page.getByTestId("profile-save-draft").click();
  await expect(page.getByText(CONFLICT, { exact: true })).toBeVisible();

  await page.getByTestId("profile-conflict-overwrite").click();
  await expect(page.getByText(LABEL_YOU, { exact: true })).toBeVisible();
  await expect(page.getByText(CONFLICT, { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(LABEL_YOU, { exact: true })).toBeVisible();
  await expect(page.getByTestId("profile-summary")).toHaveValue("Chữ tôi đang gõ");
});

test("bỏ nháp có hỏi lại; Hủy giữ nháp, Xác nhận xóa nháp", async ({ page }) => {
  await createProduct(page, "Bỏ nháp");
  await typeIn(page, "profile-summary", "Nháp để bỏ");
  await page.getByTestId("profile-save-draft").click();
  await expect(page.getByText(LABEL_YOU, { exact: true })).toBeVisible();

  await page.getByTestId("profile-discard-open").click();
  await expect(page.getByText("Bỏ nháp đang có? Nội dung nháp sẽ mất.", { exact: true })).toBeVisible();
  await page.getByTestId("profile-discard-cancel").click();
  await expect(page.getByTestId("profile-summary")).toHaveValue("Nháp để bỏ");
  await expect(page.getByText(LABEL_YOU, { exact: true })).toBeVisible();

  await page.getByTestId("profile-discard-open").click();
  await page.getByTestId("profile-discard-confirm").click();
  await expect(page.getByText(LABEL_EMPTY, { exact: true })).toBeVisible();
  await expect(page.getByTestId("profile-summary")).toHaveValue("");
  await expect(page.getByTestId("profile-discard-open")).toHaveCount(0);
});

test("rời trang khi chưa lưu: Ở lại giữ chữ, Bỏ thay đổi thì đi", async ({ page }) => {
  await createProduct(page, "Rời trang");
  await typeIn(page, "profile-summary", "Chữ chưa lưu");

  const dialog = page.getByRole("dialog");
  const url = page.url();
  await page.goBack();
  await expect(dialog).toBeVisible();
  await page.getByTestId("leave-stay").click();
  await expect(dialog).toBeHidden();
  expect(page.url()).toBe(url);
  await expect(page.getByTestId("profile-summary")).toHaveValue("Chữ chưa lưu");

  await page.getByTestId("nav-products").click();
  await expect(dialog).toBeVisible();
  await page.getByTestId("leave-stay").click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("profile-summary")).toHaveValue("Chữ chưa lưu");

  await page.getByTestId("product-tab-versions").click();
  await expect(dialog).toBeVisible();
  await page.getByTestId("leave-discard").click();
  await expect(page).toHaveURL(/\/products\/\d+\/versions$/);
});

test("xem bản cũ và khôi phục thành phiên bản 3, nháp đang có không đổi", async ({ page }) => {
  await createProduct(page, "Khôi phục");
  await fillRequired(page, "Bản một");
  await page.getByTestId("profile-save-draft").click();
  await page.getByTestId("profile-apply").click();
  await expect(page.getByText(LABEL_ACTIVE_1, { exact: true })).toBeVisible();

  await retype(page, "profile-summary", "Bản hai");
  await page.getByTestId("profile-save-draft").click();
  await page.getByTestId("profile-apply").click();
  await expect(page.getByText("Đang dùng · phiên bản 2", { exact: true })).toBeVisible();

  await retype(page, "profile-summary", "Nháp đang dở");
  await page.getByTestId("profile-save-draft").click();
  await expect(page.getByText(LABEL_YOU, { exact: true })).toBeVisible();

  await page.getByTestId("product-tab-versions").click();
  const versions = page.getByRole("list", { name: "Các phiên bản" }).getByRole("listitem");
  await expect(versions).toHaveCount(2);
  await expect(versions.nth(0)).toContainText("Phiên bản 2");
  await expect(versions.nth(0)).toContainText("Đang dùng");

  await versions.nth(1).getByTestId("version-open").click();
  await expect(versions.nth(1).getByText("Bản một", { exact: true })).toBeVisible();
  await versions.nth(1).getByTestId("version-close").click();
  await expect(versions.nth(1).getByText("Bản một", { exact: true })).toHaveCount(0);

  await versions.nth(1).getByTestId("version-restore").click();
  await expect(page.getByText("Đã khôi phục thành phiên bản 3.", { exact: true })).toBeVisible();
  await expect(page.getByRole("list", { name: "Các phiên bản" }).getByRole("listitem")).toHaveCount(3);

  await page.getByTestId("product-tab-profile").click();
  await expect(page.getByText(LABEL_YOU, { exact: true })).toBeVisible();
  await expect(page.getByTestId("profile-summary")).toHaveValue("Nháp đang dở");
});

test("tải lại trang khi còn chữ chưa lưu: trình duyệt hỏi và giữ chữ khi bấm hủy", async ({ page }) => {
  await createProduct(page, "Tải lại");
  await typeIn(page, "profile-summary", "Chữ sẽ bị hỏi");

  const kinds: string[] = [];
  page.once("dialog", (dialog) => {
    kinds.push(dialog.type());
    void dialog.dismiss();
  });
  await page.evaluate(() => {
    location.reload();
  });
  await expect.poll(() => kinds.length).toBe(1);
  expect(kinds).toEqual(["beforeunload"]);
  await expect(page.getByTestId("profile-summary")).toHaveValue("Chữ sẽ bị hỏi");
});

test("lỗi màu hoặc một dòng danh sách hiện cạnh đúng ô, giữ toàn bộ chữ đã gõ", async ({ page }) => {
  await createProduct(page, "Lỗi nhập");
  await typeIn(page, "profile-summary", SUMMARY);
  await page.getByTestId("profile-color-add").click();
  await typeIn(page, "profile-color-hex", "#12");
  const longLine = "a".repeat(5001);
  await typeIn(page, "profile-voice-do", "Gần gũi");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText(longLine);

  await page.getByTestId("profile-save-draft").click();
  await expect(page.getByText("Mã màu phải có dạng #RRGGBB", { exact: true })).toBeVisible();
  await expect(page.getByText("Dòng 3: Tối đa 5000 ký tự", { exact: true })).toBeVisible();

  await expect(page.getByTestId("profile-summary")).toHaveValue(SUMMARY);
  await expect(page.getByTestId("profile-color-hex")).toHaveValue("#12");
  await expect(page.getByTestId("profile-voice-do")).toHaveValue(`Gần gũi\n\n${longLine}`);
});

test("xóa một màu thì lỗi của màu đó không chuyển sang màu còn lại", async ({ page }) => {
  await createProduct(page, "Xóa dòng");
  await page.getByTestId("profile-color-add").click();
  await typeIn(page, "profile-color-hex", "#12", 0);
  await page.getByTestId("profile-color-add").click();
  await typeIn(page, "profile-color-hex", "#1F6464", 1);
  await page.getByTestId("profile-save-draft").click();
  await expect(page.getByText("Mã màu phải có dạng #RRGGBB", { exact: true })).toBeVisible();

  await page.getByTestId("profile-color-remove").nth(0).click();
  await expect(page.getByTestId("profile-color-hex")).toHaveCount(1);
  await expect(page.getByText("Mã màu phải có dạng #RRGGBB", { exact: true })).toHaveCount(0);
});

test("lỗi khi lưu đưa tiêu điểm tới ô lỗi đầu tiên, hoặc tới thông báo xung đột", async ({ page }) => {
  const productId = await createProduct(page, "Tiêu điểm");
  await page.getByTestId("profile-audience-add").click();
  await page.getByTestId("profile-audience-description").click();
  await page.keyboard.insertText("a".repeat(5001));
  await page.getByTestId("profile-save-draft").click();
  const field = page.getByTestId("profile-audience-description");
  await expect(field).toBeFocused();
  await expect(field).toBeInViewport();

  await retype(page, "profile-audience-description", "Người đi làm");
  await claudeProposes(productId, { summary: "Bản Claude cho xung đột" });
  await retype(page, "profile-summary", "Chữ đang gõ");
  await page.getByTestId("profile-save-draft").click();
  const notice = page.getByRole("alert").filter({ hasText: "Nháp đã thay đổi từ lúc bạn đọc" });
  await expect(notice).toBeFocused();
  await expect(notice).toBeInViewport();
});

test("phiên bản ghi rõ do Claude đề xuất hoặc do bạn soạn", async ({ page }) => {
  const productId = await createProduct(page, "Nguồn phiên bản");
  await claudeProposes(productId, {
    summary: "Tóm tắt do Claude viết",
    audiences: [{ description: "Người đi làm", pains: [], desires: [] }],
    voice: { description: "Thân thiện" },
    language: "vi",
  });
  await page.reload();
  await page.getByTestId("profile-apply").click();
  await expect(page.getByText("Đang dùng · phiên bản 1", { exact: true })).toBeVisible();

  await retype(page, "profile-summary", "Tóm tắt do bạn viết");
  await page.getByTestId("profile-save-draft").click();
  await page.getByTestId("profile-apply").click();
  await expect(page.getByText("Đang dùng · phiên bản 2", { exact: true })).toBeVisible();

  await page.getByTestId("product-tab-versions").click();
  const versions = page.getByRole("list", { name: "Các phiên bản" }).getByRole("listitem");
  await expect(versions).toHaveCount(2);
  await expect(versions.nth(0)).toContainText("Phiên bản 2");
  await expect(versions.nth(0)).toContainText("do bạn soạn");
  await expect(versions.nth(1)).toContainText("Phiên bản 1");
  await expect(versions.nth(1)).toContainText("do Claude đề xuất");
});

test("sản phẩm đã lưu trữ khóa hồ sơ và nút Khôi phục phiên bản", async ({ page }) => {
  await createProduct(page, "Đã lưu trữ");
  await fillRequired(page, "Hồ sơ trước khi lưu trữ");
  await page.getByTestId("profile-save-draft").click();
  await page.getByTestId("profile-apply").click();
  await expect(page.getByText("Đang dùng · phiên bản 1", { exact: true })).toBeVisible();
  await retype(page, "profile-summary", "Hồ sơ bản hai");
  await page.getByTestId("profile-save-draft").click();
  await page.getByTestId("profile-apply").click();
  await expect(page.getByText("Đang dùng · phiên bản 2", { exact: true })).toBeVisible();

  await page.getByTestId("product-archive").click();
  await expect(page.getByTestId("product-restore")).toBeVisible();
  await page.reload();

  await expect(page.getByTestId("profile-summary")).toHaveValue("Hồ sơ bản hai");
  await expect(page.getByTestId("profile-summary")).toBeDisabled();
  await expect(page.getByTestId("profile-save-draft")).toBeDisabled();
  await expect(page.getByTestId("profile-apply")).toBeDisabled();

  await page.getByTestId("product-tab-versions").click();
  await page.getByTestId("version-open").nth(1).click();
  await expect(page.getByTestId("version-restore")).toBeDisabled();
  await expect(page.getByTestId("version-close")).toBeVisible();
});

test.describe("sản phẩm lỗi tải giữa lúc đang soạn", () => {
  test.use({ allowedServerErrors: [500, 503] });

  test("lỗi tải lại không làm mất chữ; Tải lại khôi phục", async ({ page }) => {
    await createProduct(page, "Mất kết nối");
    await typeIn(page, "profile-summary", "Chữ chưa lưu khi mất kết nối");

    setTable("products", "hide");
    try {
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
      await expect(page.getByTestId("load-retry").first()).toBeVisible();
      await expect(page.getByTestId("profile-summary")).toHaveValue("Chữ chưa lưu khi mất kết nối");
    } finally {
      setTable("products", "show");
    }

    await expect(async () => {
      for (const button of await page.getByTestId("load-retry").all()) await button.click();
      await expect(page.getByTestId("load-retry")).toHaveCount(0);
    }).toPass();
    await expect(page.getByTestId("profile-summary")).toHaveValue("Chữ chưa lưu khi mất kết nối");

    await page.getByTestId("profile-save-draft").click();
    await expect(page.getByText("Có thay đổi chưa lưu", { exact: true })).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("profile-summary")).toHaveValue("Chữ chưa lưu khi mất kết nối");
  });
});
