import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { alertWith, apiSession, callApi, logIn, noSideScroll, registerClub, signUp, stageAdmin, studio } from "./helpers";

// UC-04 end to end: the president of a registered club (UC-30) makes a show from the club page, sees
// what is left before publishing (S115), changes its basic info on the show page tab (S125) and its
// ticketing mode in the booking settings (S129), opens it from the home list; an officer opens and
// changes it without a show role. Needs a migrated database, the built API and Mailpit
// (docs/operations/README.md, e2e).

test("UC-04: make a show, open it from my show list and change its basic info", async ({ page, browser }) => {
  const admin = await stageAdmin();
  const owner = await signUp("공연 만든 대표", "show-owner");
  const clubSlug = `e2e-${randomBytes(4).toString("hex")}`;
  const showSlug = `spring-${randomBytes(4).toString("hex")}`;
  const clubId = await registerClub(owner, admin.token, { name: "E2E 공연 동아리", slug: clubSlug });
  const clubUrl = `${studio}/clubs/${clubId}`;

  await logIn(page, owner);
  await expect(page.getByText("역할을 받은 공연이 없어요.", { exact: false })).toBeVisible();
  await page.getByRole("link", { name: "E2E 공연 동아리" }).click();
  // The home card has the same heading, so wait for the club page itself.
  await expect(page).toHaveURL(clubUrl);
  await expect(page.getByRole("heading", { name: "E2E 공연 동아리", level: 1 })).toBeVisible();

  // Make the show. The date is Korea time.
  await page.getByRole("link", { name: "공연 만들기" }).click();
  await expect(page.getByRole("heading", { name: "공연 만들기" })).toBeVisible();
  await page.getByLabel("공연 이름").fill("봄 정기공연");
  await page.getByLabel("공연 주소").fill(showSlug.toUpperCase());
  await page.getByLabel("공연 시작 예정").fill("2027-03-14T19:00");
  await page.getByLabel("공연 종료 예정").fill("2027-03-14T20:00");
  await page.getByLabel("공연장 (선택)").fill("학생회관 대강당");
  await page.getByRole("radio", { name: /무료 티켓 공연/ }).check();
  await noSideScroll(page);
  await page.getByRole("button", { name: "공연 만들기" }).click();

  // It opens as a draft in the show frame (D53): the basic info and the date are set, and the
  // introduction, the guide and the booking are left (S115).
  const band = page.getByRole("region", { name: "공연", exact: true });
  await expect(band).toContainText("봄 정기공연");
  await expect(band).toContainText("3월 14일 (일) 19:00 · 학생회관 대강당");
  await expect(band).toContainText("공개 준비 중");
  const showUrl = page.url();
  await expect(page.getByRole("heading", { name: "공개까지 3개 남았습니다" })).toBeVisible();
  const checks = page.locator(".s-checks li");
  await expect(checks.filter({ hasText: "공연 기본 정보" })).toContainText(`봄 정기공연 · 주소 ${showSlug}`);
  await expect(checks.filter({ hasText: "장소·일시" })).toContainText("3월 14일 (일) 19:00–20:00 · 학생회관 대강당");
  await expect(page.getByRole("button", { name: "공개하기" })).toBeDisabled();
  await noSideScroll(page);

  // The lead changes the basic info on the show page tab; the form keeps the saved values.
  const tabs = page.getByRole("navigation", { name: "공연 관리" });
  await tabs.getByRole("link", { name: "공연 페이지" }).click();
  const pageForm = page.getByRole("form", { name: "공연 페이지" });
  const save = pageForm.getByRole("button", { name: "저장", exact: true });
  await pageForm.getByLabel("공연 이름").fill("봄 정기공연 2027");
  await pageForm.getByLabel("공연 종료").fill("2027-03-14T19:00");
  await save.click();
  await expect(page.getByText("공연 종료는 공연 시작보다 늦어야 합니다.")).toBeVisible();
  await pageForm.getByLabel("공연 종료").fill("2027-03-14T20:00");
  await save.click();
  await expect(pageForm.getByText("저장했습니다.")).toBeVisible();
  await expect(band).toContainText("봄 정기공연 2027");
  await expect(pageForm.getByLabel("공연 이름")).toHaveValue("봄 정기공연 2027");
  await expect(pageForm.getByLabel("공연 시작")).toHaveValue("2027-03-14T19:00");
  await noSideScroll(page);

  // A draft changes its ticketing mode in the booking settings; a show without tickets has no
  // booking tab (D19) and its booking item is done.
  await tabs.getByRole("link", { name: "예매·입장" }).click();
  await page.getByRole("link", { name: /예매 설정/ }).click();
  await page.getByRole("combobox", { name: /^예매 방식/ }).selectOption("NONE");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page).toHaveURL(showUrl);
  await expect(checks.filter({ hasText: "예매 준비" })).toContainText("티켓 없는 공연");
  await expect(tabs.getByRole("link", { name: "예매·입장" })).toHaveCount(0);

  // The booking item still opens the settings, so the draft turns free again and sets its inventory.
  await checks.filter({ hasText: "예매 준비" }).getByRole("link", { name: "예매 준비 수정" }).click();
  const booking = page.getByRole("form", { name: "예매 설정" });
  const mode = booking.getByRole("combobox", { name: /^예매 방식/ });
  await expect(mode).toHaveValue("NONE");
  await mode.selectOption("FREE_GENERAL_ADMISSION");
  await booking.getByLabel("예매 오픈", { exact: true }).fill("2027-03-01T20:00");
  await booking.getByLabel("정원", { exact: true }).fill("50");
  await booking.getByLabel("일반 예매").fill("50");
  await booking.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page).toHaveURL(showUrl);
  await expect(checks.filter({ hasText: "예매 준비" })).toContainText("무료 자유석 · 정원 50명 · 3월 1일 (월) 20:00 오픈");
  await expect(tabs.getByRole("link", { name: "예매·입장" })).toBeVisible();

  // The date field holds minutes only. A time set through the API to the millisecond stays as it
  // was when the lead changes something else.
  const token = await apiSession(owner);
  const showPath = new URL(showUrl).pathname.replace(/^\/shows\//, "/studio/shows/");
  const precise = await callApi("PATCH", showPath, token, { startsAt: "2027-03-14T19:00:45.123+09:00" });
  expect(precise.status).toBe(200);
  await page.goto(`${showUrl}/show-page`);
  await expect(pageForm.getByLabel("공연 시작")).toHaveValue("2027-03-14T19:00");
  await pageForm.getByLabel("공연장 이름").fill("소극장");
  await save.click();
  await expect(band).toContainText("소극장");
  const saved = (await (await callApi("GET", showPath, token)).json()) as { startsAt: string; venueName: string };
  expect(saved).toMatchObject({ startsAt: "2027-03-14T10:00:45.123Z", venueName: "소극장" });

  // My show list on the home and on the club page opens it.
  await page.goto(studio);
  const card = page.getByRole("listitem").filter({ hasText: "봄 정기공연 2027" });
  await expect(card.getByText("공연 대표", { exact: true })).toBeVisible();
  await expect(card).toContainText("작성 중");
  await expect(card).toContainText("소극장");
  await card.getByRole("link", { name: "봄 정기공연 2027" }).click();
  await expect(page).toHaveURL(showUrl);
  await page.goto(clubUrl);
  await expect(page.getByRole("link", { name: "봄 정기공연 2027" })).toBeVisible();

  // The picture on the card is decoration, and a click on it still opens the show.
  const scene = page.getByRole("listitem").filter({ hasText: "봄 정기공연 2027" }).locator(".show-scene");
  await scene.scrollIntoViewIfNeeded();
  const picture = await scene.boundingBox();
  if (!picture) throw new Error("The show picture is not on the club page.");
  await page.mouse.click(picture.x + picture.width / 2, picture.y + picture.height / 2);
  await expect(page).toHaveURL(showUrl);
  await page.goto(clubUrl);

  // R8: the same slug in the same club is refused, and what was typed stays.
  await page.getByRole("link", { name: "공연 만들기" }).click();
  await page.getByLabel("공연 이름").fill("겹치는 공연");
  await page.getByLabel("공연 주소").fill(showSlug);
  await page.getByRole("radio", { name: /티켓 없는 공연/ }).check();
  await page.getByRole("button", { name: "공연 만들기" }).click();
  await expect(alertWith(page, "이 동아리에 같은 주소의 공연이 있어요.")).toBeVisible();
  await expect(page.getByLabel("공연 이름")).toHaveValue("겹치는 공연");
  await expect(page.getByRole("radio", { name: /티켓 없는 공연/ })).toBeChecked();

  // An officer of the club holds no show role, yet finds the show on its home and changes it.
  // A member does not make shows (D9).
  const officer = await signUp("임원진", "show-officer");
  const clubPath = new URL(clubUrl).pathname.replace(/^\/clubs\//, "/studio/clubs/");
  const added = await callApi("POST", `${clubPath}/members`, token, { email: officer.email });
  expect(added.status).toBe(201);
  const other = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const officerPage = await other.newPage();
  await logIn(officerPage, officer);
  await officerPage.goto(clubUrl);
  await expect(officerPage.getByRole("link", { name: "공연 만들기" })).toHaveCount(0);
  const { accountId } = (await added.json()) as { accountId: string };
  expect((await callApi("PATCH", `${clubPath}/members/${accountId}`, token, { role: "OFFICER" })).status).toBe(200);

  await officerPage.goto(studio);
  const officerCard = officerPage.getByRole("listitem").filter({ hasText: "봄 정기공연 2027" });
  await expect(officerCard.getByText("임원진", { exact: true })).toBeVisible();
  await officerCard.getByRole("link", { name: "봄 정기공연 2027" }).click();
  await expect(officerPage).toHaveURL(showUrl);
  await officerPage.getByRole("navigation", { name: "공연 관리" }).getByRole("link", { name: "공연 페이지" }).click();
  const officerForm = officerPage.getByRole("form", { name: "공연 페이지" });
  await officerForm.getByLabel("공연 이름").fill("봄 정기공연 2027 앙코르");
  await officerForm.getByRole("button", { name: "저장", exact: true }).click();
  await expect(officerForm.getByText("저장했습니다.")).toBeVisible();
  await expect(officerPage.getByRole("region", { name: "공연", exact: true })).toContainText("봄 정기공연 2027 앙코르");
  await noSideScroll(officerPage);
  await other.close();
});
