import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { alertWith, apiSession, callApi, logIn, noSideScroll, registerClub, signUp, stageAdmin, studio } from "./helpers";

// UC-05 end to end: the president names a member as the lead when making a show (UC-04 step 3),
// is staff of the show as an officer without a stored role (D48, R55), gives one member the staff and
// artist roles together (D10) and takes them back, which shuts the show to that member on the next
// request, then hands the lead to that member (R38), who now cannot be expelled (R3). Needs a migrated database, the built API and Mailpit (docs/operations/README.md, e2e).

test("UC-05: name the lead, give and take back show roles, and change the lead", async ({ page, browser }) => {
  const admin = await stageAdmin();
  const owner = await signUp("참여자 대표", "part-owner");
  const lead = await signUp("첫 공연 대표", "part-lead");
  const staff = await signUp("무대 스태프", "part-staff");
  const clubId = await registerClub(owner, admin.token, {
    name: "E2E 참여자 동아리",
    slug: `e2e-${randomBytes(4).toString("hex")}`,
  });
  const token = await apiSession(owner);
  for (const member of [lead, staff]) {
    expect((await callApi("POST", `/studio/clubs/${clubId}/members`, token, { email: member.email })).status).toBe(201);
  }
  const option = (account: { name: string; email: string }) => ({ label: `${account.name} · ${account.email}` });

  // The president makes the show and names another member as its lead.
  await logIn(page, owner);
  await page.goto(`${studio}/clubs/${clubId}/shows/new`);
  await page.getByLabel("공연 이름").fill("가을 정기공연");
  await page.getByLabel("공연 주소").fill(`fall-${randomBytes(4).toString("hex")}`);
  await page.getByRole("radio", { name: /티켓 없는 공연/ }).check();
  await expect(page.getByLabel("공연 대표", { exact: true })).toHaveValue(/.+/);
  await page.getByLabel("공연 대표", { exact: true }).selectOption(option(lead));
  await noSideScroll(page);
  await page.getByRole("button", { name: "공연 만들기" }).click();
  await expect(page.getByRole("heading", { name: "가을 정기공연" })).toBeVisible();
  const showUrl = page.url();

  // Officers manage the participants. The named lead and the president, staff as an officer, are there
  // so far; an officer's staff role is not taken back.
  await page.getByRole("link", { name: "공연 참여자 관리" }).click();
  await expect(page.getByRole("heading", { name: "공연 참여자", level: 1 })).toBeVisible();
  const row = (name: string) => page.locator("li.member").filter({ hasText: name });
  await expect(page.getByRole("heading", { name: "참여자 2명" })).toBeVisible();
  await expect(row(lead.name).locator(".tag")).toHaveText(["공연 대표"]);
  await expect(row(owner.name).locator(".tag")).toHaveText(["스태프"]);
  await expect(row(owner.name)).toContainText("임원진이라 모든 공연의 스태프예요.");
  await expect(row(owner.name).getByRole("button", { name: "스태프 해제" })).toHaveCount(0);

  // One member takes the staff and the artist role together.
  for (const role of ["스태프", "아티스트"]) {
    await page.getByLabel("구성원", { exact: true }).selectOption(option(staff));
    await page.getByRole("radio", { name: new RegExp(`^${role}`) }).check();
    await page.getByRole("button", { name: "역할 주기" }).click();
    await expect(page.getByRole("status").filter({ hasText: `${role} 역할을 줬어요.` })).toBeVisible();
  }
  await expect(page.getByRole("heading", { name: "참여자 3명" })).toBeVisible();
  await expect(row(staff.name).locator(".tag")).toHaveText(["스태프", "아티스트"]);
  await noSideScroll(page);

  // That member finds the show at home with both roles, and does not manage participants.
  const other = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const staffPage = await other.newPage();
  await logIn(staffPage, staff);
  const card = staffPage.getByRole("listitem").filter({ hasText: "가을 정기공연" });
  await expect(card).toContainText("스태프, 아티스트");
  await card.getByRole("link", { name: "가을 정기공연" }).click();
  await expect(staffPage).toHaveURL(showUrl);
  await expect(staffPage.getByRole("link", { name: "공연 참여자 관리" })).toHaveCount(0);

  // Taking both roles back, one at a time, after a confirmation.
  await row(staff.name).getByRole("button", { name: "스태프 해제" }).click();
  await expect(row(staff.name)).toContainText("무대 스태프님의 스태프 역할을 해제할까요?");
  await row(staff.name).getByRole("button", { name: "해제하기" }).click();
  await expect(row(staff.name).locator(".tag")).toHaveText(["아티스트"]);
  await row(staff.name).getByRole("button", { name: "아티스트 해제" }).click();
  await row(staff.name).getByRole("button", { name: "해제하기" }).click();
  await expect(row(staff.name)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "참여자 2명" })).toBeVisible();

  // The next request of that member is refused.
  await staffPage.reload();
  await expect(staffPage.getByText("이 공연의 공연 참여자와 동아리 임원진만 볼 수 있어요.", { exact: false })).toBeVisible();

  // The president hands the lead to that member. The first lead held only the lead role, so it leaves the list.
  await page.getByLabel("새 공연 대표", { exact: true }).selectOption(option(staff));
  await page.getByRole("button", { name: "공연 대표 바꾸기" }).click();
  await expect(page.getByRole("status").filter({ hasText: "무대 스태프님이 공연 대표가 됐어요." })).toBeVisible();
  await expect(row(staff.name).locator(".tag")).toHaveText(["공연 대표"]);
  await expect(row(lead.name)).toHaveCount(0);
  await staffPage.reload();
  await expect(staffPage.getByRole("heading", { name: "가을 정기공연" })).toBeVisible();

  // A show lead is not expelled; the club page says which way is on (R3).
  await page.goto(`${studio}/clubs/${clubId}`);
  const member = page.locator("li.member").filter({ hasText: staff.name });
  await member.getByRole("button", { name: "방출" }).click();
  await member.getByRole("button", { name: "방출하기" }).click();
  await expect(alertWith(page, "이 부원이 공연 대표인 공연이 1개 있어요.")).toBeVisible();
  await noSideScroll(page);
  await other.close();
});
