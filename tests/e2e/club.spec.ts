import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { alertWith, logIn, noSideScroll, signUp, studio } from "./helpers";

// UC-02 end to end: make a club, add a member, name it an officer, hand the president over, and the
// new president takes the former one back and expels it. Needs a migrated database and Mailpit
// (docs/operations/README.md, e2e).

test("UC-02: make a club, add a member, hand over the president and expel the former president", async ({ page, browser }) => {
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
  await expect(ownerRow.getByText("대표", { exact: true })).toBeVisible();
  // R2: the president's own row has no role buttons; the president changes only by a hand-over.
  await expect(ownerRow.getByRole("button")).toHaveCount(0);
  await noSideScroll(page);

  // Only an email with an account can be added, only once, and always as a member.
  const emailField = page.getByLabel("부원 이메일");
  const add = page.getByRole("button", { name: "부원 추가" });
  await emailField.fill(`nobody-${randomBytes(4).toString("hex")}@example.com`);
  await add.click();
  await expect(alertWith(page, "이 이메일로 만든 STAGE 계정이 없어요.")).toBeVisible();
  await emailField.fill(next.email.toUpperCase());
  await add.click();
  await expect(page.getByRole("status").filter({ hasText: "다음 대표님을 부원으로 추가했어요." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "구성원 2명" })).toBeVisible();
  const nextRow = page.getByRole("listitem").filter({ hasText: next.email });
  await expect(nextRow.getByText("부원", { exact: true })).toBeVisible();
  await emailField.fill(next.email);
  await add.click();
  await expect(alertWith(page, "이미 이 동아리의 구성원이에요.")).toBeVisible();

  // R38: only an officer takes the president. Name the next term's officer, then hand over.
  await expect(nextRow.getByRole("button", { name: "대표 넘기기" })).toHaveCount(0);
  await nextRow.getByRole("button", { name: "임원진으로 지정" }).click();
  await expect(nextRow.getByText("임원진", { exact: true })).toBeVisible();
  // R39: an officer is not expelled; the president takes it back first.
  await expect(nextRow.getByRole("button", { name: "방출" })).toHaveCount(0);
  await nextRow.getByRole("button", { name: "대표 넘기기" }).click();
  await expect(nextRow.getByText("다음 대표님에게 대표를 넘길까요?", { exact: false })).toBeVisible();
  await expect(nextRow.getByRole("button", { name: "넘기기", exact: true })).toBeFocused();
  await nextRow.getByRole("button", { name: "넘기기", exact: true }).click();
  await expect(nextRow.getByText("대표", { exact: true })).toBeVisible();
  await expect(ownerRow.getByText("임원진", { exact: true })).toBeVisible();
  // The former president is an officer now: it still adds members but names no officers.
  await expect(add).toBeVisible();
  await expect(page.getByRole("button", { name: /임원진 해제|임원진으로 지정|대표 넘기기/ })).toHaveCount(0);

  // The new president, on another device, cannot take a slug in use, takes the former president
  // back to member and expels it.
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
  await formerRow.getByRole("button", { name: "임원진 해제" }).click();
  await expect(formerRow.getByText("부원", { exact: true })).toBeVisible();

  // A member reads names and roles but no emails, and has no member buttons.
  await page.reload();
  await expect(page.getByRole("heading", { name: "구성원 2명" })).toBeVisible();
  await expect(page.getByText(next.email)).toHaveCount(0);
  await expect(page.getByText(owner.email)).toHaveCount(0);
  await expect(page.getByText("부원 추가와 방출은 임원진이, 임원진 지정과 대표 넘기기는 대표가 해요.")).toBeVisible();
  await expect(page.getByRole("link", { name: "공연 만들기" })).toHaveCount(0);

  await formerRow.getByRole("button", { name: "방출", exact: true }).click();
  await expect(formerRow.getByText("동아리 대표님을 동아리에서 방출할까요?", { exact: false })).toBeVisible();
  await expect(formerRow.getByRole("button", { name: "방출하기" })).toBeFocused();
  await formerRow.getByRole("button", { name: "방출하기" }).click();
  await expect(nextPage.getByRole("heading", { name: "구성원 1명" })).toBeVisible();
  await expect(nextPage.getByRole("listitem").filter({ hasText: owner.email })).toHaveCount(0);
  await noSideScroll(nextPage);
  await other.close();

  // The expelled account keeps signing in but no longer sees the club.
  await page.goto(studio);
  await expect(page.getByText("아직 속한 동아리가 없어요.", { exact: false })).toBeVisible();
  await page.goto(clubUrl);
  await expect(page.getByText("이 동아리의 구성원만 볼 수 있어요.", { exact: false })).toBeVisible();
});
