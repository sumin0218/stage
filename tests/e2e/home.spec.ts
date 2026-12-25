import { expect, test } from "@playwright/test";

for (const [port, title] of [[3000,"다가오는 공연"],[3001,"공연 스튜디오"]] as const) {
  test(title, async ({page}) => {
    await page.goto("http://127.0.0.1:" + port);
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(page.getByText("API 연결됨")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
