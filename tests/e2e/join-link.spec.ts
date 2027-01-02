import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import {
  agree, apiSession, callApi, fillProfileStep, logIn, mailedCode, noSideScroll, password, registerClub, signUp, stageAdmin,
  studio, uniqueEmail,
} from "./helpers";

// UC-29 end to end: an officer makes a join link, someone without an account opens it, makes one
// (UC-01), comes back and joins as a member (S099). A newer link turns the old one off, a link typed in
// opens the same way (S109, S110), and a link turned off (S100) lets no one in (S101). Needs a migrated database, the built API and Mailpit (docs/operations/README.md, e2e).

const linkPath = /^\/join\/[A-Za-z0-9_-]{43}$/;

// S101: the link cannot be used, and the way on is the studio home.
async function expectEnded(page: Page, title: string, text: string) {
  await expect(page.getByRole("heading", { name: "링크 비활성", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: title, level: 2 })).toBeVisible();
  await expect(page.getByText(text)).toBeVisible();
  await expect(page.getByRole("link", { name: "스튜디오 홈" })).toHaveAttribute("href", "/");
}

// The studio's own address, then /join/ and the 43-character token.
async function newLinkAddress(page: Page) {
  const field = page.getByLabel("새 가입 링크 주소");
  await expect(field).toHaveValue(/\/join\/[A-Za-z0-9_-]{43}$/);
  const address = new URL(await field.inputValue());
  expect(address.origin).toBe(studio);
  expect(address.pathname).toMatch(linkPath);
  return address.href;
}

test("UC-29: join a club through a link after making an account, and a link turned off lets no one in", async ({ page, browser, context }) => {
  const admin = await stageAdmin();
  const owner = await signUp("동아리 대표", "owner");
  const officer = await signUp("가입 담당", "officer");
  const slug = `e2e-${randomBytes(4).toString("hex")}`;
  const clubId = await registerClub(owner, admin.token, { name: "E2E 가입 동아리", slug });
  const clubUrl = `${studio}/clubs/${clubId}`;
  // UC-02 made the officer; its screens are UC-02's spec.
  const ownerToken = await apiSession(owner);
  const added = await callApi("POST", `/studio/clubs/${clubId}/members`, ownerToken, { email: officer.email });
  expect(added.status).toBe(201);
  const { accountId } = (await added.json()) as { accountId: string };
  expect((await callApi("PATCH", `/studio/clubs/${clubId}/members/${accountId}`, ownerToken, { role: "OFFICER" })).status).toBe(200);

  // The officer makes the link. Its address shows once, right after making it.
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: studio });
  await logIn(page, officer);
  await page.goto(clubUrl);
  const sheet = page.locator("section").filter({ has: page.getByRole("heading", { name: "가입 링크", exact: true }) });
  await expect(sheet.getByText("켜진 링크는 동아리마다 하나예요.", { exact: false })).toBeVisible();
  await sheet.getByRole("button", { name: "가입 링크 만들기" }).click();
  const first = await newLinkAddress(page);
  await expect(sheet.getByText("가입 담당님이 만들었어요.", { exact: false })).toBeVisible();
  await sheet.getByRole("button", { name: "주소 복사" }).click();
  await expect(sheet.getByRole("status").filter({ hasText: "복사했어요." })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(first);
  await noSideScroll(page);
  await page.reload();
  await expect(page.getByLabel("새 가입 링크 주소")).toHaveCount(0);
  await expect(sheet.getByText("링크 주소는 만들 때 한 번만 보여요.", { exact: false })).toBeVisible();

  // Someone without an account opens it, makes one and comes back to join.
  const newcomerContext = await browser.newContext();
  const newcomer = await newcomerContext.newPage();
  await newcomer.goto(first);
  await expect(newcomer.getByRole("heading", { name: "동아리에 초대받았습니다" })).toBeVisible();
  // The address carries the token, so pages reached from here are not told it.
  await expect(newcomer.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
  await noSideScroll(newcomer);
  await newcomer.getByRole("button", { name: "계정 만들기" }).click();
  await expect(newcomer.getByRole("heading", { name: "계정 만들기" })).toBeVisible();
  const email = uniqueEmail("newcomer");
  await newcomer.getByLabel("이메일").fill(email);
  await agree(newcomer);
  await newcomer.getByRole("button", { name: "인증 코드 받기" }).click();
  await newcomer.getByLabel("인증 코드").fill(await mailedCode(email));
  await newcomer.getByRole("button", { name: "인증 코드 확인" }).click();
  await newcomer.getByLabel("본명").fill("새 부원");
  await fillProfileStep(newcomer);
  await newcomer.getByLabel("비밀번호", { exact: true }).fill(password);
  await newcomer.getByLabel("비밀번호 확인").fill(password);
  await newcomer.getByRole("button", { name: "가입 완료" }).click();

  await expect(newcomer).toHaveURL(first);
  await expect(newcomer.getByRole("heading", { name: "초대 수락", level: 1 })).toBeVisible();
  await expect(newcomer.getByRole("heading", { name: "E2E 가입 동아리에 초대받았습니다" })).toBeVisible();
  await expect(newcomer.getByText("가입하면 부원으로 참여합니다.")).toBeVisible();
  await expect(newcomer.getByRole("link", { name: "나중에 하기" })).toHaveAttribute("href", "/");
  await noSideScroll(newcomer);
  // The way back is read once and is gone.
  expect((await newcomerContext.cookies(studio)).some((cookie) => cookie.name === "stage_return_to")).toBe(false);
  await newcomer.getByRole("button", { name: "부원으로 가입하기" }).click();
  await expect(newcomer).toHaveURL(clubUrl);
  await expect(newcomer.getByRole("heading", { name: "E2E 가입 동아리", level: 1 })).toBeVisible();
  await expect(newcomer.getByRole("heading", { name: "구성원 3명" })).toBeVisible();
  const newcomerRow = newcomer.getByRole("listitem").filter({ hasText: "새 부원" });
  await expect(newcomerRow.getByText("부원", { exact: true })).toBeVisible();
  // A member who opens the link again goes to the club.
  await newcomer.goto(first);
  await expect(newcomer).toHaveURL(clubUrl);

  // R40: a new link turns the old one off. The sheet says so before making it.
  await page.reload();
  await sheet.getByRole("button", { name: "새 링크 만들기" }).click();
  await expect(sheet.getByText("지금 켜진 링크는 꺼지고", { exact: false })).toBeVisible();
  await sheet.getByRole("button", { name: "새 링크 만들기" }).click();
  const second = await newLinkAddress(page);
  expect(second).not.toBe(first);
  await newcomer.goto(first);
  await expectEnded(newcomer, "사용이 끝난 링크입니다", "동아리 임원진에게 새 가입 링크를 요청하세요.");

  // A link typed in (S109 → S110) opens the same page as a tap: a member goes to the club.
  await newcomer.goto(`${studio}/clubs/add`);
  await newcomer.getByRole("link", { name: /^기존 동아리 가입/ }).click();
  await expect(newcomer.getByRole("heading", { name: "가입 링크 입력", level: 1 })).toBeVisible();
  await expect(newcomer.getByRole("heading", { name: "초대받은 동아리" })).toBeVisible();
  await newcomer.getByLabel("가입 링크").fill("rap-in");
  await newcomer.getByRole("button", { name: "초대 확인" }).click();
  await expect(newcomer.getByText("운영진이 공유한 가입 주소를 그대로 붙여 넣어 주세요.")).toBeVisible();
  await expect(newcomer.getByLabel("가입 링크")).toHaveValue("rap-in");
  await newcomer.getByLabel("가입 링크").fill(second);
  await newcomer.getByRole("button", { name: "초대 확인" }).click();
  await expect(newcomer).toHaveURL(clubUrl);

  // Opened before logging in, the link comes back after login. The president is a member already.
  const ownerContext = await browser.newContext();
  const ownerPage = await ownerContext.newPage();
  await ownerPage.goto(second);
  await ownerPage.getByRole("button", { name: "로그인하고 가입하기" }).click();
  await expect(ownerPage.getByRole("heading", { name: "로그인" })).toBeVisible();
  await ownerPage.getByLabel("이메일").fill(owner.email);
  await ownerPage.getByLabel("비밀번호").fill(password);
  await ownerPage.getByRole("button", { name: "로그인", exact: true }).click();
  await expect(ownerPage).toHaveURL(clubUrl);
  await expect(ownerPage.getByRole("heading", { name: "가입 링크" })).toBeVisible();

  // Turned off after a look at which club it is (S100), the link lets no one in, and the sheet offers a
  // new one.
  await sheet.getByRole("link", { name: "링크 끄기" }).click();
  await expect(page).toHaveURL(`${clubUrl}/join-link/off`);
  await expect(page.getByRole("heading", { name: "가입 링크 끄기", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "가입 링크를 끄시겠습니까?" })).toBeVisible();
  await expect(page.getByText("공유했던 주소로 더 이상 가입할 수 없습니다.")).toBeVisible();
  await expect(page.locator(".s-club")).toContainText(`/${slug}`);
  await expect(page.locator(".s-club")).toContainText("E2E 가입 동아리");
  await expect(page.getByRole("link", { name: "돌아가기" })).toHaveAttribute("href", `/clubs/${clubId}`);
  await noSideScroll(page);
  await page.getByRole("button", { name: "링크 끄기" }).click();
  await expect(page).toHaveURL(`${clubUrl}?joinLink=off`);
  await expect(sheet.getByRole("status").filter({ hasText: "가입 링크를 껐습니다." })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "가입 링크 만들기" })).toBeVisible();
  // With no live link there is nothing to turn off.
  await page.goto(`${clubUrl}/join-link/off`);
  await expect(page).toHaveURL(clubUrl);
  await newcomer.goto(second);
  await expectEnded(newcomer, "사용이 끝난 링크입니다", "동아리 임원진에게 새 가입 링크를 요청하세요.");
  await noSideScroll(newcomer);
  await newcomer.goto(`${studio}/join/not-a-link`);
  await expectEnded(newcomer, "찾을 수 없는 링크입니다", "받은 가입 주소를 다시 확인하세요.");

  await Promise.all([newcomerContext.close(), ownerContext.close()]);
});
