import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect } from "./fixtures";
import { type McpSession } from "./mcp";
import { WEB_URL } from "./lane";
import { photoJpg } from "./media";

export const SITE = WEB_URL;

export interface Variant {
  id: number;
  revision: number;
  fanpage: { id: number; name: string };
}

export interface Post {
  id: number;
  title: string;
  variants: Variant[];
}

// A product with two fanpages, both linked, for the post form.
export async function productWithPages(mcp: McpSession, name: string): Promise<number> {
  const product = (await mcp.call("create_product", { name })) as { id: number };
  const pageA = (await mcp.call("create_fanpage", { name: "Trang A", url: "https://www.facebook.com/trang-a" })) as {
    id: number;
  };
  const pageB = (await mcp.call("create_fanpage", { name: "Trang B", url: "https://www.facebook.com/trang-b" })) as {
    id: number;
  };
  for (const page of [pageA, pageB]) {
    await mcp.call("link_product_fanpage", { product_id: product.id, fanpage_id: page.id, goal: "Tăng tương tác" });
  }
  return product.id;
}



export async function createPost(
  mcp: McpSession,
  productId: number,
  title: string,
  variants: Record<string, unknown>[],
  seriesId?: number,
): Promise<Post> {
  const created = (await mcp.call("create_post", {
    product_id: productId,
    title,
    series_id: seriesId ?? null,
    variants,
  })) as { post: Post };
  return created.post;
}

export async function fillField(page: Page, testid: string, text: string): Promise<void> {
  const field = page.getByTestId(testid);
  await expect(field).toBeEditable();
  await field.click();
  await field.press("ControlOrMeta+A");
  await field.pressSequentially(text);
}

// Opens the editor of one post, on its first variant unless ban is given.
export async function openPost(page: Page, productId: number, postId: number, ban?: number): Promise<void> {
  await page.goto(`/products/${productId}/posts/${postId}${ban === undefined ? "" : `?ban=${ban}`}`);
  await expect(page.getByTestId("post-title")).toBeVisible();
}

export async function approveByApi(page: Page, variant: Variant): Promise<void> {
  const response = await page.request.post(`/api/variants/${variant.id}/approve`, { data: { revision: variant.revision } });
  expect(response.ok()).toBe(true);
}

export async function uploadPhoto(page: Page, productId: number): Promise<number> {
  const response = await page.request.post(`/api/products/${productId}/assets`, {
    multipart: { file: { name: "cay-xanh.jpg", mimeType: "image/jpeg", buffer: readFileSync(photoJpg()) } },
  });
  expect(response.ok()).toBe(true);
  return ((await response.json()) as { id: number }).id;
}

// The id of the page at this position in the product's linked fanpages, created in productWithPages.
export async function pageIdOf(mcp: McpSession, productId: number, index: number): Promise<number> {
  const links = (await mcp.call("get_product", { product_id: productId })) as {
    fanpages: { fanpage: { id: number } }[];
  };
  return links.fanpages[index].fanpage.id;
}


// Picks an option: a real click opens the select (the fixture records it), then the value is chosen.
// Typed keys go to whichever element has focus, so they are not used to choose here.
export async function pickOption(page: Page, testid: string, option: string): Promise<void> {
  const select = page.getByTestId(testid);
  await select.click();
  const value = await select.evaluate((element, text) => {
    const found = Array.from((element as HTMLSelectElement).options).find((item) => item.value === text || item.text === text);
    return found?.value ?? text;
  }, option);
  await select.selectOption(value);
  await expect(select).toHaveValue(value);
}
