import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { toLocalInput } from "../../apps/studio/lib/datetime";
import { apiSession, callApi, logIn, noSideScroll, registerClub, signUp, stageAdmin, studio } from "./helpers";

// UC-07 end to end: the president sets the page of a draft (theme, accent, introduction, venue guide,
// notice), previews it, finds publishing blocked until the date and venue are set (R9), then
// publishes after a confirmation; the ticketing mode is fixed from then on (R10). An artist of the
// show previews the draft too. Needs a migrated database, the built API and Mailpit
// (docs/operations/README.md, e2e).

test("UC-07: set the show page, preview it, and publish once the date and venue are set", async ({ page, browser }) => {
  const admin = await stageAdmin();
  const owner = await signUp("페이지 대표", "page-owner");
  const artist = await signUp("무대 아티스트", "page-artist");
  const clubSlug = `e2e-${randomBytes(4).toString("hex")}`;
  const showSlug = `page-${randomBytes(4).toString("hex")}`;
  const publicUrl = `http://127.0.0.1:3000/clubs/${clubSlug}/shows/${showSlug}`;
  const clubId = await registerClub(owner, admin.token, { name: "E2E 페이지 동아리", slug: clubSlug });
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
  expect((await callApi("PUT", `/studio/shows/${showId}/participants/${accountId}/roles/ARTIST`, token)).status).toBe(204);
  const showUrl = `${studio}/shows/${showId}`;

  await page.goto(publicUrl);
  await expect(page.getByRole("heading", { name: "공연을 찾을 수 없어요" })).toBeVisible();

  // The page settings: a pink accent, an introduction, a venue guide and a notice.
  await logIn(page, owner);
  await page.goto(showUrl);
  const pageForm = page.getByRole("region", { name: "공연 페이지 꾸미기" });
  await expect(pageForm.getByRole("radio", { name: "언더그라운드" })).toBeChecked();
  await expect(pageForm.getByRole("radio", { name: "자동" })).toBeChecked();
  await pageForm.getByRole("radio", { name: "분홍" }).check();
  await pageForm.getByLabel("공연 소개 (선택)").fill("여름밤을 여는 무대\n세 팀이 함께해요.");
  await pageForm.getByLabel("공연장 안내 (선택)").fill("정문에서 오른쪽 건물 2층\n엘리베이터 이용");
  await pageForm.getByLabel("유의사항 (선택)").fill("음식물은 가지고 들어올 수 없어요.");
  await noSideScroll(page);
  await pageForm.getByRole("button", { name: "저장" }).click();
  await expect(page.getByRole("status").filter({ hasText: "공연 페이지를 저장했어요." })).toBeVisible();
  await expect(page.locator("article.show-detail")).toHaveClass(/tone-pink/);
  await expect(pageForm.getByRole("radio", { name: "분홍" })).toBeChecked();

  // A draft without a date and a venue is not published yet.
  const publish = page.getByRole("region", { name: "공개" });
  await expect(publish).toContainText("공개하려면 일시와 공연장이 필요해요.");
  await expect(publish.getByRole("button", { name: "공개하기" })).toHaveCount(0);

  // The preview is the audience page of the draft.
  await page.getByRole("link", { name: "공연 페이지 미리보기" }).click();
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
  // No segments yet, so no setlist or performers; nothing names the club's members.
  await expect(page.getByRole("region", { name: "셋리스트" })).toHaveCount(0);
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

  // With the date and venue set, publishing asks once more and says what it fixes.
  await page.goto(showUrl);
  await page.locator("summary#edit-info").click();
  const info = page.getByRole("region", { name: "기본 정보 수정" });
  await info.getByLabel("공연 시작 예정").fill("2027-07-10T18:30");
  await info.getByLabel("공연 종료 예정").fill("2027-07-10T20:30");
  await info.getByLabel("공연장 (선택)").fill("학생회관 소극장");
  await info.getByRole("button", { name: "저장" }).click();
  await expect(page.getByRole("status").filter({ hasText: "공연 정보를 저장했어요." })).toBeVisible();
  await publish.getByRole("button", { name: "공개하기" }).click();
  await expect(publish).toContainText("예매 방식(무료 티켓 공연)은 바꿀 수 없고");
  await expect(publish).toContainText("예매는 티켓 배정을 마치고 예매 오픈 시각이 되어야 열려요.");
  await publish.getByRole("button", { name: "취소" }).click();
  await publish.getByRole("button", { name: "공개하기" }).click();
  await publish.getByRole("button", { name: "공개 확정" }).click();

  await expect(page.locator(".show-detail .sticker")).toHaveText("공개");
  await expect(page.getByText("에 공개했어요.", { exact: false })).toBeVisible();
  await expect(page.getByRole("region", { name: "공개" })).toHaveCount(0);
  if (await page.locator("details:not([open]) > #edit-info").count()) await page.locator("#edit-info").click();
  await expect(info.getByRole("radio", { name: /티켓 없는 공연/ })).toBeDisabled();
  await expect(pageForm).toContainText("공개한 공연이에요. 저장하면 관객 화면에 바로 반영돼요.");
  await noSideScroll(page);

  // The home card takes the accent and the new state; publishing again through the API is refused.
  await page.goto(studio);
  const card = page.getByRole("listitem").filter({ hasText: "여름 정기공연" });
  await expect(card).toHaveClass(/tone-pink/);
  await expect(card).toContainText("공개");
  const again = await callApi("POST", `/studio/shows/${showId}/publish`, token);
  expect(again.status).toBe(409);
  expect(((await again.json()) as { code: string }).code).toBe("INVALID_SHOW_STATUS");
  await page.goto(previewUrl);
  await expect(page.getByRole("note")).toContainText("공개한 공연이라 관객도 이 페이지를 봐요.");
  // The location row shows venueLocation once it is set. STUDIO has no field for it yet (#133).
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
  await expect(page.locator(".program-content dt")).toHaveText(["장소", "위치", "일시", "참여 동아리"]);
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
  await page.goto(showUrl);
  await page.locator("summary#edit-info").click();
  await info.getByLabel("공연 종료 예정").fill(toLocalInput(pastEnd));
  await info.getByRole("button", { name: "저장", exact: true }).click();
  await expect(info.getByText("저장하면 공연이 바로 종료돼요.")).toBeVisible();
  const beforeConfirm = await callApi("GET", showPath, token);
  expect(await beforeConfirm.json()).toMatchObject({ endsAt: futureEnd, phase: "IN_PROGRESS" });
  await info.getByRole("button", { name: "공연 종료하고 저장" }).click();
  await expect(page.getByText("종료된 공연은 고칠 수 없어요.")).toBeVisible();
  const afterConfirm = await callApi("GET", showPath, token);
  expect(await afterConfirm.json()).toMatchObject({ phase: "ENDED" });
});
