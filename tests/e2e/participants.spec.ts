import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { alertWith, apiSession, callApi, logIn, noSideScroll, registerClub, signUp, stageAdmin, studio } from "./helpers";

// UC-05 end to end on the 참여자 tab (S116, S126): the president who makes a show starts as its lead
// (UC-04, D40) and is staff of the show as an officer without a stored role (D48, R55). One member gets an artist profile put into the lineup, which gives the artist role, and is
// added as staff (D10); taking both back shuts the show to that member on the next request. The
// president then hands the lead to that member (R38), who now cannot be expelled (R3). Two artists
// without an account are registered on the way, one from another school and one from outside (R59). Needs a
// migrated database, the built API and Mailpit (docs/operations/README.md, e2e).

test("UC-05: start as the lead, give and take back show roles, and change the lead", async ({ page, browser }) => {
  const admin = await stageAdmin();
  const owner = await signUp("참여자 대표", "part-owner");
  const staff = await signUp("무대 스태프", "part-staff");
  const clubId = await registerClub(owner, admin.token, {
    name: "E2E 참여자 동아리",
    slug: `e2e-${randomBytes(4).toString("hex")}`,
  });
  const token = await apiSession(owner);
  expect((await callApi("POST", `/studio/clubs/${clubId}/members`, token, { email: staff.email })).status).toBe(201);

  // The president makes the show in three steps; the steps ask no lead (D40).
  const next = page.getByRole("button", { name: "다음", exact: true });
  await logIn(page, owner);
  await page.goto(`${studio}/clubs/${clubId}/shows/new`);
  await page.getByLabel("공연 이름").fill("가을 정기공연");
  await page.getByLabel("공연 주소").fill(`fall-${randomBytes(4).toString("hex")}`);
  await next.click();
  await page.getByLabel("공연장 이름").fill("동아리방");
  await page.getByLabel("공연 시작 예정").fill("2027-10-01T19:00");
  await page.getByLabel("공연 종료 예정").fill("2027-10-01T21:00");
  await next.click();
  await page.getByLabel("예매 방식").selectOption("NONE");
  await page.getByRole("button", { name: "입력 내용 확인" }).click();
  await expect(page.getByLabel("공연 대표")).toHaveCount(0);
  await noSideScroll(page);
  await page.getByRole("button", { name: "초안 저장" }).click();
  await expect(page.getByRole("region", { name: "공연", exact: true })).toContainText("가을 정기공연");
  const showUrl = page.url();

  // The 참여자 tab. The president is the lead and staff as an officer; an officer's staff role is not
  // taken back.
  await page.getByRole("navigation", { name: "공연 관리" }).getByRole("link", { name: "참여자" }).click();
  await expect(page).toHaveURL(`${showUrl}/participants`);
  const roles = page.locator("#staff");
  await expect(roles.locator(".s-role-row")).toContainText(owner.name);
  await expect(roles.locator(".s-officers li")).toHaveCount(1);
  await expect(roles.locator(".s-officers li b")).toHaveText(owner.name);
  await expect(roles.locator(".s-officers li small")).toHaveText("대표");
  await expect(roles.getByText("아직 추가한 부원이 없습니다.")).toBeVisible();
  await expect(page.getByRole("button", { name: `${owner.name} 스태프 해제` })).toHaveCount(0);
  await expect(page.getByText("아직 비어 있습니다. 아래 아티스트 찾기에서 넣어 주세요.")).toBeVisible();

  // One member gets an artist profile, straight into the lineup, and is added as staff.
  const register = page.locator("form.s-reg-card").filter({ hasText: "부원을 아티스트로" });
  await register.getByLabel("동아리 부원").selectOption({ label: staff.name });
  await expect(register.getByLabel("이 공연 라인업에도 넣기")).toBeChecked();
  await register.getByRole("button", { name: "등록" }).click();
  await expect(register.getByRole("status")).toHaveText(`${staff.name}을(를) 등록하고 라인업에 넣었습니다.`);
  const lineup = page.locator("#lineup .s-line-row");
  await expect(lineup).toHaveCount(1);
  await expect(lineup).toContainText(`${staff.name} 계정 · 아티스트 역할`);
  const adding = page.locator("form.s-add-staff");
  await adding.getByLabel("부원").selectOption({ label: staff.name });
  await adding.getByRole("button", { name: "스태프로 추가" }).click();
  await expect(roles.getByRole("status").filter({ hasText: "스태프로 추가했습니다." })).toBeVisible();
  await expect(roles.locator(".s-line-row").filter({ hasText: staff.name })).toContainText("부원 · 스태프");
  await noSideScroll(page);

  // Two artists without an account, kept out of the lineup (R59): one from another school names it; for
  // one from outside the school name goes away.
  const guest = page.locator("form.s-reg-card").filter({ hasText: "외부 아티스트" });
  await expect(guest.getByLabel("소속")).toHaveValue("OTHER_SCHOOL");
  await guest.getByLabel("아티스트 이름").fill("연세 밴드");
  await guest.getByLabel("학교 이름").fill("연세대학교");
  await guest.getByLabel("이 공연 라인업에도 넣기").uncheck();
  await guest.getByRole("button", { name: "추가" }).click();
  await expect(guest.getByRole("status")).toHaveText("연세 밴드을(를) 등록했습니다.");
  await guest.getByLabel("소속").selectOption({ label: "학교 밖" });
  await expect(guest.getByLabel("학교 이름")).toBeHidden();
  await guest.getByLabel("아티스트 이름").fill("디제이 하늘");
  await guest.getByLabel("이 공연 라인업에도 넣기").uncheck();
  await guest.getByRole("button", { name: "추가" }).click();
  await expect(guest.getByRole("status")).toHaveText("디제이 하늘을(를) 등록했습니다.");
  await expect(lineup).toHaveCount(1);
  const artists = (await (await callApi("GET", `/studio/clubs/${clubId}/artists`, token)).json()) as {
    name: string; account: object | null; guestType: string | null; schoolName: string | null;
  }[];
  expect(artists.filter(({ account }) => !account).map(({ name, guestType, schoolName }) => [name, guestType, schoolName])).toEqual([
    ["디제이 하늘", "EXTERNAL", null],
    ["연세 밴드", "OTHER_SCHOOL", "연세대학교"],
  ]);

  // That member finds the show at home with both roles, and sees the participants without managing them.
  const other = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const staffPage = await other.newPage();
  await logIn(staffPage, staff);
  const card = staffPage.getByRole("listitem").filter({ hasText: "가을 정기공연" });
  await expect(card).toContainText("스태프, 아티스트");
  await card.getByRole("link", { name: "가을 정기공연" }).click();
  await expect(staffPage).toHaveURL(showUrl);
  await staffPage.goto(`${showUrl}/participants`);
  await expect(staffPage.getByText("라인업과 스태프는 임원진이 정합니다.")).toBeVisible();
  await expect(staffPage.getByRole("button", { name: "스태프로 추가" })).toHaveCount(0);
  await expect(staffPage.getByRole("button", { name: `${staff.name} 라인업에서 빼기` })).toHaveCount(0);

  // Taking both back. Each waits for the server, so the member's next request sees it.
  const answered = () => page.waitForResponse((response) => response.request().method() === "POST" && response.url().startsWith(showUrl));
  let done = answered();
  await page.getByRole("button", { name: `${staff.name} 스태프 해제` }).click();
  await done;
  await expect(roles.getByText("아직 추가한 부원이 없습니다.")).toBeVisible();
  done = answered();
  await page.locator("#lineup").getByRole("button", { name: `${staff.name} 라인업에서 빼기` }).click();
  await done;
  await expect(page.getByText("아직 비어 있습니다. 아래 아티스트 찾기에서 넣어 주세요.")).toBeVisible();

  // The next request of that member is refused.
  await staffPage.reload();
  await expect(staffPage.getByText("이 공연의 공연 참여자와 동아리 임원진만 볼 수 있습니다.", { exact: false })).toBeVisible();

  // The president hands the lead to that member (S126) and stays staff as an officer.
  await roles.getByRole("button", { name: "대표 변경" }).click();
  await expect(roles.getByText("변경 후 기존 대표의 공연 권한이 달라집니다.")).toBeVisible();
  await roles.getByLabel("새 대표").selectOption({ label: staff.name });
  await roles.getByRole("button", { name: "변경 확정" }).click();
  await expect(roles.getByRole("status").filter({ hasText: `${staff.name}님이 공연 대표가 됐습니다.` })).toBeVisible();
  await expect(roles.locator(".s-role-row")).toContainText(staff.name);
  await expect(roles.locator(".s-lead-form")).toHaveCount(0);
  await staffPage.goto(showUrl);
  await expect(staffPage.getByRole("region", { name: "공연", exact: true })).toContainText("가을 정기공연");
  await noSideScroll(page);

  // A show lead is not expelled; the club page says which way is on (R3).
  await page.goto(`${studio}/clubs/${clubId}`);
  const member = page.locator("li.member").filter({ hasText: staff.name });
  await member.getByRole("button", { name: "방출" }).click();
  await member.getByRole("button", { name: "방출하기" }).click();
  await expect(alertWith(page, "이 부원이 공연 대표인 공연이 1개 있어요.")).toBeVisible();
  await noSideScroll(page);
  await other.close();
});
