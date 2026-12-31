import { expect, test } from "@playwright/test";

// LIVE's first page says whether the API answers. STUDIO's start page (S076) follows the confirmed
// mockup, which has no such line, so it is checked by its heading and the way to sign up.
test("다가오는 공연", async ({ page }) => {
  await page.goto("http://127.0.0.1:3000");
  await expect(page.getByRole("heading", { name: "다가오는 공연" })).toBeVisible();
  await expect(page.getByText("API 연결됨")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("공연 스튜디오", async ({ page }) => {
  await page.goto("http://127.0.0.1:3001");
  await expect(page.getByRole("heading", { name: "공연 스튜디오" })).toBeVisible();
  await expect(page.getByRole("link", { name: "무료로 시작하기" })).toHaveAttribute("href", "/signup");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
