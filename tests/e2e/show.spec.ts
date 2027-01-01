import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { alertWith, apiSession, callApi, logIn, noSideScroll, registerClub, signUp, stageAdmin, studio } from "./helpers";

// UC-04 end to end: the president of a registered club (UC-30) makes a show from the club page in three
// steps (S114, S205, S206, D40), sees what is left before publishing (S115), changes its basic info on the show page tab (S125) and its
// ticketing mode in the booking settings (S129), opens it from the home list; an officer opens and
// changes it without a show role. Needs a migrated database, the built API and Mailpit
// (docs/operations/README.md, e2e).

test("UC-04: make a show, open it from my show list and change its basic info", async ({ page, browser }) => {
  const admin = await stageAdmin();
  const owner = await signUp("공연 만든 대표", "show-owner");
  const clubSlug = `e2e-${randomBytes(4).toString("hex")}`;
  const showSlug = `spring-${randomBytes(4).toString("hex")}`;
  const clubId = await registerClub(owner, admin.token, { name: "E2E 공연 동아리", slug: clubSlug, genre: "BAND" });
  const clubUrl = `${studio}/clubs/${clubId}`;

  await logIn(page, owner);
  await expect(page.getByText("역할을 받은 공연이 없어요.", { exact: false })).toBeVisible();
  await page.getByRole("link", { name: "E2E 공연 동아리" }).click();
  // The home card has the same heading, so wait for the club page itself.
  await expect(page).toHaveURL(clubUrl);
  await expect(page.getByRole("heading", { name: "E2E 공연 동아리", level: 1 })).toBeVisible();

  // Make the show in three steps (D40). The date is Korea time.
  const next = page.getByRole("button", { name: "다음", exact: true });
  const stepTitle = (name: string) => page.getByRole("heading", { name, level: 2 });
  await page.getByRole("link", { name: "공연 만들기" }).click();
  await expect(stepTitle("기본 정보")).toBeVisible();
  await expect(page.getByLabel("주최 동아리")).toHaveValue("E2E 공연 동아리");
  // D34: the show takes the genre its club chose when it applied, and it cannot be changed here.
  await expect(page.getByLabel("공연 장르")).toHaveValue("밴드");
  await expect(page.getByLabel("공연 장르")).toHaveAttribute("readonly", "");
  await page.getByLabel("공연 이름").fill("봄 정기공연");
  await page.getByLabel("공연 주소").fill(showSlug.toUpperCase());
  await noSideScroll(page);
  await next.click();
  await expect(stepTitle("장소와 일시")).toBeVisible();
  await page.getByLabel("공연장 이름").fill("학생회관 대강당");
  await page.getByLabel("공연 시작 예정").fill("2027-03-14T19:00");
  await page.getByLabel("공연 종료 예정").fill("2027-03-14T18:00");
  await next.click();
  await expect(page.getByText("종료 예정 시각은 시작 이후로 입력해 주세요.")).toBeVisible();
  await expect(stepTitle("장소와 일시")).toBeVisible();
  await page.getByLabel("공연 종료 예정").fill("2027-03-14T20:00");
  await noSideScroll(page);

  // Going a step back keeps what was typed on both steps.
  await page.getByRole("link", { name: "뒤로" }).click();
  await expect(stepTitle("기본 정보")).toBeVisible();
  await expect(page.getByLabel("공연 이름")).toHaveValue("봄 정기공연");
  await next.click();
  await expect(page.getByLabel("공연 종료 예정")).toHaveValue("2027-03-14T20:00");
  await next.click();

  // A free show sets its capacity and its booking open time here; the visibility waits for #134.
  await expect(stepTitle("예매와 공개 범위")).toBeVisible();
  await expect(page.getByLabel("예매 방식")).toHaveValue("FREE_GENERAL_ADMISSION");
  await expect(page.getByLabel("공연 공개 범위")).toBeDisabled();
  await page.getByLabel("예매 정원").fill("0");
  await page.getByRole("button", { name: "입력 내용 확인" }).click();
  await expect(page.getByText("정원을 1 이상의 숫자로 적어 주세요.")).toBeVisible();
  await page.getByLabel("예매 정원").fill("120");
  await page.getByLabel("예매 오픈 시각").fill("2027-03-02T20:00");
  await page.getByRole("button", { name: "입력 내용 확인" }).click();
  const summary = page.getByRole("region", { name: "입력 요약" });
  await expect(summary).toContainText("E2E 공연 동아리");
  await expect(summary).toContainText("학생회관 대강당");
  await expect(summary).toContainText("2027년 3월 14일 19:00–20:00");
  await expect(summary).toContainText("120명");
  await expect(summary).toContainText("2027-03-02 20:00");
  await noSideScroll(page);
  await summary.getByRole("button", { name: "초안 저장" }).click();

  // It opens as a draft in the show frame (D53): the basic info, the date and the booking are set, and
  // the introduction and the guide are left (S115).
  const band = page.getByRole("region", { name: "공연", exact: true });
  await expect(band).toContainText("봄 정기공연");
  await expect(band).toContainText("3월 14일 (일) 19:00 · 학생회관 대강당");
  await expect(band).toContainText("공개 준비 중");
  const showUrl = page.url();
  await expect(page.getByRole("heading", { name: "공개까지 2개 남았습니다" })).toBeVisible();
  const checks = page.locator(".s-checks li");
  await expect(checks.filter({ hasText: "공연 기본 정보" })).toContainText(`봄 정기공연 · 주소 ${showSlug}`);
  await expect(checks.filter({ hasText: "장소·일시" })).toContainText("3월 14일 (일) 19:00–20:00 · 학생회관 대강당");
  await expect(checks.filter({ hasText: "예매 준비" })).toContainText("무료 자유석 · 정원 120명 · 3월 2일 (화) 20:00 오픈");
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

  // R8: the same slug in the same club is refused on saving. It goes back to the first step, and what was
  // typed stays; a show without tickets asks no capacity.
  await page.getByRole("link", { name: "공연 만들기" }).click();
  await page.getByLabel("공연 이름").fill("겹치는 공연");
  await page.getByLabel("공연 주소").fill(showSlug);
  await next.click();
  await page.getByLabel("공연장 이름").fill("동아리방");
  await page.getByLabel("공연 시작 예정").fill("2027-04-01T19:00");
  await page.getByLabel("공연 종료 예정").fill("2027-04-01T20:00");
  await next.click();
  await page.getByLabel("예매 방식").selectOption("NONE");
  await expect(page.getByLabel("예매 정원")).toHaveCount(0);
  await page.getByRole("button", { name: "입력 내용 확인" }).click();
  await expect(summary).toContainText("티켓 없는 공연");
  await expect(summary.getByText("정원", { exact: true })).toHaveCount(0);
  await summary.getByRole("button", { name: "초안 저장" }).click();
  await expect(stepTitle("기본 정보")).toBeVisible();
  await expect(alertWith(page, "이 동아리에 같은 주소의 공연이 있습니다.")).toBeVisible();
  await expect(page.getByText("다른 주소를 정해 주세요.")).toBeVisible();
  await expect(page.getByLabel("공연 이름")).toHaveValue("겹치는 공연");
  await expect(page.getByLabel("공연 주소")).toHaveAttribute("aria-invalid", "true");
  await next.click();
  await expect(stepTitle("장소와 일시")).toBeVisible();
  await next.click();
  await expect(page.getByLabel("예매 방식")).toHaveValue("NONE");

  // Cancelling drops the draft: a later step opened by its address goes back to an empty first step.
  await page.getByRole("button", { name: "입력 내용 확인" }).click();
  await summary.getByRole("button", { name: "취소" }).click();
  await expect(page).toHaveURL(`${studio}/`);
  await page.goto(`${clubUrl}/shows/new?step=3`);
  await expect(stepTitle("기본 정보")).toBeVisible();
  await expect(page.getByLabel("공연 이름")).toHaveValue("");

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

  // An officer does not make shows either; the address says so.
  await officerPage.goto(`${clubUrl}/shows/new`);
  await expect(officerPage.getByText("동아리 대표만 공연을 만들 수 있습니다.", { exact: false })).toBeVisible();
  await expect(officerPage.getByRole("heading", { name: "기본 정보" })).toHaveCount(0);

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

// The steps keep what was typed for as long as the page is open when the browser refuses session
// storage (a blocking setting or a private window), and the draft is still saved.
test("UC-04: make a show when the browser refuses session storage", async ({ page }) => {
  const admin = await stageAdmin();
  const owner = await signUp("저장소 없는 대표", "show-nostore");
  const clubId = await registerClub(owner, admin.token, { name: "E2E 저장소 동아리", slug: `e2e-${randomBytes(4).toString("hex")}` });
  await page.addInitScript(() => {
    Object.defineProperty(window, "sessionStorage", {
      configurable: true,
      get() {
        throw new DOMException("The storage is blocked.", "SecurityError");
      },
    });
  });

  await logIn(page, owner);
  await page.goto(`${studio}/clubs/${clubId}/shows/new`);
  const next = page.getByRole("button", { name: "다음", exact: true });
  await page.getByLabel("공연 이름").fill("저장소 없는 공연");
  await expect(page.getByLabel("공연 이름")).toHaveValue("저장소 없는 공연");
  await page.getByLabel("공연 주소").fill(`nostore-${randomBytes(4).toString("hex")}`);
  await next.click();
  await expect(page.getByRole("heading", { name: "장소와 일시", level: 2 })).toBeVisible();
  await page.getByLabel("공연장 이름").fill("소극장");
  await page.getByLabel("공연 시작 예정").fill("2027-05-01T19:00");
  await page.getByLabel("공연 종료 예정").fill("2027-05-01T20:00");
  await page.getByRole("link", { name: "뒤로" }).click();
  await expect(page.getByLabel("공연 이름")).toHaveValue("저장소 없는 공연");
  await next.click();
  await expect(page.getByLabel("공연장 이름")).toHaveValue("소극장");
  await next.click();
  await page.getByLabel("예매 방식").selectOption("NONE");
  await page.getByRole("button", { name: "입력 내용 확인" }).click();
  await page.getByRole("button", { name: "초안 저장" }).click();
  await expect(page.getByRole("region", { name: "공연", exact: true })).toContainText("저장소 없는 공연");
});
