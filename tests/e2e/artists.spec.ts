import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { apiSession, callApi, logIn, noSideScroll, registerClub, signUp, stageAdmin, studio } from "./helpers";

test.use({ actionTimeout: 12_000 });

test("UC-03: search, browse and manage a 60-artist directory", async ({ page }) => {
  test.setTimeout(120_000);
  const admin = await stageAdmin();
  const owner = await signUp("정다온", "artist-owner");
  const member = await signUp("김하늘", "artist-member");
  const clubId = await registerClub(owner, admin.token, { name: "랩인", slug: `artist-${randomBytes(4).toString("hex")}` });
  const token = await apiSession(owner);
  const clubPath = `/studio/clubs/${clubId}`;
  const roster = `${clubPath}/artists`;
  const memberResult = await callApi("POST", `${clubPath}/members`, token, { email: member.email });
  expect(memberResult.status).toBe(201);
  const { accountId } = await memberResult.json() as { accountId: string };
  const show = await callApi("POST", `${clubPath}/shows`, token, {
    slug: "spring-frequency", name: "Spring Frequency", ticketingMode: "FREE_GENERAL_ADMISSION",
  });
  expect(show.status).toBe(201);
  const { showId } = await show.json() as { showId: string };

  const fixtures = Array.from({ length: 59 }, (_, index) => {
    const serial = String(index + 1).padStart(2, "0");
    return { name: index === 0 ? "DJ SO" : `아티스트 ${serial}`, slug: `fixture-${serial}`, ...(index === 0 ? { bio: "동아리 내부 소개" } : {}) };
  });
  for (let start = 0; start < fixtures.length; start += 8) {
    const created = await Promise.all(fixtures.slice(start, start + 8).map((artist) => callApi("POST", roster, token, artist)));
    for (const response of created) expect(response.status).toBe(201);
  }
  const linked = await callApi("POST", roster, token, { name: "하늘 트리오", slug: "haneul-trio", accountId });
  expect(linked.status).toBe(201);

  await logIn(page, owner);
  // The artist directory opened from a show comes back to its 참여자 tab.
  await page.goto(`${studio}/clubs/${clubId}/artists?show=${showId}`);
  const list = page.locator(".artist-grid");
  const count = page.locator(".artist-range");
  await expect(page.getByRole("heading", { name: "아티스트 목록 60개" })).toBeVisible();

  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(list.getByRole("listitem")).toHaveCount(10);
    const columns = await list.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length);
    expect(columns).toBe(width === 390 ? 1 : 2);
    await noSideScroll(page);
    if (process.env.STAGE_ARTIST_VISUAL_DIR) {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${process.env.STAGE_ARTIST_VISUAL_DIR}/implemented-${width}.png`, fullPage: true });
    }
  }
  await expect(count).toHaveText("총 60개 중 1–10번째");
  for (let index = 2; index <= 6; index++) {
    await page.getByRole("button", { name: "다음", exact: true }).click();
    await expect(page.getByText(`${index} / 6 페이지`)).toBeVisible();
  }
  await expect(count).toHaveText("총 60개 중 51–60번째");
  await expect(page.getByRole("button", { name: "다음", exact: true })).toBeDisabled();
  await list.getByRole("link").last().click();
  await page.getByRole("link", { name: "뒤로", exact: true }).click();
  await expect(page).toHaveURL(/page=6/);
  await expect(count).toHaveText("총 60개 중 51–60번째");

  const search = page.getByRole("searchbox", { name: "아티스트 이름 검색" });
  const filter = page.getByLabel("계정 연결 필터");
  await search.fill(" dj so ");
  await expect(list.getByRole("link")).toHaveCount(1);
  await expect(list).toContainText("DJ SO");
  await search.fill("김하늘");
  await expect(list).toContainText("하늘 트리오");
  await filter.selectOption("guest");
  await expect(count).toHaveText("검색 결과 0개");
  await expect(page.getByText("조건에 맞는 아티스트가 없어요.")).toBeVisible();
  await filter.selectOption("linked");
  await list.getByRole("link", { name: /하늘 트리오/ }).click();
  await expect(page.getByText("연결된 부원이 소개와 공개 동의를 관리해요.")).toBeVisible();
  await expect(page.getByLabel("소개", { exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "뒤로", exact: true }).click();
  await expect(search).toHaveValue("김하늘");
  await expect(filter).toHaveValue("linked");

  await search.clear();
  await filter.selectOption("");
  await expect(count).toHaveText("총 60개 중 1–10번째");
  await page.getByRole("link", { name: "아티스트 등록" }).click();
  await expect(page.getByRole("heading", { name: "아티스트 등록", level: 1 })).toBeVisible();
  await page.getByLabel("아티스트 이름", { exact: true }).fill("새 게스트");
  await page.getByLabel("주소 이름").fill("new-guest");
  await page.getByLabel("소개", { exact: true }).fill("공연에 초대한 게스트입니다.");
  await page.getByRole("button", { name: "등록", exact: true }).click();
  await expect(page.getByRole("heading", { name: "아티스트 목록 61개" })).toBeVisible();
  await search.fill("새 게스트");
  await list.getByRole("link", { name: /새 게스트/ }).click();
  await page.getByRole("link", { name: "삭제", exact: true }).click();
  await page.getByRole("button", { name: "삭제 확정" }).click();
  await expect(page.getByRole("heading", { name: "아티스트 목록 60개" })).toBeVisible();

  const { artistId } = await linked.json() as { artistId: string };
  const cue = await callApi("PUT", `/studio/shows/${showId}/cue-sheet`, token, {
    cueSheetVersion: 0, segments: [{
      title: "오프닝", artistIds: [artistId], expectedDuration: 300, changeoverDuration: 0, performerReady: true,
    }],
  });
  expect(cue.status).toBe(200);
  await search.fill("하늘 트리오");
  await list.getByRole("link", { name: /하늘 트리오/ }).click();
  await page.getByRole("link", { name: "삭제", exact: true }).click();
  await page.getByRole("button", { name: "삭제 확정" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "공연 기록이 남아 있는 아티스트는 삭제할 수 없어요." })).toBeVisible();

  await page.context().clearCookies();
  await logIn(page, member);
  await page.goto(`${studio}/clubs/${clubId}/artists?q=김하늘`);
  await expect(page.getByRole("link", { name: "아티스트 등록" })).toHaveCount(0);
  await list.getByRole("link", { name: /하늘 트리오/ }).click();
  await expect(page.getByRole("heading", { name: "하늘 트리오" })).toBeVisible();
  await expect(page.getByRole("button", { name: "변경 저장" })).toHaveCount(0);
  await page.goto(`${studio}/clubs/${clubId}/artists?q=DJ%20SO`);
  await list.getByRole("link", { name: /DJ SO/ }).click();
  await expect(page.getByText("동아리 내부 소개")).toBeVisible();
  await expect(page.getByRole("button", { name: "변경 저장" })).toHaveCount(0);
});
