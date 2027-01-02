import { expect, test } from "./fixtures";
import { callTool, openSession } from "./mcp";
import { createPost, pageIdOf, pickOption, productWithPages } from "./posts-helpers";

const EMPTY_ACTIVE = "Chưa có bài viết nào. Bấm Viết bài để bắt đầu.";
const NO_PAGES = "Sản phẩm chưa gắn fanpage nào. Hãy gắn fanpage ở tab Fanpage, bài vẫn tạo được.";

test("danh sách bài: tạo bài, lọc theo chuỗi, lưu trữ và khôi phục", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm có bài");
    const series = (await mcp.call("create_series", { product_id: productId, title: "Ra mắt" })) as { id: number };
    await page.goto(`/products/${productId}`);
    await page.getByTestId("product-tab-posts").click();
    await expect(page.getByText(EMPTY_ACTIVE)).toBeVisible();

    await page.getByTestId("post-create-open").click();
    await page.getByTestId("post-create-title").pressSequentially("Hộp sản phẩm mở ra");
    await pickOption(page, "post-create-series", String(series.id));
    await page.getByTestId("post-create-fanpage").nth(0).check();
    await page.getByTestId("post-create-submit").click();

    // Creating opens the editor of the new post.
    await expect(page).toHaveURL(new RegExp(`/products/${productId}/posts/\\d+$`));
    await expect(page.getByTestId("post-title")).toHaveValue("Hộp sản phẩm mở ra");
    await page.getByTestId("product-tab-posts").click();
    await expect(page.getByTestId("post-row-title")).toHaveText("Hộp sản phẩm mở ra");

    await page.getByTestId("post-create-open").click();
    await page.getByTestId("post-create-title").pressSequentially("Bài không chuỗi");
    await page.getByTestId("post-create-submit").click();
    await expect(page.getByTestId("post-title")).toHaveValue("Bài không chuỗi");
    await page.getByTestId("product-tab-posts").click();
    await expect(page.getByTestId("post-row-title")).toHaveCount(2);

    await pickOption(page, "post-filter-series", String(series.id));
    await expect(page.getByTestId("post-row-title")).toHaveText("Hộp sản phẩm mở ra");
    await pickOption(page, "post-filter-series", "");
    await expect(page.getByTestId("post-row-title")).toHaveCount(2);

    await page.locator("li", { hasText: "Bài không chuỗi" }).getByTestId("post-row-archive").click();
    await expect(page.getByTestId("post-row-title")).toHaveCount(1);
    await page.getByTestId("post-archived-toggle").click();
    await expect(page.getByTestId("post-row-title")).toHaveText("Bài không chuỗi");
    await page.getByTestId("post-row-restore").click();
    await page.getByTestId("post-archived-toggle").click();
    await expect(page.getByTestId("post-row-title")).toHaveCount(2);
    await page.getByTestId("post-row-title").first().click();
    await expect(page.getByTestId("post-title")).toBeVisible();
  } finally {
    await mcp.close();
  }
});

test("trang bài không có fanpage vẫn tạo được bài, và nói rõ vì sao", async ({ page }) => {
  const productId = ((await callTool("create_product", { name: "Sản phẩm chưa có trang" })) as { id: number }).id;
  await page.goto(`/products/${productId}/posts`);
  await expect(page.getByText(EMPTY_ACTIVE)).toBeVisible();
  await page.getByTestId("post-create-open").click();
  await expect(page.getByText(NO_PAGES)).toBeVisible();
  await page.getByTestId("post-fanpage-link").click();
  await expect(page).toHaveURL(new RegExp(`/products/${productId}/fanpages$`));
  await page.getByTestId("product-tab-posts").click();
  await page.getByTestId("post-create-open").click();
  await page.getByTestId("post-create-cancel").click();
  await expect(page.getByTestId("post-create-title")).toHaveCount(0);
  await page.getByTestId("post-create-open").click();
  await page.getByTestId("post-create-title").pressSequentially("Bài chờ trang");
  await page.getByTestId("post-create-submit").click();
  await expect(page.getByTestId("post-title")).toHaveValue("Bài chờ trang");
  await page.getByTestId("product-tab-posts").click();
  await expect(page.getByTestId("post-row-title")).toHaveText("Bài chờ trang");
});


test("mở bài từ trang chuỗi bài", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm mở từ chuỗi");
    const series = (await mcp.call("create_series", { product_id: productId, title: "Chuỗi để mở" })) as { id: number };
    const post = await createPost(mcp, productId, "Bài trong chuỗi", [], series.id);
    await page.goto(`/products/${productId}/series/${series.id}`);
    await page.getByTestId("series-post-open").nth(0).click();
    await expect(page).toHaveURL(new RegExp(`/products/${productId}/posts/${post.id}$`));
    await expect(page.getByTestId("post-title")).toHaveValue("Bài trong chuỗi");
  } finally {
    await mcp.close();
  }
});

test("chuỗi chưa có bài: danh sách nói rõ chuỗi này trống", async ({ page }) => {
  const mcp = await openSession();
  try {
    const productId = await productWithPages(mcp, "Sản phẩm chuỗi trống");
    const series = (await mcp.call("create_series", { product_id: productId, title: "Chuỗi chưa có bài" })) as { id: number };
    await createPost(mcp, productId, "Bài ngoài chuỗi", []);
    await page.goto(`/products/${productId}/posts`);
    await expect(page.getByTestId("post-row-title")).toHaveCount(1);
    await pickOption(page, "post-filter-series", String(series.id));
    await expect(page.getByText("Chuỗi này chưa có bài viết nào.", { exact: true })).toBeVisible();
    await expect(page.getByText("Chưa có bài viết nào. Bấm Viết bài để bắt đầu.", { exact: true })).toHaveCount(0);
  } finally {
    await mcp.close();
  }
});
