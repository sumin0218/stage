import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

// UC-01 end to end: the API, the notification worker, Mailpit and the studio.
// Needs a migrated database and Mailpit (docs/operations/README.md, e2e).
const studio = "http://127.0.0.1:3001";
const mailpit = process.env.MAILPIT_URL ?? "http://127.0.0.1:8025";

interface MailpitSearch {
  messages?: { Subject: string }[];
}

// The worker sends the mail after the request commits, so wait for it to arrive.
async function mailedCode(email: string): Promise<string> {
  let code = "";
  await expect
    .poll(
      async () => {
        const response = await fetch(`${mailpit}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
        const found = (await response.json()) as MailpitSearch;
        code = /인증 코드 (\d{6})/.exec(found.messages?.[0]?.Subject ?? "")?.[1] ?? "";
        return code;
      },
      { timeout: 30_000, message: `verification mail for ${email}` },
    )
    .toMatch(/^\d{6}$/);
  return code;
}

// Next.js adds its own role=alert route announcer, so look for the form's message by its text.
const alertWith = (page: Page, text: string) => page.getByRole("alert").filter({ hasText: text });

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test("UC-01: make an account with a mailed code, log out and log back in", async ({ page, context }) => {
  const email = `e2e-${randomBytes(5).toString("hex")}@example.com`;
  const password = "stage-e2e-password";

  await page.goto(studio);
  await page.getByRole("link", { name: "계정 만들기" }).click();
  await expect(page.getByRole("heading", { name: "계정 만들기" })).toBeVisible();
  await noSideScroll(page);

  await page.getByLabel("이메일").fill(email.toUpperCase());
  await page.getByRole("button", { name: "인증 코드 받기" }).click();
  await expect(page.getByText(`${email}(으)로 보낸`)).toBeVisible();
  const code = await mailedCode(email);

  await page.getByLabel("인증 코드").fill(code === "000000" ? "111111" : "000000");
  await page.getByRole("button", { name: "확인", exact: true }).click();
  await expect(alertWith(page, "인증 코드가 맞지 않아요. 4번 더 입력할 수 있어요.")).toBeVisible();
  await page.getByLabel("인증 코드").fill(code);
  await page.getByRole("button", { name: "확인", exact: true }).click();

  await expect(page.getByText(`${email} 인증을 마쳤어요.`)).toBeVisible();
  await page.getByLabel("이름").fill("스테이지 운영진");
  await page.getByLabel("비밀번호", { exact: true }).fill(password);
  await page.getByLabel("비밀번호 확인").fill(password);
  await page.getByRole("button", { name: "계정 만들기" }).click();

  await expect(page.getByRole("heading", { name: "공연 스튜디오" })).toBeVisible();
  await expect(page.getByText("스테이지 운영진님, 반가워요.")).toBeVisible();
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
  await page.getByRole("link", { name: "계정 만들기" }).click();
  await page.getByLabel("이메일").fill(email);
  await page.getByRole("button", { name: "인증 코드 받기" }).click();
  await expect(alertWith(page, "이미 계정이 있는 이메일이에요.")).toBeVisible();
  await page.getByRole("link", { name: "로그인하러 가기" }).click();
  // The sign-up page has an email field too, so wait for the login page before typing.
  await expect(page.getByRole("heading", { name: "로그인" })).toBeVisible();

  await page.getByLabel("이메일").fill(email);
  await page.getByLabel("비밀번호").fill("not-the-password");
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(alertWith(page, "이메일이나 비밀번호가 맞지 않아요.")).toBeVisible();
  await expect(page.getByLabel("이메일")).toHaveValue(email);

  await page.getByLabel("비밀번호").fill(password);
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page.getByText("스테이지 운영진님, 반가워요.")).toBeVisible();
});
