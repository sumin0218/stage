import { randomBytes } from "node:crypto";
import { expect, type Page } from "@playwright/test";

// Shared by the e2e specs. They need a migrated database and Mailpit (docs/operations/README.md, e2e).
export const studio = "http://127.0.0.1:3001";
const api = "http://127.0.0.1:8080";
const mailpit = process.env.MAILPIT_URL ?? "http://127.0.0.1:8025";

export const password = "stage-e2e-password";
export const uniqueEmail = (label: string) => `e2e-${label}-${randomBytes(5).toString("hex")}@example.com`;

interface MailpitSearch {
  messages?: { Subject: string }[];
}

// The worker sends the mail after the request commits, so wait for it to arrive.
export async function mailedCode(email: string): Promise<string> {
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

export interface Account {
  email: string;
  name: string;
}

async function post(path: string, body: object) {
  return fetch(`${api}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

// Makes an account through the API, with the code from the mail. The sign-up screens are UC-01's spec.
export async function signUp(name: string, label = "staff"): Promise<Account> {
  const email = uniqueEmail(label);
  const started = await post("/studio/email-verifications", { email });
  expect(started.status).toBe(202);
  const { verificationId } = (await started.json()) as { verificationId: string };
  const confirmed = await post(`/studio/email-verifications/${verificationId}/confirm`, {
    verificationCode: await mailedCode(email),
  });
  expect(confirmed.status).toBe(200);
  const { verificationToken } = (await confirmed.json()) as { verificationToken: string };
  const created = await post("/studio/accounts", { verificationToken, name, password });
  expect(created.status).toBe(201);
  return { email, name };
}

// A session of the account's own, for calling the API directly the way the studio server does.
export async function apiSession(account: Account): Promise<string> {
  const response = await post("/studio/sessions", { email: account.email, password });
  expect(response.status).toBe(201);
  return ((await response.json()) as { sessionToken: string }).sessionToken;
}

export function callApi(method: "GET" | "POST" | "PATCH", path: string, token: string, body?: object) {
  return fetch(`${api}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
}

export async function logIn(page: Page, account: Account) {
  await page.goto(`${studio}/login`);
  await expect(page.getByRole("heading", { name: "로그인" })).toBeVisible();
  await page.getByLabel("이메일").fill(account.email);
  await page.getByLabel("비밀번호").fill(password);
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page.getByText(`${account.name}님, 반가워요!`)).toBeVisible();
}

// Next.js adds its own role=alert route announcer, so look for the form's message by its text.
export const alertWith = (page: Page, text: string) => page.getByRole("alert").filter({ hasText: text });

export async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}
