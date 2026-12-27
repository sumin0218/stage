import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { alertWith, logIn, noSideScroll, signUp, studio } from "./helpers";

// UC-02 end to end: make a club, add a member, hand the admin role over and remove the former admin.
// Needs a migrated database and Mailpit (docs/operations/README.md, e2e).

test("UC-02: make a club, add a member, hand over the admin role and remove the former admin", async ({ page, browser }) => {
  const owner = await signUp("동아리 대표", "owner");
  const next = await signUp("다음 대표", "next");
  const slug = `e2e-${randomBytes(4).toString("hex")}`;

  await logIn(page, owner);
  await page.getByRole("link", { name: "동아리 만들기" }).click();
  await expect(page.getByRole("heading", { name: "동아리 만들기" })).toBeVisible();
  await page.getByLabel("동아리 이름").fill("E2E 동아리");
  // Capitals are taken as the same lowercase slug.
  await page.getByLabel("주소 이름").fill(slug.toUpperCase());
  await page.getByLabel("소개 (선택)").fill("e2e로 만든 동아리");
  await page.getByRole("button", { name: "동아리 만들기" }).click();

  await expect(page.getByRole("heading", { name: "E2E 동아리" })).toBeVisible();
  await expect(page.getByText(`/${slug}`)).toBeVisible();
  await expect(page.getByRole("heading", { name: "구성원 1명" })).toBeVisible();
  const clubUrl = page.url();
  const ownerRow = page.getByRole("listitem").filter({ hasText: owner.email });
  await expect(ownerRow.getByText("동아리 관리자", { exact: true })).toBeVisible();
  await noSideScroll(page);

  // R2: the only admin cannot step down.
  await ownerRow.getByRole("button", { name: "관리자 해제" }).click();
  await expect(alertWith(page, "마지막 동아리 관리자예요.")).toBeVisible();

  // Only an email with an account can be added, and only once.
  const emailField = page.getByLabel("구성원 이메일");
  const add = page.getByRole("button", { name: "구성원 추가" });
  await emailField.fill(`nobody-${randomBytes(4).toString("hex")}@example.com`);
  await add.click();
  await expect(alertWith(page, "이 이메일로 만든 STAGE 계정이 없어요.")).toBeVisible();
  await emailField.fill(next.email.toUpperCase());
  await add.click();
  await expect(page.getByRole("status").filter({ hasText: "다음 대표님을 구성원으로 추가했어요." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "구성원 2명" })).toBeVisible();
  const nextRow = page.getByRole("listitem").filter({ hasText: next.email });
  await expect(nextRow.getByText("구성원", { exact: true })).toBeVisible();
  await emailField.fill(next.email);
  await add.click();
  await expect(alertWith(page, "이미 이 동아리의 구성원이에요.")).toBeVisible();

  // Hand over to the next term: make the next admin, then step down.
  await nextRow.getByRole("button", { name: "관리자로 지정" }).click();
  await expect(nextRow.getByText("동아리 관리자", { exact: true })).toBeVisible();
  await ownerRow.getByRole("button", { name: "관리자 해제" }).click();
  await expect(page.getByText("구성원 추가와 제외, 관리자 지정은 동아리 관리자가 해요.")).toBeVisible();
  await expect(add).toHaveCount(0);
  await expect(ownerRow.getByText("구성원", { exact: true })).toBeVisible();

  // The next admin, on another device, cannot take a slug in use and removes the former admin.
  const other = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const nextPage = await other.newPage();
  await logIn(nextPage, next);
  await nextPage.getByRole("link", { name: "동아리 만들기" }).click();
  await nextPage.getByLabel("동아리 이름").fill("겹치는 동아리");
  await nextPage.getByLabel("주소 이름").fill(slug);
  await nextPage.getByRole("button", { name: "동아리 만들기" }).click();
  await expect(alertWith(nextPage, "이미 쓰이고 있는 주소 이름이에요.")).toBeVisible();
  await expect(nextPage.getByLabel("동아리 이름")).toHaveValue("겹치는 동아리");

  await nextPage.goto(studio);
  await nextPage.getByRole("link", { name: "E2E 동아리" }).click();
  const formerRow = nextPage.getByRole("listitem").filter({ hasText: owner.email });
  await formerRow.getByRole("button", { name: "제외", exact: true }).click();
  await expect(formerRow.getByText("동아리 대표님을 동아리에서 제외할까요?")).toBeVisible();
  await expect(formerRow.getByRole("button", { name: "제외하기" })).toBeFocused();
  await formerRow.getByRole("button", { name: "제외하기" }).click();
  await expect(nextPage.getByRole("heading", { name: "구성원 1명" })).toBeVisible();
  await expect(nextPage.getByRole("listitem").filter({ hasText: owner.email })).toHaveCount(0);
  await noSideScroll(nextPage);
  await other.close();

  // The removed account keeps signing in but no longer sees the club.
  await page.goto(studio);
  await expect(page.getByText("아직 속한 동아리가 없어요.", { exact: false })).toBeVisible();
  await page.goto(clubUrl);
  await expect(page.getByText("이 동아리의 구성원만 볼 수 있어요.", { exact: false })).toBeVisible();
});
