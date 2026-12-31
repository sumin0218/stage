import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  alertWith,
  apiSession,
  expectMail,
  fileApplication,
  logIn,
  mailedCode,
  noSideScroll,
  registerClub,
  signUp,
  stageAdmin,
  studio,
  uniqueSchoolEmail,
} from "./helpers";

// UC-30 end to end: an account applies with a school email, a STAGE admin approves it on /admin and the
// applicant runs the club as its president; a rejection shows its reason and the applicant applies
// again. Needs a migrated database, the built API and Mailpit (docs/operations/README.md, e2e).

const hex = () => randomBytes(4).toString("hex");

test("UC-30: apply with a school email, a STAGE admin approves, and the applicant is the president", async ({ page, browser }) => {
  const applicant = await signUp("동아리 신청자", "applicant");
  const admin = await stageAdmin();
  const name = `E2E 신청 ${hex()}`;
  const slug = `e2e-${hex()}`;
  const schoolEmail = uniqueSchoolEmail("school");

  await logIn(page, applicant);
  await expect(page.getByText("아직 가입한 동아리가 없어요.", { exact: false })).toBeVisible();
  // D14: only a STAGE admin sees the way to /admin, and anyone else finds no such page.
  await expect(page.getByRole("link", { name: "STAGE 관리 열기" })).toHaveCount(0);
  expect((await page.goto(`${studio}/admin`))?.status()).toBe(404);
  await page.goto(studio);
  await page.getByRole("link", { name: "동아리 등록 신청" }).click();

  // Step 2 comes first on screen: the school email is checked before the form.
  await expect(page.getByRole("heading", { name: "동아리 등록 신청" })).toBeVisible();
  await page.getByLabel("학교 메일").fill(`e2e-${hex()}@gmail.com`);
  await page.getByRole("button", { name: "인증 코드 받기" }).click();
  await expect(alertWith(page, "학교에서 받은 메일 주소만 쓸 수 있어요.")).toBeVisible();
  await page.getByLabel("학교 메일").fill(schoolEmail);
  await page.getByRole("button", { name: "인증 코드 받기" }).click();
  await page.getByLabel("인증 코드").fill(await mailedCode(schoolEmail));
  await page.getByRole("button", { name: "인증 코드 확인" }).click();

  // Step 1. Capitals are taken as the same lowercase slug.
  await expect(page.getByRole("heading", { name: "신청 내용" })).toBeVisible();
  await page.getByLabel("동아리 이름").fill(name);
  await page.getByLabel("동아리 주소").fill(slug.toUpperCase());
  await page.getByLabel("소개 (선택)").fill("e2e로 신청한 동아리");
  await page.getByLabel("학교 이름").fill("스테이지대학교");
  await page.getByLabel("홈페이지 주소").fill("https://stage-e2e.example.com");
  await page.getByLabel("인스타그램 주소").fill("https://instagram.com/stage_e2e");
  await page.getByLabel("신청 메모").fill("회장, 2027년 1학기");
  await noSideScroll(page);
  await page.getByRole("button", { name: "등록 신청" }).click();

  // R42: the pending application takes the place of the form.
  await expect(page.getByRole("heading", { name: "신청을 받았어요" })).toBeVisible();
  await expect(page.locator("dl.facts")).toContainText(slug);
  await expect(page.locator("dl.facts")).toContainText(schoolEmail);
  await expect(page.getByLabel("학교 메일")).toHaveCount(0);

  // Step 3: the admin opens it from the pending list and checks the school email and the link.
  const adminContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const adminPage = await adminContext.newPage();
  await logIn(adminPage, admin.account);
  await adminPage.getByRole("link", { name: "STAGE 관리 열기" }).click();
  await expect(adminPage.getByRole("heading", { name: "STAGE 관리" })).toBeVisible();
  await adminPage.getByRole("link", { name }).click();
  // The list card has the same heading, so wait for the application page itself.
  await expect(adminPage).toHaveURL(/\/admin\/club-applications\/[0-9a-f-]+$/);
  await expect(adminPage.getByRole("heading", { name, level: 1 })).toBeVisible();
  const facts = adminPage.locator("dl.facts");
  await expect(facts).toContainText(schoolEmail);
  await expect(facts).toContainText("회장, 2027년 1학기");
  await expect(facts).toContainText(applicant.email);
  // Guard against unreadable text (#91), including a light box reappearing behind white text.
  const colors = await facts.locator("dd").first().evaluate((value) => {
    let surface: Element = value;
    while (surface.parentElement && getComputedStyle(surface).backgroundColor === "rgba(0, 0, 0, 0)") {
      surface = surface.parentElement;
    }
    return [getComputedStyle(value).color, getComputedStyle(surface).backgroundColor];
  });
  expect(colors).toEqual(["rgb(255, 255, 255)", "rgb(18, 18, 20)"]);
  const link = adminPage.getByRole("link", { name: "https://instagram.com/stage_e2e" });
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  await noSideScroll(adminPage);

  // Step 4: approving asks once more, then makes the club with the applicant as its president.
  await adminPage.getByRole("button", { name: "승인", exact: true }).click();
  await expect(adminPage.getByText("신청한 계정이 대표가 되고, 승인은 되돌릴 수 없어요.", { exact: false })).toBeVisible();
  await expect(adminPage.getByRole("button", { name: "승인하기" })).toBeFocused();
  await adminPage.getByRole("button", { name: "승인하기" }).click();
  await expect(adminPage.getByText("결정한 관리자")).toBeVisible();
  await expect(adminPage.getByRole("button", { name: "승인", exact: true })).toHaveCount(0);
  await expect(adminPage.locator("dl.facts").last()).toContainText(admin.account.name);
  await adminPage.getByRole("link", { name: "신청 목록으로" }).click();
  await expect(adminPage.getByRole("link", { name })).toHaveCount(0);
  await adminContext.close();

  // R35, R44: the result goes to the account email, and the applicant now runs the club.
  await expectMail(applicant.email, "[STAGE] 동아리 등록 신청이 승인되었습니다");
  await page.goto(studio);
  const card = page.getByRole("listitem").filter({ hasText: name });
  await expect(card.getByText("대표", { exact: true })).toBeVisible();
  await card.getByRole("link", { name }).click();
  await expect(page).toHaveURL(/\/clubs\/[0-9a-f-]+$/);
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "공연 만들기" })).toBeVisible();
});

test("UC-30: a rejection shows its reason, and the applicant applies again with a free slug", async ({ page, browser }) => {
  const applicant = await signUp("다시 신청한 사람", "again");
  const admin = await stageAdmin();
  const name = `E2E 반려 ${hex()}`;
  const applicationId = await fileApplication(await apiSession(applicant), { name, slug: `e2e-${hex()}` });
  // A club registered by someone else holds a slug the applicant will try.
  const taken = `e2e-${hex()}`;
  await registerClub(await signUp("다른 대표", "other"), admin.token, { name: `E2E 기존 ${hex()}`, slug: taken });

  // Step 5: the admin rejects with a reason.
  const adminContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const adminPage = await adminContext.newPage();
  await logIn(adminPage, admin.account);
  await adminPage.goto(`${studio}/admin/club-applications/${applicationId}`);
  await adminPage.getByRole("button", { name: "반려", exact: true }).click();
  await adminPage.getByLabel("반려 이유").fill("공식 계정에서 회장 직책을 확인할 수 없어요.");
  await adminPage.getByRole("button", { name: "반려하기" }).click();
  await expect(adminPage.locator("dl.facts").last()).toContainText("공식 계정에서 회장 직책을 확인할 수 없어요.");
  await adminContext.close();

  await expectMail(applicant.email, "[STAGE] 동아리 등록 신청이 반려되었습니다");
  await logIn(page, applicant);
  await page.goto(`${studio}/clubs/apply`);
  const past = page.getByRole("listitem").filter({ hasText: name });
  await expect(past.getByText("반려", { exact: true })).toBeVisible();
  await expect(past.getByText("반려 이유: 공식 계정에서 회장 직책을 확인할 수 없어요.")).toBeVisible();

  // The rejection freed the account, so the form is back. R43: a slug in use is refused.
  const schoolEmail = uniqueSchoolEmail("school");
  await page.getByLabel("학교 메일").fill(schoolEmail);
  await page.getByRole("button", { name: "인증 코드 받기" }).click();
  await page.getByLabel("인증 코드").fill(await mailedCode(schoolEmail));
  await page.getByRole("button", { name: "인증 코드 확인" }).click();
  await page.getByLabel("동아리 이름").fill(name);
  await page.getByLabel("동아리 주소").fill(taken);
  await page.getByLabel("학교 이름").fill("스테이지대학교");
  await page.getByLabel("홈페이지 주소").fill("https://stage-e2e.example.com");
  await page.getByLabel("인스타그램 주소").fill("https://instagram.com/stage_e2e");
  await page.getByLabel("신청 메모").fill("회장 직책이 보이는 게시물을 올렸어요.");
  await page.getByRole("button", { name: "등록 신청" }).click();
  await expect(alertWith(page, "이미 쓰이고 있는 동아리 주소예요.")).toBeVisible();
  await expect(page.getByLabel("동아리 이름")).toHaveValue(name);

  await page.getByLabel("동아리 주소").fill(`e2e-${hex()}`);
  await page.getByRole("button", { name: "등록 신청" }).click();
  await expect(page.getByRole("heading", { name: "신청을 받았어요" })).toBeVisible();
  await noSideScroll(page);
});
