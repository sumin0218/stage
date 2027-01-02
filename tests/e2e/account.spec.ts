import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { agree, alertWith, formatPhone, mailedCode, noSideScroll, studio, textedCode, uniquePhone } from "./helpers";

// UC-01 end to end: the API, the notification worker, Mailpit and the studio. Texts reach Mailpit too.
// Needs a migrated database and Mailpit (docs/operations/README.md, e2e).

test("UC-01: make an account with a mailed code, log out and log back in", async ({ page, context }) => {
  const email = `e2e-${randomBytes(5).toString("hex")}@example.com`;
  const password = "stage-e2e-password";

  await page.goto(studio);
  await page.getByRole("link", { name: "무료로 시작하기" }).click();
  await expect(page.getByRole("heading", { name: "계정 만들기" })).toBeVisible();
  await noSideScroll(page);

  // The button waits for the email and the three required agreements (S078).
  const send = page.getByRole("button", { name: "인증 코드 받기" });
  await page.getByLabel("이메일").fill(email.toUpperCase());
  await expect(send).toBeDisabled();
  await agree(page);
  await send.click();
  await expect(page.getByText(`${email}으로 보낸`, { exact: false })).toBeVisible();
  const code = await mailedCode(email);
  await expect(page.getByLabel("인증 코드")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");

  await page.getByLabel("인증 코드").fill(code === "000000" ? "111111" : "000000");
  await page.getByRole("button", { name: "인증 코드 확인" }).click();
  await expect(alertWith(page, "인증 코드가 맞지 않습니다. 4번 더 입력할 수 있습니다.")).toBeVisible();
  await page.getByLabel("인증 코드").fill(code);
  await page.getByRole("button", { name: "인증 코드 확인" }).click();

  await expect(page.getByText("이메일 인증이 완료됐습니다.")).toBeVisible();
  await page.getByLabel("본명").fill("스테이지 운영진");

  // The phone is confirmed with a texted code before the account is made (D49). The e2e API mails
  // each text to Mailpit.
  const phone = uniquePhone();
  await page.getByRole("button", { name: "인증", exact: true }).click();
  await expect(alertWith(page, "휴대전화 번호를 010-1234-5678처럼 입력해 주세요.")).toBeVisible();
  await expect(page.getByLabel("휴대전화 번호")).toBeFocused();
  await page.getByLabel("휴대전화 번호").fill(formatPhone(phone));
  await page.getByRole("button", { name: "인증", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: `${formatPhone(phone)}로 인증번호를 보냈습니다.` })).toBeVisible();
  await expect(page.getByLabel("인증번호")).toBeFocused();
  await page.getByRole("button", { name: "확인", exact: true }).click();
  await expect(alertWith(page, "인증번호 6자리를 입력해 주세요.")).toBeVisible();
  const texted = await textedCode(phone);
  await page.getByLabel("인증번호").fill(texted === "000000" ? "111111" : "000000");
  await page.getByRole("button", { name: "확인", exact: true }).click();
  await expect(alertWith(page, "인증번호가 맞지 않습니다. 4번 더 입력할 수 있습니다.")).toBeVisible();
  await page.getByLabel("인증번호").fill(texted);
  await page.getByRole("button", { name: "확인", exact: true }).click();
  await expect(page.getByText("인증한 번호입니다")).toBeVisible();
  await expect(page.getByLabel("휴대전화 번호")).toHaveAttribute("readonly", "");
  await expect(page.getByRole("button", { name: "변경" })).toBeVisible();

  // Under 14 is said at once (R51); the API checks again.
  await page.getByLabel("생년월일").fill("2020-01-01");
  await expect(alertWith(page, "만 14세 이상만 가입할 수 있습니다.")).toBeVisible();
  await page.getByLabel("생년월일").fill("2000-03-02");
  await expect(alertWith(page, "만 14세 이상만 가입할 수 있습니다.")).toHaveCount(0);

  // The school comes from the seeded list (R61), then its departments (R63) and the admission year.
  await page.getByRole("button", { name: "학교·학과·학번 선택" }).click();
  const chooser = page.getByRole("dialog", { name: "학교 및 학과 선택" });
  await chooser.getByLabel("학교 검색").fill("경희대학교 서울");
  await chooser.getByRole("button", { name: "경희대학교 서울캠퍼스" }).click();
  await expect(chooser.getByRole("button", { name: "경희대학교 서울캠퍼스" })).toHaveAttribute("aria-pressed", "true");
  await expect(chooser.getByRole("button", { name: "확인" })).toBeDisabled();
  const department = (await chooser.getByLabel("학과").locator("option").nth(1).textContent())!;
  await chooser.getByLabel("학과").selectOption(department);
  await chooser.getByLabel("학번 (입학연도)").selectOption("2024");
  await chooser.getByRole("button", { name: "확인" }).click();
  await expect(page.getByRole("button", { name: `경희대학교 서울캠퍼스 · ${department} · 24학번` })).toBeVisible();
  await noSideScroll(page);

  await page.getByLabel("비밀번호", { exact: true }).fill(password);
  await page.getByLabel("비밀번호 확인").fill(password);
  await page.getByRole("button", { name: "가입 완료" }).click();

  await expect(page.getByRole("heading", { name: "공연 스튜디오" })).toBeVisible();
  await expect(page.getByText("스테이지 운영진님, 반가워요!")).toBeVisible();
  await expect(page.getByText("역할을 받은 공연이 없어요.", { exact: false })).toBeVisible();
  await noSideScroll(page);

  // The session token stays in an httpOnly cookie that page scripts cannot read.
  const session = (await context.cookies(studio)).find((cookie) => cookie.name === "stage_session");
  expect(session?.httpOnly).toBe(true);
  expect(session?.sameSite).toBe("Lax");
  expect(await page.evaluate(() => document.cookie)).not.toContain("stage_session");

  await page.getByRole("button", { name: "로그아웃" }).click();
  await expect(page.getByRole("link", { name: "로그인" })).toBeVisible();
  expect((await context.cookies(studio)).some((cookie) => cookie.name === "stage_session")).toBe(false);

  // An email that has an account is sent to login.
  await page.getByRole("link", { name: "무료로 시작하기" }).click();
  await page.getByLabel("이메일").fill(email);
  await agree(page);
  await page.getByRole("button", { name: "인증 코드 받기" }).click();
  await expect(alertWith(page, "이미 계정이 있는 이메일입니다.")).toBeVisible();
  // The answer keeps the email and the agreements.
  await expect(page.getByLabel("이메일")).toHaveValue(email);
  await expect(page.getByRole("checkbox", { name: "[필수] 만 14세 이상입니다" })).toBeChecked();
  await page.getByRole("link", { name: "로그인하러 가기" }).click();
  // The sign-up page has an email field too, so wait for the login page before typing.
  await expect(page.getByRole("heading", { name: "로그인" })).toBeVisible();

  await page.getByLabel("이메일").fill(email);
  await page.getByLabel("비밀번호").fill("not-the-password");
  await page.getByRole("button", { name: "로그인", exact: true }).click();
  await expect(alertWith(page, "이메일이나 비밀번호가 맞지 않습니다.")).toBeVisible();
  await expect(page.getByLabel("이메일")).toHaveValue(email);

  await page.getByLabel("비밀번호").fill(password);
  await page.getByRole("button", { name: "로그인", exact: true }).click();
  await expect(page.getByText("스테이지 운영진님, 반가워요!")).toBeVisible();
});
