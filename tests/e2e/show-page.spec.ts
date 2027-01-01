import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { toLocalInput } from "../../apps/studio/lib/datetime";
import { apiSession, callApi, logIn, noSideScroll, registerClub, signUp, stageAdmin, studio } from "./helpers";

// UC-07 end to end: the president writes the page of a draft on the show page tab (S125: introduction,
// venue guide, notice), previews it, finds publishing held until every item of the show preparation
// is done (S115, D41), sets the date, the venue and the booking (S129), then publishes from the
// overview (S207 → S119); the ticketing mode is fixed from then on (R10). An artist of the show
// previews the draft too. Needs a migrated database, the built API and Mailpit
// (docs/operations/README.md, e2e).

test("UC-07: set the show page, preview it, and publish once the show is ready", async ({ page, browser }) => {
  const admin = await stageAdmin();
  const owner = await signUp("페이지 대표", "page-owner");
  const artist = await signUp("무대 아티스트", "page-artist");
  const clubSlug = `e2e-${randomBytes(4).toString("hex")}`;
  const showSlug = `page-${randomBytes(4).toString("hex")}`;
  const publicUrl = `http://127.0.0.1:3000/clubs/${clubSlug}/shows/${showSlug}`;
  const clubId = await registerClub(owner, admin.token, { name: "E2E 페이지 동아리", slug: clubSlug, genre: "DANCE" });
  const token = await apiSession(owner);
  const added = await callApi("POST", `/studio/clubs/${clubId}/members`, token, { email: artist.email });
  expect(added.status).toBe(201);
  const made = await callApi("POST", `/studio/clubs/${clubId}/shows`, token, {
    slug: showSlug,
    name: "여름 정기공연",
    ticketingMode: "FREE_GENERAL_ADMISSION",
  });
  expect(made.status).toBe(201);
  const { showId } = (await made.json()) as { showId: string };
  const { accountId } = (await added.json()) as { accountId: string };
  // The member is an artist of the show once its linked profile is in the lineup (ADR 0011).
  const profile = await callApi("POST", `/studio/clubs/${clubId}/artists`, token, { name: "무대 아티스트", slug: "stage-artist", accountId });
  expect(profile.status).toBe(201);
  const { artistId } = (await profile.json()) as { artistId: string };
  expect((await callApi("PUT", `/studio/shows/${showId}/artists/${artistId}`, token)).status).toBe(200);
  const showUrl = `${studio}/shows/${showId}`;

  await page.goto(publicUrl);
  await expect(page.getByRole("heading", { name: "공연을 찾을 수 없어요" })).toBeVisible();

  // The show page tab: an introduction, a venue guide and a notice.
  await logIn(page, owner);
  await page.goto(`${showUrl}/show-page`);
  const pageForm = page.getByRole("form", { name: "공연 페이지" });
  const save = pageForm.getByRole("button", { name: "저장", exact: true });
  await pageForm.getByLabel("팸플릿 맨 위에 보이는 소개").fill("여름밤을 여는 무대\n세 팀이 함께해요.");
  await pageForm.getByLabel("공연장 안내", { exact: true }).fill("정문에서 오른쪽 건물 2층\n엘리베이터 이용");
  await pageForm.getByLabel("유의사항", { exact: true }).fill("음식물은 가지고 들어올 수 없어요.");
  await noSideScroll(page);
  await save.click();
  await expect(pageForm.getByText("저장했습니다.")).toBeVisible();

  // A draft without a date, a venue and the booking is not published yet (D41).
  await page.goto(showUrl);
  await expect(page.getByRole("heading", { name: "공개까지 2개 남았습니다" })).toBeVisible();
  const publish = page.getByRole("button", { name: "공개하기" });
  await expect(publish).toBeDisabled();
  await expect(page.getByText("빠진 항목을 채우면 공개하기 버튼이 켜집니다.")).toBeVisible();

  // The preview is the audience page of the draft.
  await page.getByRole("link", { name: "관객 미리보기" }).click();
  await expect(page.getByRole("heading", { name: "여름 정기공연", level: 1 })).toBeVisible();
  await expect(page.getByRole("note")).toContainText("공개하기 전이라 이 공연의 참여자와 임원진만 볼 수 있어요.");
  const audience = page.locator(".show-page");
  await expect(audience.locator("dl.facts")).toContainText("미정");
  await expect(audience.locator(".program-booking")).toContainText("오픈 전");
  await expect(page.getByRole("region", { name: "공연 소개" })).toContainText("세 팀이 함께해요.");
  await expect(page.getByRole("region", { name: "오시는 길" })).toContainText("정문에서 오른쪽 건물 2층");
  // No venue location yet, so the row is not drawn (venueLocation null).
  await expect(audience.locator("dl.facts dt").filter({ hasText: "위치" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "유의사항" })).toContainText("음식물은 가지고 들어올 수 없어요.");
  // The lineup names the artist by its profile; nothing names the member's account.
  await expect(page.getByRole("region", { name: "라인업" })).toContainText("무대 아티스트");
  await expect(audience).not.toContainText(artist.email);
  await noSideScroll(page);
  const previewUrl = page.url();

  // An artist of the show previews the draft as well.
  const other = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const artistPage = await other.newPage();
  await logIn(artistPage, artist);
  await artistPage.goto(previewUrl);
  await expect(artistPage.getByRole("heading", { name: "여름 정기공연", level: 1 })).toBeVisible();
  await other.close();

  // With the date, the venue and the booking set, the show is ready and publishes from the overview.
  await page.goto(`${showUrl}/show-page`);
  await pageForm.getByLabel("공연 시작").fill("2027-07-10T18:30");
  await pageForm.getByLabel("공연 종료").fill("2027-07-10T20:30");
  await pageForm.getByLabel("공연장 이름").fill("학생회관 소극장");
  await save.click();
  await expect(pageForm.getByText("저장했습니다.")).toBeVisible();
  await page.goto(`${showUrl}/booking/settings`);
  const booking = page.getByRole("form", { name: "예매 설정" });
  await booking.getByLabel("예매 오픈", { exact: true }).fill("2027-07-01T20:00");
  await booking.getByLabel("정원", { exact: true }).fill("100");
  await booking.getByLabel("일반 예매").fill("80");
  await booking.getByLabel("출연자 초대").fill("0");
  await booking.getByLabel("관계자 초대").fill("10");
  await booking.getByLabel("현장 입장").fill("20");
  await expect(booking.getByText("배정 합계가 정원보다 10석 많습니다")).toBeVisible();
  // A refused save keeps every value, the opening time too.
  await booking.getByRole("button", { name: "저장", exact: true }).click();
  await expect(booking.getByRole("alert")).toHaveText("배정 합계와 출연자 한도를 확인해 주세요.");
  await expect(booking.getByLabel("예매 오픈", { exact: true })).toHaveValue("2027-07-01T20:00");
  await expect(booking.getByLabel("일반 예매")).toHaveValue("80");
  await booking.getByLabel("일반 예매").fill("70");
  await expect(booking.getByText("배정 합계 100석 · 정원과 같습니다")).toBeVisible();
  await noSideScroll(page);
  await booking.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page).toHaveURL(showUrl);
  await expect(page.getByRole("heading", { name: "공개할 준비가 됐습니다" })).toBeVisible();
  await expect(page.locator(".s-checks li").filter({ hasText: "예매 준비" })).toContainText("무료 자유석 · 정원 100명 · 7월 1일 (목) 20:00 오픈");
  await publish.click();

  const band = page.getByRole("region", { name: "공연", exact: true });
  await expect(band).toContainText("공개 중 · D-");
  await page.goto(`${showUrl}/booking/settings`);
  await expect(page.getByRole("combobox", { name: /^예매 방식/ })).toBeDisabled();
  await expect(page.getByText("공개한 뒤에는 예매 방식을 바꿀 수 없습니다.")).toBeVisible();
  await page.goto(`${showUrl}/show-page`);
  await expect(page.getByText("공개한 뒤에는 주소를 바꿀 수 없습니다.")).toBeVisible();
  await noSideScroll(page);

  // The home card takes the new state; publishing again through the API is refused.
  await page.goto(studio);
  const card = page.getByRole("listitem").filter({ hasText: "여름 정기공연" });
  await expect(card).toContainText("공개");
  const again = await callApi("POST", `/studio/shows/${showId}/publish`, token);
  expect(again.status).toBe(409);
  expect(((await again.json()) as { code: string }).code).toBe("INVALID_SHOW_STATUS");
  await page.goto(previewUrl);
  await expect(page.getByRole("note")).toContainText("공개한 공연이라 관객도 이 페이지를 봐요.");
  // The location row shows venueLocation once it is set (the 위치 field of S125).
  const located = await callApi("PATCH", `/studio/shows/${showId}`, token, { venueLocation: "스테이지대학교 학생회관 2층" });
  expect(located.status).toBe(200);
  const scheduled = await callApi("PATCH", `/studio/shows/${showId}`, token, { endsAt: "2027-07-10T20:30:00+09:00" });
  expect(scheduled.status).toBe(200);
  let documentRequests = 0;
  page.on("request", (request) => {
    if (request.url() === publicUrl && request.isNavigationRequest()) documentRequests++;
  });
  await page.goto(publicUrl);
  await expect(page.getByRole("heading", { name: "여름 정기공연" })).toBeVisible();
  // D34: the show has no genre of its own and shows its club's, last among the facts as in the mockup.
  await expect(page.locator(".program-content dt")).toHaveText(["장소", "위치", "일시", "참여 동아리", "장르"]);
  await expect(page.locator("#program-facts dd").nth(4)).toHaveText("댄스");
  await expect(page.locator("#program-facts dd").nth(1)).toHaveText("스테이지대학교 학생회관 2층");
  await expect(page.locator("#program-facts dd").nth(2)).toHaveText("2027년 7월 10일 (토) 18:30");
  const badge = page.locator(".program-phase");
  await expect(badge).toHaveText("공연 예정");
  await expect(page.getByRole("region", { name: "공연 일정" })).toContainText("2027년 7월 10일 18:30–20:30");
  // A schedule changed after publishing shows on the reopened page.
  const changed = await callApi("PATCH", `/studio/shows/${showId}`, token, { endsAt: "2027-07-10T21:30:00+09:00" });
  expect(changed.status).toBe(200);
  await page.reload();
  await expect(page.getByRole("region", { name: "공연 일정" })).toContainText("2027년 7월 10일 18:30–21:30");

  // The boundaries are timed on the server's clock: a device clock set to the middle of the show
  // still shows the phase the server worked out.
  await page.clock.install({ time: new Date("2027-07-10T19:00:00+09:00") });
  await page.reload();
  await expect(badge).toHaveText("공연 예정");

  // Boundaries just ahead of the real clock: the badge changes as each one comes, without loading
  // the page again. The device clock runs from the real time and jumps over each boundary; the
  // margin covers the moments between drawing and showing the page.
  const startsAt = Math.ceil(Date.now() / 60_000) * 60_000 + 60_000;
  const endsAt = startsAt + 60 * 60_000;
  const near = await callApi("PATCH", `/studio/shows/${showId}`, token, {
    startsAt: new Date(startsAt).toISOString(),
    endsAt: new Date(endsAt).toISOString(),
  });
  expect(near.status).toBe(200);
  await page.clock.setSystemTime(new Date());
  await page.reload();
  await expect(badge).toHaveText("공연 예정");
  const loads = documentRequests;
  await page.clock.fastForward(startsAt - Date.now() + 10_000);
  await expect(badge).toHaveText("공연 진행 중");
  await page.clock.fastForward(endsAt - startsAt);
  await expect(badge).toHaveText("공연 종료");
  await expect(page.locator(".program-booking")).toHaveText("공연 종료");
  expect(documentRequests).toBe(loads);
  await noSideScroll(page);

  // The detail and pamphlet address forms move to the canonical address for good, query and all.
  const moved = await page.request.get(`${publicUrl}/pamphlet?from=share`, { maxRedirects: 0 });
  expect(moved.status()).toBe(308);
  expect(new URL(moved.headers().location, publicUrl).href).toBe(`${publicUrl}?from=share`);
  await page.goto(`${publicUrl}/detail`);
  await expect(page).toHaveURL(publicUrl);
  await expect(page.getByRole("heading", { name: "여름 정기공연" })).toBeVisible();

  // Back to the real time on the device for the studio steps below.
  await page.clock.setSystemTime(new Date());

  // Saving a past end on an ongoing show requires confirmation before sending the update.
  const now = Date.now();
  const pastStart = new Date(now - 3 * 3600_000).toISOString();
  const pastEnd = new Date(now - 2 * 3600_000).toISOString();
  const futureEnd = new Date(now + 3600_000).toISOString();
  const showPath = `/studio/shows/${showId}`;
  expect((await callApi("PATCH", showPath, token, { startsAt: pastStart, endsAt: futureEnd })).status).toBe(200);
  await page.goto(`${showUrl}/show-page`);
  await pageForm.getByLabel("공연 종료").fill(toLocalInput(pastEnd));
  await save.click();
  await expect(pageForm.getByText("공연 종료를 지난 시각으로 정하면 공연이 바로 종료됩니다.")).toBeVisible();
  const beforeConfirm = await callApi("GET", showPath, token);
  expect(await beforeConfirm.json()).toMatchObject({ endsAt: futureEnd, phase: "IN_PROGRESS" });
  await pageForm.getByRole("button", { name: "종료하고 저장" }).click();
  await expect(page.getByText("종료된 공연은 고칠 수 없습니다.")).toBeVisible();
  await expect(page.getByRole("region", { name: "공연", exact: true })).toContainText("종료");
  const afterConfirm = await callApi("GET", showPath, token);
  expect(await afterConfirm.json()).toMatchObject({ phase: "ENDED" });
});
