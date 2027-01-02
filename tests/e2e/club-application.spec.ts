import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  alertWith,
  apiSession,
  callApi,
  expectMail,
  fileApplication,
  logIn,
  mailedCode,
  noSideScroll,
  registerClub,
  signUp,
  stageAdmin,
  studio,
  testCampus,
  uniqueSchoolEmail,
} from "./helpers";

// UC-30 end to end in the confirmed mockup (S092–S097, S113, S208, S179–S181): an account applies with a
// school email, a STAGE admin approves it from the ADMIN home and the applicant runs the club as its
// president; a rejection shows its reason and the applicant fixes it and files it again (R54). Needs a migrated database, the built
// API and Mailpit (docs/operations/README.md, e2e).

const hex = () => randomBytes(4).toString("hex");

test("UC-30: apply with a school email, a STAGE admin approves, and the applicant is the president", async ({ page, browser }) => {
  const applicant = await signUp("동아리 신청자", "applicant");
  const admin = await stageAdmin();
  const name = `E2E 신청 ${hex()}`;
  const slug = `e2e-${hex()}`;
  const schoolEmail = uniqueSchoolEmail("school");
  // A club registered by someone else holds a slug the applicant will try first.
  const taken = `e2e-${hex()}`;
  await registerClub(await signUp("다른 대표", "other"), admin.token, { name: `E2E 기존 ${hex()}`, slug: taken });
  const campusId = await testCampus(admin.token);

  await logIn(page, applicant);
  await expect(page.getByText("아직 가입한 동아리가 없어요.", { exact: false })).toBeVisible();
  // D14: only a STAGE admin sees the way to /admin, and anyone else finds no such page.
  await expect(page.getByRole("link", { name: "STAGE 관리 열기" })).toHaveCount(0);
  expect((await page.goto(`${studio}/admin`))?.status()).toBe(404);
  expect((await page.goto(`${studio}/admin/club-applications`))?.status()).toBe(404);
  // 동아리 추가 (S109) offers joining by link or applying for a new club.
  await page.goto(studio);
  await page.getByRole("link", { name: "동아리 추가" }).click();
  await expect(page).toHaveURL(`${studio}/clubs/add`);
  await expect(page.getByRole("heading", { name: "어떻게 시작하시겠습니까?" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^기존 동아리 가입/ })).toHaveAttribute("href", "/join");
  await noSideScroll(page);
  await page.getByRole("link", { name: /^새 동아리 등록/ }).click();

  // Step 2 comes first on screen: the school email is checked before the form (S092, S093).
  await expect(page.getByRole("heading", { name: "동아리 등록 신청" })).toBeVisible();
  await expect(page.getByText("학교 목록에 있는 학교의 메일만 사용할 수 있습니다.")).toBeVisible();
  // R61: an address of no school in the list is refused, even one ending in .ac.kr.
  await page.getByLabel("학교 메일").fill(`e2e-${hex()}@not-listed.ac.kr`);
  await page.getByRole("button", { name: "인증 코드 받기" }).click();
  await expect(alertWith(page, "학교 목록에서 이 메일의 학교를 찾지 못했습니다.")).toBeVisible();
  await page.getByLabel("학교 메일").fill(schoolEmail);
  await page.getByRole("button", { name: "인증 코드 받기" }).click();
  await expect(page.getByRole("heading", { name: "인증 코드 입력" })).toBeVisible();
  await page.getByLabel("인증 코드").fill(await mailedCode(schoolEmail));
  await page.getByRole("button", { name: "인증 코드 확인" }).click();

  // Step 1 (S094). The genre starts at 힙합 (D34). Capitals are taken as the same lowercase slug. The
  // school is the campus the email fits, chosen already when there is one (D56).
  await expect(page.getByRole("heading", { name: "신청 내용" })).toBeVisible();
  await expect(page.getByText(`${schoolEmail} 인증 완료`)).toBeVisible();
  const genre = page.getByLabel("장르");
  await expect(genre.locator("option")).toHaveText(["힙합", "밴드", "댄스", "클래식", "연극", "뮤지컬", "보컬·합창", "전통예술"]);
  await expect(genre).toHaveValue("HIP_HOP");
  await page.getByLabel("동아리 이름").fill(name);
  await genre.selectOption({ label: "밴드" });
  await page.getByLabel("동아리 주소").fill(taken);
  await page.getByLabel("소개 (선택)").fill("e2e로 신청한 동아리");
  const school = page.getByRole("combobox", { name: "학교", exact: true });
  await expect(school.locator("option:not([disabled])")).toHaveText(["스테이지대학교"]);
  await expect(school).toHaveValue(campusId);
  await page.getByLabel("홈페이지 주소").fill("https://stage-e2e.example.com");
  await page.getByLabel("인스타그램 주소").fill("https://instagram.com/stage_e2e");
  await page.getByLabel("신청 메모").fill("회장, 2027년 1학기");
  await noSideScroll(page);
  // R43: a slug in use is refused, and what was typed stays.
  await page.getByRole("button", { name: "등록 신청" }).click();
  await expect(alertWith(page, "이미 사용 중인 동아리 주소입니다.")).toBeVisible();
  await expect(page.getByLabel("동아리 이름")).toHaveValue(name);
  await expect(genre).toHaveValue("BAND");
  await page.getByLabel("동아리 주소").fill(slug.toUpperCase());
  await page.getByRole("button", { name: "등록 신청" }).click();

  // S095, then S113: R42, the pending application takes the place of the form.
  await expect(page.getByRole("heading", { name: "신청을 접수했습니다" })).toBeVisible();
  await expect(page.getByText(`${name} · 검토 중`)).toBeVisible();
  await page.getByRole("link", { name: "신청 현황 보기" }).click();
  await expect(page.getByRole("heading", { name: "등록 신청 현황", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name, level: 2 })).toBeVisible();
  await expect(page.getByRole("definition").first()).toHaveText("검토 중");
  await expect(page.getByRole("definition").last()).toHaveText(applicant.name);
  await expect(page.getByLabel("학교 메일")).toHaveCount(0);
  await noSideScroll(page);

  // Step 3: the admin opens it from the ADMIN home (S208) and the pending list (S179), then checks the
  // school email and the links on the review (S180).
  const adminContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const adminPage = await adminContext.newPage();
  await logIn(adminPage, admin.account);
  await adminPage.getByRole("link", { name: "STAGE 관리 열기" }).click();
  await expect(adminPage.getByRole("heading", { name: "관리자 홈", level: 1 })).toBeVisible();
  await expect(adminPage.getByRole("heading", { name: "STAGE ADMIN", level: 2 })).toBeVisible();
  await noSideScroll(adminPage);
  await adminPage.getByRole("link", { name: /^동아리 등록 신청/ }).click();
  await expect(adminPage.getByRole("heading", { name: "동아리 등록 신청", level: 2 })).toBeVisible();
  await expect(adminPage.getByRole("link", { name: /^대기 \d+$/ })).toHaveAttribute("aria-current", "page");
  const pending = adminPage.locator(".a-applications");
  await expect(pending.getByRole("link", { name })).toContainText(`스테이지대학교 · ${applicant.name}`);
  await noSideScroll(adminPage);
  await pending.getByRole("link", { name }).click();
  await expect(adminPage).toHaveURL(/\/admin\/club-applications\/[0-9a-f-]+$/);
  await expect(adminPage.getByRole("heading", { name: "등록 신청 검토", level: 1 })).toBeVisible();
  await expect(adminPage.getByRole("heading", { name, level: 2 })).toBeVisible();
  await expect(adminPage.locator(".a-pill")).toHaveText("대기");
  await expect(adminPage.locator(".a-sub").first()).toHaveText(`${applicant.name} · ${applicant.email}`);
  const facts = adminPage.locator("dl.a-kvs");
  await expect(facts).toContainText(schoolEmail);
  await expect(facts).toContainText(slug);
  // 정할 것 26: the genre stays once approved, so the admin sees it with the rest.
  await expect(facts).toContainText("밴드");
  await expect(facts).toContainText("회장, 2027년 1학기");
  // Guard against unreadable text (#91), including a light box reappearing behind the text.
  const colors = await facts.locator("dd").first().evaluate((value) => {
    let surface: Element = value;
    while (surface.parentElement && getComputedStyle(surface).backgroundColor === "rgba(0, 0, 0, 0)") {
      surface = surface.parentElement;
    }
    return [getComputedStyle(value).color, getComputedStyle(surface).backgroundColor];
  });
  expect(colors).toEqual(["rgb(251, 246, 239)", "rgb(21, 18, 12)"]);
  const link = adminPage.getByRole("link", { name: "instagram.com/stage_e2e" });
  await expect(link).toHaveAttribute("href", "https://instagram.com/stage_e2e");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  await noSideScroll(adminPage);

  // Step 4: the review says what approving does, and 승인 확정 makes the club with the applicant as its
  // president at once.
  await expect(adminPage.getByText(`${applicant.name}님이 대표가 됩니다. 승인 후에는 되돌릴 수 없습니다.`, { exact: false })).toBeVisible();
  await adminPage.getByRole("button", { name: "승인 확정" }).click();
  await expect(adminPage.getByRole("status")).toContainText(`${applicant.name}님이 대표가 됐고, 결과 메일을 보냅니다.`);
  await expect(adminPage.locator(".a-pill")).toHaveText("승인");
  await expect(adminPage.getByRole("button", { name: "승인 확정" })).toHaveCount(0);
  await expect(adminPage.locator("dl.a-kvs").last()).toContainText(admin.account.name);
  await adminPage.getByRole("link", { name: "신청 목록으로" }).click();
  await expect(adminPage.locator(".a-applications").getByRole("link", { name })).toHaveCount(0);
  await adminPage.getByRole("link", { name: /^승인 \d+$/ }).click();
  await expect(adminPage.locator(".a-applications").getByRole("link", { name })).toBeVisible();

  // D56: the club takes the application's campus, so the admin finds it linked already (S184).
  const club = adminPage.getByRole("region", { name: /등록된 동아리/ }).getByRole("link", { name });
  await expect(club).toContainText(`대표 ${applicant.name} · /${slug}`);
  await club.click();
  await expect(adminPage.getByRole("heading", { name: "학교와 동아리 연결", level: 2 })).toBeVisible();
  await expect(adminPage.getByRole("combobox", { name: "학교", exact: true })).toHaveValue(campusId);
  await noSideScroll(adminPage);
  await adminContext.close();

  // R35, R44: the result goes to the account email, the application page shows the approval (S097), and
  // the applicant now runs the club.
  await expectMail(applicant.email, "[STAGE] 동아리 등록 신청이 승인되었습니다");
  await page.goto(`${studio}/clubs/apply`);
  await expect(page.getByRole("heading", { name: `${name} 등록 완료` })).toBeVisible();
  await expect(page.getByText("첫 대표로 등록됐습니다.")).toBeVisible();
  await page.getByRole("link", { name: "동아리 관리" }).click();
  await expect(page).toHaveURL(/\/clubs\/[0-9a-f-]+$/);
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "공연 만들기" })).toBeVisible();
});

test("UC-30: a rejection shows its reason, and the applicant fixes the links and applies again", async ({ page, browser }) => {
  const applicant = await signUp("다시 신청한 사람", "again");
  const admin = await stageAdmin();
  const name = `E2E 반려 ${hex()}`;
  const token = await apiSession(applicant);
  const applicationId = await fileApplication(token, { name, slug: `e2e-${hex()}` });

  // Step 5: the admin rejects with a reason.
  const adminContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const adminPage = await adminContext.newPage();
  await logIn(adminPage, admin.account);
  await adminPage.goto(`${studio}/admin/club-applications/${applicationId}`);
  await adminPage.getByRole("link", { name: "반려하기" }).click();
  await expect(adminPage.getByRole("heading", { name: "동아리 반려", level: 1 })).toBeVisible();
  await expect(adminPage.getByRole("heading", { name: "반려 사유", level: 2 })).toBeVisible();
  await expect(adminPage.getByText(`${name} · ${applicant.name}`)).toBeVisible();
  await noSideScroll(adminPage);
  await adminPage.getByLabel("신청자에게 보낼 내용").fill("공식 계정에서 회장 직책을 확인할 수 없어요.");
  await adminPage.getByRole("button", { name: "반려 확정" }).click();
  await expect(adminPage.getByRole("status")).toHaveText("반려했습니다. 신청자에게 사유를 담은 결과 메일을 보냅니다.");
  await expect(adminPage.locator(".a-pill")).toHaveText("반려");
  await expect(adminPage.locator("dl.a-kvs").last()).toContainText("공식 계정에서 회장 직책을 확인할 수 없어요.");
  // A decided application has no way to reject it again.
  await adminPage.goto(`${studio}/admin/club-applications/${applicationId}/reject`);
  await expect(adminPage).toHaveURL(new RegExp(`/admin/club-applications/${applicationId}$`));
  await adminContext.close();

  await expectMail(applicant.email, "[STAGE] 동아리 등록 신청이 반려되었습니다");
  await logIn(page, applicant);
  await page.goto(`${studio}/clubs/apply`);

  // S096: the reason, and the links of the rejected application to fix.
  await expect(page.getByRole("heading", { name: "반려된 신청", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "신청 내용을 수정해 주세요" })).toBeVisible();
  await expect(page.getByText(`${name} · 스테이지대학교`)).toBeVisible();
  await expect(page.getByText("공식 계정에서 회장 직책을 확인할 수 없어요.")).toBeVisible();
  await expect(page.getByLabel("홈페이지 주소")).toHaveValue("https://stage-e2e.example.com");
  await expect(page.getByLabel("인스타그램 주소")).toHaveValue("https://instagram.com/stage_e2e");
  await noSideScroll(page);
  await page.getByLabel("인스타그램 주소").fill("https://instagram.com/stage_e2e_official");
  await page.getByLabel("회장 소개 게시물").fill("https://instagram.com/p/stage-e2e-president");
  await page.getByRole("button", { name: "다시 신청" }).click();
  await expect(page.getByRole("heading", { name: "신청을 접수했습니다" })).toBeVisible();
  await page.getByRole("link", { name: "신청 현황 보기" }).click();
  await expect(page.getByRole("definition").first()).toHaveText("검토 중");

  // R54: a new pending application based on the rejected one, with the school email verified for it
  // (정할 것 10) and the rest carried over. The rejected one stays with its reason.
  const listed = await callApi("GET", "/studio/club-applications", token);
  expect(listed.status).toBe(200);
  const [again, rejected] = (await listed.json()) as {
    applicationId: string;
    previousApplicationId: string | null;
    status: string;
    name: string;
    schoolEmail: string;
    instagramUrl: string;
    presidentPostLink: string | null;
    rejectReason: string | null;
  }[];
  expect(again).toMatchObject({
    status: "PENDING",
    previousApplicationId: applicationId,
    name,
    schoolEmail: rejected.schoolEmail,
    instagramUrl: "https://instagram.com/stage_e2e_official",
    presidentPostLink: "https://instagram.com/p/stage-e2e-president",
  });
  expect(rejected).toMatchObject({ applicationId, status: "REJECTED", rejectReason: "공식 계정에서 회장 직책을 확인할 수 없어요." });

  // S180: the admin reviews the new application with the president's post, and opens the rejected one
  // it came from.
  const reviewContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const reviewPage = await reviewContext.newPage();
  await logIn(reviewPage, admin.account);
  await reviewPage.goto(`${studio}/admin/club-applications/${again.applicationId}`);
  await expect(reviewPage.locator(".a-pill")).toHaveText("대기");
  const post = reviewPage.getByRole("link", { name: "instagram.com/p/stage-e2e-president" });
  await expect(post).toHaveAttribute("href", "https://instagram.com/p/stage-e2e-president");
  await reviewPage.getByRole("link", { name: "반려된 신청 보기" }).click();
  await expect(reviewPage).toHaveURL(new RegExp(`/admin/club-applications/${applicationId}$`));
  await expect(reviewPage.locator(".a-pill")).toHaveText("반려");
  await reviewContext.close();
});
