import { test, expect, type Page } from "@playwright/test";

test.describe("Symphony Dashboard", () => {
  test("loads and shows app container", async ({ page }: { page: Page }) => {
    await page.goto("/");
    await expect(page.locator("#app")).toBeAttached();
  });

  test("shows dashboard or waiting state", async ({ page }: { page: Page }) => {
    await page.goto("/");
    const disconnected = page.locator(".disconnected");
    const metrics = page.locator(".metric-value");
    await expect(disconnected.or(metrics.first())).toBeVisible({ timeout: 10000 });
  });

  test("page title is Symphony", async ({ page }: { page: Page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle("Symphony");
  });

  test("dark background applied", async ({ page }: { page: Page }) => {
    await page.goto("/");
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bg).not.toBe("rgba(0, 0, 0, 0)");
  });

  test("shows metric cards when backend connected", async ({ page }: { page: Page }) => {
    await page.goto("/");
    const metrics = page.locator(".metric-value");
    const first = metrics.first();
    if (await first.isVisible({ timeout: 3000 }).catch(() => false)) {
      const count = await metrics.count();
      expect(count).toBe(4);
      const text = await first.textContent();
      expect(text).not.toBeNull();
    }
  });
});
