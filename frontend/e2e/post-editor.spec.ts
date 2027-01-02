import { setTable } from "./dbfault";
import { expect, test } from "./fixtures";
import { openSession, type McpSession } from "./mcp";
import { approveByApi, createPost, fillField, openPost, pageIdOf, pickOption, productWithPages, SITE, uploadPhoto, type Variant } from "./posts-helpers";

test("sửa tiêu đề và chuỗi của bài, nút lưu chỉ bật khi có thay đổi", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm sửa tiêu đề");
    const series = (await mcp.call("create_series", { product_id: productId, title: "Chuỗi mới" })) as { id: number };
    const post = await createPost(mcp, productId, "Tiêu đề cũ", []);
    await openPost(page, productId, post.id);
    await expect(page.getByTestId("post-meta-save")).toBeDisabled();

    await fillField(page, "post-title", "Tiêu đề mới");
    await pickOption(page, "post-series", String(series.id));
    await expect(page.getByTestId("post-meta-save")).toBeEnabled();
    await page.getByTestId("post-meta-save").click();
    await expect(page.locator("section.post-editor h1")).toHaveText("Tiêu đề mới");
    await expect(page.getByTestId("post-meta-save")).toBeDisabled();
  } finally {
    await mcp.close();
  }
});

test("duyệt bị khóa khi còn thay đổi, duyệt xong thì khóa ô, bỏ duyệt và chép nội dung", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: SITE });
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm duyệt bài");
    const post = await createPost(mcp, productId, "Bài duyệt", [
      { fanpage_id: await pageIdOf(mcp, productId, 0), body: "Nội dung đầy đủ" },
    ]);
    await openPost(page, productId, post.id);
    await expect(page.getByTestId("variant-approve")).toBeEnabled();

    await fillField(page, "variant-body", "Nội dung đã sửa");
    await expect(page.getByTestId("variant-approve")).toBeDisabled();
    await expect(page.getByText("Còn thay đổi chưa lưu")).toBeVisible();
    await page.getByTestId("variant-save").click();
    await expect(page.getByTestId("variant-approve")).toBeEnabled();

    await page.getByTestId("variant-approve").click();
    await expect(page.getByTestId("variant-body")).toHaveAttribute("readonly", "");
    await expect(page.getByTestId("variant-save")).toHaveCount(0);

    await page.getByTestId("variant-copy").click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("Nội dung đã sửa");

    await page.getByTestId("variant-unapprove").click();
    await expect(page.getByTestId("variant-body")).not.toHaveAttribute("readonly", "");
    await expect(page.getByTestId("variant-approve")).toBeVisible();
  } finally {
    await mcp.close();
  }
});

test("thiếu gì thì nói bằng chữ: chữ, câu mở đầu, tài nguyên", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm thiếu");
    const pageId = await pageIdOf(mcp, productId, 0);
    const post = await createPost(mcp, productId, "Bài thiếu", [{ fanpage_id: pageId, body: "" }]);
    await openPost(page, productId, post.id);
    await expect(page.getByText("Chưa duyệt được: chưa có chữ.")).toBeVisible();
    await expect(page.getByTestId("variant-approve")).toBeDisabled();

    await page.getByTestId("hook-add").click();
    await fillField(page, "hook-text", "Câu mở đầu đầu tiên");
    await page.getByTestId("variant-save").click();
    await expect(page.getByText("chưa chọn câu mở đầu", { exact: false })).toBeVisible();

    await page.getByTestId("hook-pick").click();
    await page.getByTestId("variant-save").click();
    await expect(page.getByTestId("variant-approve")).toBeEnabled();

    await pickOption(page, "variant-type", "photo");
    await page.getByTestId("variant-save").click();
    await expect(page.getByText("Bài ảnh cần 1 đến 10 ảnh, không kèm video.")).toBeVisible();
    await expect(page.getByTestId("variant-approve")).toBeDisabled();
  } finally {
    await mcp.close();
  }
});

test("đổi bản và rời trang khi chưa lưu: hỏi lại, ở lại hoặc bỏ thay đổi", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm rời trang");
    const post = await createPost(mcp, productId, "Bài hai bản", [
      { fanpage_id: await pageIdOf(mcp, productId, 0), body: "Bản trang A" },
      { fanpage_id: await pageIdOf(mcp, productId, 1), body: "Bản trang B" },
    ]);
    await openPost(page, productId, post.id, post.variants[0].id);
    await fillField(page, "variant-body", "Chữ chưa lưu");

    await page.getByTestId("post-variant-tab").nth(1).click();
    await expect(page.getByTestId("post-leave-stay")).toBeVisible();
    await page.getByTestId("post-leave-stay").click();
    await expect(page.getByTestId("variant-body")).toHaveValue("Chữ chưa lưu");

    await page.getByTestId("post-variant-tab").nth(1).click();
    await page.getByTestId("post-leave-discard").click();
    await expect(page.getByTestId("variant-body")).toHaveValue("Bản trang B");

    await fillField(page, "variant-body", "Chữ thứ hai");
    await page.getByTestId("post-back-list").click();
    await page.getByTestId("post-leave-discard").click();
    await expect(page.getByTestId("post-row-title")).toHaveText("Bài hai bản");
  } finally {
    await mcp.close();
  }
});

test("Claude sửa khi đang gõ: chữ đang gõ còn nguyên, xem bản mới rồi dùng hoặc giữ", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm xung đột");
    const post = await createPost(mcp, productId, "Bài xung đột", [
      { fanpage_id: await pageIdOf(mcp, productId, 0), body: "Bản gốc" },
    ]);
    const variant = post.variants[0];
    await openPost(page, productId, post.id);
    await fillField(page, "variant-body", "Chữ của tôi");

    await mcp.call("update_draft", { variant_id: variant.id, revision: variant.revision, body: "Claude viết" });
    await page.getByTestId("variant-save").click();
    await expect(page.getByTestId("conflict-keep-mine")).toBeVisible();
    await expect(page.getByTestId("variant-body")).toHaveValue("Chữ của tôi");

    await page.getByTestId("conflict-view-latest").click();
    await expect(page.getByText("Claude viết")).toBeVisible();
    await page.getByTestId("conflict-use-latest").click();
    await expect(page.getByTestId("variant-body")).toHaveValue("Claude viết");
    await expect(page.getByTestId("conflict-keep-mine")).toHaveCount(0);

    await fillField(page, "variant-body", "Lần hai của tôi");
    await mcp.call("update_draft", { variant_id: variant.id, revision: variant.revision + 1, body: "Claude lần hai" });
    await page.getByTestId("variant-save").click();
    await expect(page.getByTestId("conflict-keep-mine")).toBeVisible();
    await page.getByTestId("conflict-keep-mine").click();
    await expect(page.getByTestId("conflict-keep-mine")).toHaveCount(0);
    await expect(page.getByTestId("variant-body")).toHaveValue("Lần hai của tôi");
    const saved = (await mcp.call("get_post", { post_id: post.id })) as { variants: { body: string }[] };
    expect(saved.variants[0].body).toBe("Lần hai của tôi");
  } finally {
    await mcp.close();
  }
});

test("Claude bỏ câu mở đầu đang chọn thì bản không còn chọn câu nào", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm bỏ câu");
    const post = await createPost(mcp, productId, "Bài câu mở đầu", [
      { fanpage_id: await pageIdOf(mcp, productId, 0), body: "Thân bài", hooks: ["Câu A", "Câu B"] },
    ]);
    const variant = post.variants[0];
    await openPost(page, productId, post.id);
    await page.getByTestId("hook-pick").nth(0).click();
    await page.getByTestId("variant-save").click();
    await expect(page.getByTestId("hook-pick").nth(0)).toBeChecked();

    await mcp.call("update_draft", { variant_id: variant.id, revision: variant.revision + 1, hooks: ["Câu B"] });
    await page.reload();
    await expect(page.getByTestId("hook-text").first()).toHaveValue("Câu B");
    await expect(page.getByTestId("hook-pick").first()).not.toBeChecked();
    await expect(page.getByText("Chưa duyệt được: chưa chọn câu mở đầu.")).toBeVisible();
  } finally {
    await mcp.close();
  }
});

test("bản đã duyệt không sửa được qua Claude", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm đã duyệt");
    const post = await createPost(mcp, productId, "Bài đã duyệt", [
      { fanpage_id: await pageIdOf(mcp, productId, 0), body: "Nội dung đã duyệt" },
    ]);
    await approveByApi(page, post.variants[0]);
    const current = (await mcp.call("get_post", { post_id: post.id })) as { variants: { revision: number }[] };
    await expect(
      mcp.call("update_draft", { variant_id: post.variants[0].id, revision: current.variants[0].revision, body: "Đổi" }),
    ).rejects.toThrow(/đã duyệt/);
  } finally {
    await mcp.close();
  }
});

test("gỡ fanpage khỏi sản phẩm: bài vẫn mở được, duyệt báo lý do", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm gỡ trang");
    const pageId = await pageIdOf(mcp, productId, 0);
    const post = await createPost(mcp, productId, "Bài trang gỡ", [{ fanpage_id: pageId, body: "Chữ của bài" }]);
    const response = await page.request.delete(`/api/products/${productId}/fanpages/${pageId}`);
    expect(response.ok()).toBe(true);

    await openPost(page, productId, post.id);
    await expect(page.getByTestId("variant-body")).toHaveValue("Chữ của bài");
    await page.getByTestId("variant-approve").click();
    await expect(page.getByText("Fanpage chưa gắn vào sản phẩm", { exact: false })).toBeVisible();
  } finally {
    await mcp.close();
  }
});

test("ảnh đã lưu trữ vẫn gắn trong bản: duyệt báo lý do", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm ảnh lưu trữ");
    const assetId = await uploadPhoto(page, productId);
    const post = await createPost(mcp, productId, "Bài ảnh", [
      { fanpage_id: await pageIdOf(mcp, productId, 0), type: "photo", body: "Chữ kèm ảnh", asset_ids: [assetId] },
    ]);
    const archived = await page.request.post(`/api/assets/${assetId}/archive`);
    expect(archived.ok()).toBe(true);

    await openPost(page, productId, post.id);
    await expect(page.getByText("Đã lưu trữ")).toBeVisible();
    await page.getByTestId("variant-approve").click();
    await expect(page.getByText("Tài nguyên đã lưu trữ", { exact: false })).toBeVisible();
  } finally {
    await mcp.close();
  }
});

test("viết bài từ ý tưởng: bài mới gắn với ý tưởng đó", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm từ ý tưởng");
    const idea = (await mcp.call("create_idea", { product_id: productId, content: "Ý tưởng về hộp quà" })) as { id: number };
    await page.goto(`/products/${productId}/ideas`);
    await page.getByTestId("idea-row-write").click();
    await expect(page).toHaveURL(new RegExp(`/posts\\?idea=${idea.id}$`));
    await expect(page.getByText("Ý tưởng về hộp quà")).toBeVisible();
    await expect(page.getByTestId("post-create-title")).toHaveValue("");
    await page.getByTestId("post-create-title").pressSequentially("Bài từ ý tưởng");
    await page.getByTestId("post-create-submit").click();
    await expect(page.getByTestId("post-title")).toHaveValue("Bài từ ý tưởng");
    const url = new URL(page.url());
    const postId = Number(url.pathname.split("/").pop());
    const detail = (await mcp.call("get_post", { post_id: postId })) as { idea_id: number | null };
    expect(detail.idea_id).toBe(idea.id);
  } finally {
    await mcp.close();
  }
});

test("bài giống: cảnh báo có tên bài và link, không chặn lưu", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm bài giống");
    const pageId = await pageIdOf(mcp, productId, 0);
    const text = "Hộp quà này có ba món được gói tay bằng giấy kraft và ruy băng xanh cho người thân.";
    const first = await createPost(mcp, productId, "Bài gốc", [{ fanpage_id: pageId, body: text }]);
    const second = await createPost(mcp, productId, "Bài sao chép", [{ fanpage_id: pageId, body: text }]);
    await openPost(page, productId, second.id);
    const link = page.getByTestId("similar-link");
    await expect(link).toHaveText("Bài gốc");
    await expect(page.getByText("giống 100%", { exact: false })).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(new RegExp(`/posts/${first.id}\\?ban=${first.variants[0].id}$`));
  } finally {
    await mcp.close();
  }
});

test("lịch sử sửa: dùng lại bản cũ chỉ điền vào ô, chưa lưu", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm lịch sử");
    const post = await createPost(mcp, productId, "Bài lịch sử", [
      { fanpage_id: await pageIdOf(mcp, productId, 0), body: "Bản đầu" },
    ]);
    const variant = post.variants[0];
    await mcp.call("update_draft", { variant_id: variant.id, revision: variant.revision, body: "Bản hai" });
    await openPost(page, productId, post.id);
    await expect(page.getByTestId("variant-body")).toHaveValue("Bản hai");

    await page.getByTestId("variant-history-open").click();
    await page.locator(".history-row", { hasText: "Bản đầu" }).getByTestId("history-reuse").click();
    await expect(page.getByTestId("variant-body")).toHaveValue("Bản đầu");
    await expect(page.getByTestId("variant-save")).toBeEnabled();
  } finally {
    await mcp.close();
  }
});

test("thêm bản chép từ bản khác, bỏ bản nháp có hỏi lại", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm thêm bản");
    const post = await createPost(mcp, productId, "Bài thêm bản", [
      { fanpage_id: await pageIdOf(mcp, productId, 0), body: "Chữ gốc để chép" },
    ]);
    await openPost(page, productId, post.id);
    await pickOption(page, "variant-add-page", "Trang B");
    await pickOption(page, "variant-add-from", "Chép từ Trang A");
    await page.getByTestId("variant-add-submit").click();
    await expect(page.getByTestId("post-variant-tab")).toHaveCount(2);
    await expect(page.getByTestId("variant-body")).toHaveValue("Chữ gốc để chép");

    await page.getByTestId("variant-remove-open").click();
    await page.getByTestId("variant-remove-cancel").click();
    await expect(page.getByTestId("post-variant-tab")).toHaveCount(2);
    await page.getByTestId("variant-remove-open").click();
    await page.getByTestId("variant-remove-submit").click();
    await expect(page.getByTestId("post-variant-tab")).toHaveCount(1);
  } finally {
    await mcp.close();
  }
});

test("bấm Lưu hai lần gửi một lần", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm bấm đôi");
    const post = await createPost(mcp, productId, "Bài bấm đôi", [
      { fanpage_id: await pageIdOf(mcp, productId, 0), body: "Bản đầu" },
    ]);
    await openPost(page, productId, post.id);
    let saves = 0;
    page.on("request", (request) => {
      if (request.method() === "PUT" && request.url().includes("/api/variants/")) saves += 1;
    });
    await fillField(page, "variant-body", "Bản đã bấm đôi");
    const response = page.waitForResponse((item) => item.request().method() === "PUT" && item.url().includes("/api/variants/"));
    await page.getByTestId("variant-save").dblclick();
    expect((await response).ok()).toBe(true);
    await expect(page.getByTestId("variant-save")).toBeDisabled();
    expect(saves).toBe(1);
    const saved = (await mcp.call("get_post", { post_id: post.id })) as { variants: { body: string }[] };
    expect(saved.variants[0].body).toBe("Bản đã bấm đôi");
  } finally {
    await mcp.close();
  }
});

test("bài đã lưu trữ mở được, chỉ xem, và khôi phục", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm lưu trữ bài");
    const post = await createPost(mcp, productId, "Bài cất", [
      { fanpage_id: await pageIdOf(mcp, productId, 0), body: "Chữ cất" },
    ]);
    await page.request.post(`/api/posts/${post.id}/archive`);
    await openPost(page, productId, post.id);
    await expect(page.getByText("Bài đã lưu trữ, chỉ xem.")).toBeVisible();
    await expect(page.getByTestId("variant-save")).toBeDisabled();
    await page.getByTestId("post-restore").click();
    await expect(page.getByText("Bài đã lưu trữ, chỉ xem.")).toHaveCount(0);
    await expect(page.getByTestId("variant-save")).toBeDisabled();
  } finally {
    await mcp.close();
  }
});

test("bản đã duyệt: chưa có trình duyệt cho chép thì hiện ô chữ để chép tay", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm chép tay");
    const post = await createPost(mcp, productId, "Bài chép tay", [
      { fanpage_id: await pageIdOf(mcp, productId, 0), body: "Chữ để chép tay" },
    ]);
    await approveByApi(page, post.variants[0]);
    await openPost(page, productId, post.id);
    await page.getByTestId("variant-copy").click();
    await page.getByTestId("variant-copy-text").click();
    await expect(page.getByTestId("variant-copy-text")).toHaveValue("Chữ để chép tay");
  } finally {
    await mcp.close();
  }
});

test("trang bài không có thanh cuộn ngang ở 390 px", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm di động");
    const post = await createPost(mcp, productId, "Bài trên điện thoại", [
      { fanpage_id: await pageIdOf(mcp, productId, 0), body: "Chữ trên điện thoại" },
    ]);
    await page.setViewportSize({ width: 390, height: 844 });
    await openPost(page, productId, post.id);
    await expect(page.getByTestId("variant-body")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  } finally {
    await mcp.close();
  }
});

test("chọn ảnh, đổi thứ tự, bỏ ảnh và gỡ câu mở đầu, đóng lịch sử", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm ảnh và câu");
    const first = await uploadPhoto(page, productId);
    await uploadPhoto(page, productId);
    const post = await createPost(mcp, productId, "Bài nhiều ảnh", [
      {
        fanpage_id: await pageIdOf(mcp, productId, 0),
        type: "photo",
        body: "Chữ kèm ảnh",
        hooks: ["Câu một", "Câu hai"],
        asset_ids: [first],
      },
    ]);
    await openPost(page, productId, post.id);
    await page.getByTestId("asset-picker-open").click();
    await page.locator('[data-testid="asset-picker-item"][aria-pressed="false"]').first().click();
    await page.getByTestId("asset-picker-done").click();
    await page.getByTestId("variant-save").click();
    await expect(page.locator("ol.asset-strip li")).toHaveCount(2);

    await page.getByTestId("asset-item-up").nth(1).click();
    await page.getByTestId("asset-item-down").nth(0).click();
    await page.getByTestId("asset-item-remove").nth(1).click();
    await page.getByTestId("hook-pick").nth(0).click();
    await page.getByTestId("variant-save").click();
    await expect(page.locator("ol.asset-strip li")).toHaveCount(1);
    await expect(page.getByTestId("variant-approve")).toBeEnabled();

    await page.getByTestId("hook-remove").nth(0).click();
    await expect(page.getByTestId("hook-text")).toHaveCount(1);
    await expect(page.getByTestId("hook-text")).toHaveValue("Câu hai");
    await expect(page.getByTestId("hook-pick")).not.toBeChecked();
    await page.getByTestId("variant-save").click();
    await expect(page.getByText("chưa chọn câu mở đầu", { exact: false })).toBeVisible();
    await expect(page.getByTestId("variant-approve")).toBeDisabled();

    await page.getByTestId("variant-history-open").click();
    await page.getByTestId("history-close").click();
    await expect(page.getByTestId("history-close")).toBeHidden();
  } finally {
    await mcp.close();
  }
});

test("tiêu đề đang gõ không mất khi tab khác đổi tiêu đề, và chỉ gửi trường đã đổi", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm tiêu đề đang gõ");
    const post = await createPost(mcp, productId, "Tiêu đề gốc", []);
    await openPost(page, productId, post.id);
    await fillField(page, "post-title", "Tiêu đề đang gõ");
    const fresh = await page.request.patch(`/api/posts/${post.id}`, { data: { title: "Tiêu đề từ tab khác" } });
    expect(fresh.ok()).toBe(true);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
    await expect(page.locator("section.post-editor h1")).toHaveText("Tiêu đề từ tab khác");
    await expect(page.getByTestId("post-title")).toHaveValue("Tiêu đề đang gõ");

    const sent = page.waitForRequest((request) => request.method() === "PATCH" && request.url().includes("/api/posts/"));
    await page.getByTestId("post-meta-save").click();
    expect((await sent).postDataJSON()).toEqual({ title: "Tiêu đề đang gõ" });
    await expect(page.getByTestId("post-meta-save")).toBeDisabled();
  } finally {
    await mcp.close();
  }
});

test("bản đang mở không có ?ban mà bị xóa ở tab khác: chữ đang gõ còn nguyên và báo không còn nữa", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm bản mở sẵn");
    const post = await createPost(mcp, productId, "Bài bản mở sẵn", [
      { fanpage_id: await pageIdOf(mcp, productId, 0), body: "Bản đầu tiên" },
    ]);
    const variant = post.variants[0];
    await page.goto(`/products/${productId}/posts/${post.id}`);
    await expect(page.getByTestId("variant-body")).toHaveValue("Bản đầu tiên");
    await fillField(page, "variant-body", "Chữ tôi đang gõ");

    const current = (await mcp.call("get_post", { post_id: post.id })) as { variants: { revision: number }[] };
    const removed = await page.request.delete(`/api/variants/${variant.id}?revision=${current.variants[0].revision}`);
    expect(removed.ok()).toBe(true);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));

    await expect(page.getByText("Bản này không còn nữa.", { exact: false })).toBeVisible();
    await expect(page.getByTestId("variant-body")).toHaveValue("Chữ tôi đang gõ");
  } finally {
    await mcp.close();
  }
});

test("bỏ bản nháp có chữ chưa lưu: chỉ hỏi một lần, không báo không còn nữa", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm bỏ bản nháp");
    const post = await createPost(mcp, productId, "Bài bỏ bản", [
      { fanpage_id: await pageIdOf(mcp, productId, 0), body: "Bản sẽ bỏ" },
    ]);
    await openPost(page, productId, post.id, post.variants[0].id);
    await fillField(page, "variant-body", "Chữ chưa lưu của bản sẽ bỏ");
    await page.getByTestId("variant-remove-open").click();
    await page.getByTestId("variant-remove-submit").click();

    await expect(page).toHaveURL(new RegExp(`/products/${productId}/posts/${post.id}$`));
    await expect(page.getByTestId("post-leave-stay")).toBeHidden();
    await expect(page.getByText("Bản này không còn nữa.", { exact: false })).toHaveCount(0);
    await expect(page.getByTestId("variant-body")).toHaveCount(0);
  } finally {
    await mcp.close();
  }
});

test("chọn tài nguyên có ảnh xem trước và tên, bấm tài nguyên để thêm", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm xem trước ảnh");
    await uploadPhoto(page, productId);
    const post = await createPost(mcp, productId, "Bài chọn ảnh", [
      { fanpage_id: await pageIdOf(mcp, productId, 0), type: "photo", body: "Chữ chọn ảnh" },
    ]);
    await openPost(page, productId, post.id);
    await page.getByTestId("asset-picker-open").click();
    const item = page.getByTestId("asset-picker-item").first();
    await expect(item.locator("img")).toHaveCount(1);
    await expect(item).toContainText("cay-xanh.jpg");
    await item.click();
    await expect(item).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("asset-picker-done").click();
    await expect(page.locator("ol.asset-strip li")).toHaveCount(1);
  } finally {
    await mcp.close();
  }
});

test("lưu bị server từ chối: lỗi hiện ngay ở ô chữ, không chỉ một dòng chung", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm lỗi từng ô");
    const post = await createPost(mcp, productId, "Bài lỗi ô", [
      { fanpage_id: await pageIdOf(mcp, productId, 0), body: "Chữ ban đầu" },
    ]);
    await openPost(page, productId, post.id);
    await page.getByTestId("variant-body").click();
    await page.getByTestId("variant-body").press("ControlOrMeta+A");
    await page.keyboard.insertText("x".repeat(10001));
    await page.getByTestId("variant-save").click();
    const fieldAlert = page.locator("div.field", { has: page.getByTestId("variant-body") }).getByRole("alert");
    await expect(fieldAlert).toBeVisible();
    await expect(fieldAlert).not.toHaveText("");
    await expect(page.getByTestId("variant-body")).toBeFocused();
  } finally {
    await mcp.close();
  }
});

test("bản đã duyệt vẫn mở được lịch sử sửa, chỉ không có nút dùng lại", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm lịch sử đã duyệt");
    const post = await createPost(mcp, productId, "Bài lịch sử duyệt", [
      { fanpage_id: await pageIdOf(mcp, productId, 0), body: "Chữ đã duyệt" },
    ]);
    await approveByApi(page, post.variants[0]);
    await openPost(page, productId, post.id);
    await page.getByTestId("variant-history-open").click();
    await expect(page.getByTestId("history-close")).toBeVisible();
    await expect(page.getByTestId("history-reuse")).toHaveCount(0);
    await page.getByTestId("history-close").click();
  } finally {
    await mcp.close();
  }
});

test("chép nội dung bản đã duyệt hiện Đã sao chép", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: SITE });
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm báo đã chép");
    const post = await createPost(mcp, productId, "Bài báo đã chép", [
      { fanpage_id: await pageIdOf(mcp, productId, 0), body: "Chữ để báo chép" },
    ]);
    await approveByApi(page, post.variants[0]);
    await openPost(page, productId, post.id);
    await page.getByTestId("variant-copy").click();
    await expect(page.getByText("Đã sao chép", { exact: true })).toBeVisible();

    // The note is about the copied text: after unapprove and a new approval it is gone.
    await page.getByTestId("variant-unapprove").click();
    await page.getByTestId("variant-approve").click();
    await expect(page.getByTestId("variant-copy")).toBeVisible();
    await expect(page.getByText("Đã sao chép", { exact: true })).toHaveCount(0);
  } finally {
    await mcp.close();
  }
});

test.describe("bài lỗi tải giữa lúc đang soạn", () => {
  test.use({ allowedServerErrors: [500] });

  test("lỗi tải lại bài: chữ đang gõ còn nguyên và báo lỗi ngay trên trang", async ({ page }) => {
    const mcp = await openSession();
    try {
      const productId = await productWithPages(mcp, "Sản phẩm lỗi tải bài");
      const post = await createPost(mcp, productId, "Bài lỗi tải", [
        { fanpage_id: await pageIdOf(mcp, productId, 0), body: "Chữ ban đầu" },
      ]);
      await openPost(page, productId, post.id);
      await fillField(page, "variant-body", "Chữ chưa lưu khi mất kết nối");

      setTable("products", "hide");
      try {
        await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
        await expect(page.getByTestId("load-retry").first()).toBeVisible();
        await expect(page.getByTestId("variant-body")).toHaveValue("Chữ chưa lưu khi mất kết nối");
      } finally {
        setTable("products", "show");
      }

      await expect(async () => {
        for (const button of await page.getByTestId("load-retry").all()) await button.click();
        await expect(page.getByTestId("load-retry")).toHaveCount(0);
      }).toPass();
      await expect(page.getByTestId("variant-body")).toHaveValue("Chữ chưa lưu khi mất kết nối");
    } finally {
      await mcp.close();
    }
  });
});

test("quay lại bài trước bằng nút Back: không báo bản của bài sau là đã mất", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm quay lại");
    const pageId = await pageIdOf(mcp, productId, 0);
    const text = "Bộ nến thơm ba mùi được rót tay trong hũ thủy tinh tái chế cho không gian ấm.";
    const first = await createPost(mcp, productId, "Bài đầu", [{ fanpage_id: pageId, body: text }]);
    const second = await createPost(mcp, productId, "Bài sau", [{ fanpage_id: pageId, body: text }]);
    await openPost(page, productId, second.id);
    await page.getByTestId("similar-link").click();
    await expect(page).toHaveURL(new RegExp(`/posts/${first.id}\\?ban=${first.variants[0].id}$`));
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/posts/${second.id}$`));
    await expect(page.locator("section.post-editor h1")).toHaveText("Bài sau");
    await expect(page.getByTestId("variant-body")).toHaveValue(text);
    await expect(page.getByText("Bản này không còn nữa.", { exact: false })).toHaveCount(0);
  } finally {
    await mcp.close();
  }
});

test("đổi sang bài khác khi tiêu đề đang gõ: bỏ thay đổi thì tiêu đề gõ dở không sang bài kia", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm tiêu đề lẫn");
    const pageId = await pageIdOf(mcp, productId, 0);
    const text = "Khăn lụa in hoa sen, dệt thủ công, hợp làm quà cho mẹ dịp cuối tuần.";
    const first = await createPost(mcp, productId, "Tiêu đề bài đầu", [{ fanpage_id: pageId, body: text }]);
    const second = await createPost(mcp, productId, "Tiêu đề bài sau", [{ fanpage_id: pageId, body: text }]);
    // The first post is opened once so its data is cached when the similar link leads back to it.
    await openPost(page, productId, first.id);
    await openPost(page, productId, second.id);
    await fillField(page, "post-title", "Tiêu đề gõ dở");
    await page.getByTestId("similar-link").click();
    await expect(page.getByTestId("post-leave-discard")).toBeVisible();
    await page.getByTestId("post-leave-discard").click();

    await expect(page).toHaveURL(new RegExp(`/posts/${first.id}\\?ban=`));
    await expect(page.getByTestId("post-title")).toHaveValue("Tiêu đề bài đầu");
    await expect(page.locator("section.post-editor h1")).toHaveText("Tiêu đề bài đầu");
  } finally {
    await mcp.close();
  }
});

test("đổi tab bản khi chỉ tiêu đề đang gõ: không hỏi rời trang, tiêu đề còn nguyên", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm đổi tab");
    const post = await createPost(mcp, productId, "Bài đổi tab", [
      { fanpage_id: await pageIdOf(mcp, productId, 0), body: "Bản thứ nhất" },
      { fanpage_id: await pageIdOf(mcp, productId, 1), body: "Bản thứ hai" },
    ]);
    await openPost(page, productId, post.id);
    await fillField(page, "post-title", "Tiêu đề đang gõ");
    await page.getByTestId("post-variant-tab").nth(1).click();

    await expect(page.getByTestId("variant-body")).toHaveValue("Bản thứ hai");
    await expect(page.getByTestId("post-leave-stay")).toBeHidden();
    await expect(page.getByTestId("post-title")).toHaveValue("Tiêu đề đang gõ");
  } finally {
    await mcp.close();
  }
});

test("server báo lỗi câu mở đầu: lỗi nằm đúng dòng trên màn hình, kể cả khi có dòng trống trước", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm lỗi câu mở đầu");
    const post = await createPost(mcp, productId, "Bài lỗi câu", [
      { fanpage_id: await pageIdOf(mcp, productId, 0), body: "Thân bài", hooks: ["Câu đầu"] },
    ]);
    await openPost(page, productId, post.id);
    await page.getByTestId("hook-add").click();
    await page.getByTestId("hook-add").click();
    const rows = page.getByTestId("hook-text");
    await expect(rows).toHaveCount(3);
    await rows.nth(2).click();
    await rows.nth(2).pressSequentially("y".repeat(501));
    await page.getByTestId("variant-save").click();

    await expect(page.getByText(/Câu mở đầu 3:/)).toBeVisible();
    await expect(page.getByText(/Câu mở đầu 2:/)).toHaveCount(0);
  } finally {
    await mcp.close();
  }
});

// The id of a linked fanpage by its name, so a test can pick the one that sorts first.
async function pageIdNamed(mcp: McpSession, productId: number, name: string): Promise<number> {
  const product = (await mcp.call("get_product", { product_id: productId })) as {
    fanpages: { fanpage: { id: number; name: string } }[];
  };
  const found = product.fanpages.find((link) => link.fanpage.name === name);
  if (found === undefined) throw new Error(`không có fanpage ${name}`);
  return found.fanpage.id;
}

test("thêm bản có tên đứng trước: chữ đang gõ còn nguyên, hỏi trước khi rời bản đang mở", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm thêm bản trước");
    const post = await createPost(mcp, productId, "Bài thêm bản trước", [
      { fanpage_id: await pageIdNamed(mcp, productId, "Trang B"), body: "Bản B gốc" },
    ]);
    await openPost(page, productId, post.id);
    await fillField(page, "variant-body", "Chữ đang gõ dở");
    await pickOption(page, "variant-add-page", "Trang A");
    await page.getByTestId("variant-add-submit").click();

    await expect(page.getByTestId("post-leave-stay")).toBeVisible();
    await page.getByTestId("post-leave-stay").click();
    await expect(page.getByTestId("variant-body")).toHaveValue("Chữ đang gõ dở");
    await expect(page).toHaveURL(new RegExp(`/posts/${post.id}$`));
  } finally {
    await mcp.close();
  }
});

test("tab khác thêm bản qua API khi đang gõ: làm mới trang không mất chữ đang gõ", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm bản từ API");
    const post = await createPost(mcp, productId, "Bài bản từ API", [
      { fanpage_id: await pageIdNamed(mcp, productId, "Trang B"), body: "Bản B gốc" },
    ]);
    await openPost(page, productId, post.id);
    await fillField(page, "variant-body", "Chữ đang gõ khi Claude thêm");
    const added = await page.request.post(`/api/posts/${post.id}/variants`, {
      data: { fanpage_id: await pageIdNamed(mcp, productId, "Trang A"), copy_from: null },
    });
    expect(added.ok()).toBe(true);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));

    await expect(page.getByTestId("post-variant-tab").first()).toContainText("Trang A");
    await expect(page.getByTestId("variant-body")).toHaveValue("Chữ đang gõ khi Claude thêm");
    await expect(page.getByTestId("post-leave-stay")).toBeHidden();
  } finally {
    await mcp.close();
  }
});

test("Claude chỉ đổi câu mở đầu khi người dùng đang gõ chữ: báo đúng phần đã đổi ngay, xem được bản mới", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm đổi câu mở đầu");
    const post = await createPost(mcp, productId, "Bài đổi câu mở đầu", [
      { fanpage_id: await pageIdNamed(mcp, productId, "Trang B"), body: "Bản gốc", hooks: ["Câu cũ"] },
    ]);
    await openPost(page, productId, post.id);
    await fillField(page, "variant-body", "Chữ tôi đang gõ");

    const current = (await mcp.call("get_post", { post_id: post.id })) as { variants: { id: number; revision: number }[] };
    await mcp.call("update_draft", {
      variant_id: current.variants[0].id,
      revision: current.variants[0].revision,
      hooks: ["Câu mới một", "Câu mới hai"],
    });
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));

    await expect(page.getByText("Bản mới khác ở: câu mở đầu", { exact: true })).toBeVisible();
    await page.getByTestId("conflict-view-latest").click();
    await expect(page.locator(".compare > div").nth(0)).toContainText("Câu cũ");
    await expect(page.locator(".compare > div").nth(1)).toContainText("Câu mới một");
    await expect(page.locator(".compare > div").nth(1)).toContainText("Câu mới hai");
    await expect(page.getByTestId("variant-body")).toHaveValue("Chữ tôi đang gõ");
  } finally {
    await mcp.close();
  }
});

test("Claude đổi loại bài và tài nguyên khi người dùng đang gõ: chỉ liệt kê phần đã đổi", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm đổi loại và ảnh");
    const post = await createPost(mcp, productId, "Bài đổi loại và ảnh", [
      { fanpage_id: await pageIdNamed(mcp, productId, "Trang B"), body: "Bản gốc", hooks: ["Câu giữ nguyên"] },
    ]);
    await openPost(page, productId, post.id);
    await fillField(page, "variant-body", "Chữ tôi đang gõ");
    const assetId = await uploadPhoto(page, productId);

    const current = (await mcp.call("get_post", { post_id: post.id })) as { variants: { id: number; revision: number }[] };
    await mcp.call("update_draft", {
      variant_id: current.variants[0].id,
      revision: current.variants[0].revision,
      type: "photo",
      asset_ids: [assetId],
    });
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));

    await expect(page.getByText("Bản mới khác ở: loại bài, tài nguyên", { exact: true })).toBeVisible();
    await page.getByTestId("conflict-view-latest").click();
    await expect(page.locator(".compare > div").nth(0)).toContainText("Loại bài: Chữ");
    await expect(page.locator(".compare > div").nth(1)).toContainText("Loại bài: Ảnh");
    await expect(page.locator(".compare > div").nth(1)).toContainText("Tài nguyên:");
    // Equal parts are not listed on either side.
    await expect(page.locator(".compare")).not.toContainText("Câu mở đầu");
  } finally {
    await mcp.close();
  }
});

test("Back về bản không có ?ban: hiện bản đầu tiên, không giữ bản đang mở ở tab khác", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm Back");
    const post = await createPost(mcp, productId, "Bài Back", [
      { fanpage_id: await pageIdNamed(mcp, productId, "Trang B"), body: "Bản B" },
      { fanpage_id: await pageIdNamed(mcp, productId, "Trang A"), body: "Bản A" },
    ]);
    await openPost(page, productId, post.id);
    await expect(page.locator("section.variant-editor")).toHaveAttribute("aria-label", "Bản cho Trang A");
    await page.getByTestId("post-variant-tab").nth(1).click();
    await expect(page.locator("section.variant-editor")).toHaveAttribute("aria-label", "Bản cho Trang B");
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/posts/${post.id}$`));
    await expect(page.locator("section.variant-editor")).toHaveAttribute("aria-label", "Bản cho Trang A");
  } finally {
    await mcp.close();
  }
});
