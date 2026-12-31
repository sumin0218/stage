import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { agree, alertWith, mailedCode, noSideScroll, studio } from "./helpers";

// UC-01 end to end: the API, the notification worker, Mailpit and the studio.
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
