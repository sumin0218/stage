import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { expect, type Page } from "@playwright/test";

// Shared by the e2e specs. They need a migrated database and Mailpit (docs/operations/README.md, e2e).
export const studio = "http://127.0.0.1:3001";
const api = "http://127.0.0.1:8080";
const mailpit = process.env.MAILPIT_URL ?? "http://127.0.0.1:8025";

export const password = "stage-e2e-password";
export const uniqueEmail = (label: string) => `e2e-${label}-${randomBytes(5).toString("hex")}@example.com`;
// Mailpit takes mail for any domain, so a made-up school works as one once it is in the school list
// (UC-30, R61). Call testCampus before the school email check.
export const testSchool = { name: "스테이지대학교", emailDomain: "stage-test.ac.kr" };
export const uniqueSchoolEmail = (label: string) => `e2e-${label}-${randomBytes(5).toString("hex")}@${testSchool.emailDomain}`;
// The e2e API sends each text as a mail to <digits>@sms.stage.test (SMS_PROVIDER=mail, ADR 0018).
export const uniquePhone = () => `010${String(randomBytes(4).readUInt32BE() % 100_000_000).padStart(8, "0")}`;
export const formatPhone = (digits: string) => digits.replace(/^(\d{3})(\d{3,4})(\d{4})$/, "$1-$2-$3");
// A made-up client address for each text, so one address's 20 an hour (R65) does not stop a run. The
// API believes the header because the e2e config sets TRUST_PROXY to 127.0.0.1.
const someAddress = () => `10.${[...randomBytes(3)].join(".")}`;

interface MailpitSearch {
  messages?: { Subject: string }[];
}

async function subjectsTo(email: string): Promise<string[]> {
  const response = await fetch(`${mailpit}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
  const found = (await response.json()) as MailpitSearch;
  return (found.messages ?? []).map((message) => message.Subject);
}

// The worker sends the mail after the request commits, so wait for it to arrive.
export async function mailedCode(email: string): Promise<string> {
  let code = "";
  await expect
    .poll(
      async () => {
        code = /인증 코드 (\d{6})/.exec((await subjectsTo(email))[0] ?? "")?.[1] ?? "";
        return code;
      },
      { timeout: 30_000, message: `verification mail for ${email}` },
    )
    .toMatch(/^\d{6}$/);
  return code;
}

// The code texted to a phone, read from the mail the e2e API sends in its place.
export async function textedCode(phone: string): Promise<string> {
  let code = "";
  await expect
    .poll(
      async () => {
        code = /인증번호 (\d{6})/.exec((await subjectsTo(`${phone}@sms.stage.test`))[0] ?? "")?.[1] ?? "";
        return code;
      },
      { timeout: 30_000, message: `verification text for ${phone}` },
    )
    .toMatch(/^\d{6}$/);
  return code;
}

// Waits for a mail with this subject, such as the result of a club application.
export async function expectMail(email: string, subject: string) {
  await expect
    .poll(async () => (await subjectsTo(email)).includes(subject), { timeout: 30_000, message: `"${subject}" to ${email}` })
    .toBe(true);
}

export interface Account {
  email: string;
  name: string;
}

async function post(path: string, body: object, headers: Record<string, string> = {}) {
  return fetch(`${api}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

// Verifies a new number for the email token, with the texted code (D49). Returns the phone token.
async function verifiedPhone(verificationToken: string): Promise<string> {
  const phone = uniquePhone();
  const started = await post("/studio/phone-verifications", { phone, verificationToken }, { "x-forwarded-for": someAddress() });
  expect(started.status).toBe(202);
  const { verificationId } = (await started.json()) as { verificationId: string };
  const confirmed = await post(`/studio/phone-verifications/${verificationId}/confirm`, {
    verificationCode: await textedCode(phone),
  });
  expect(confirmed.status).toBe(200);
  return ((await confirmed.json()) as { verificationToken: string }).verificationToken;
}

// Makes an account through the API, with the code from the mail and a verified phone, so login goes
// straight home instead of to profile setup. phone: false makes one without a phone, as when texts
// could not be sent (보완 필요, ADR 0018). The sign-up screens are UC-01's spec.
export async function signUp(name: string, label = "staff", { phone = true } = {}): Promise<Account> {
  const email = uniqueEmail(label);
  const started = await post("/studio/email-verifications", { email });
  expect(started.status).toBe(202);
  const { verificationId } = (await started.json()) as { verificationId: string };
  const confirmed = await post(`/studio/email-verifications/${verificationId}/confirm`, {
    verificationCode: await mailedCode(email),
  });
  expect(confirmed.status).toBe(200);
  const { verificationToken } = (await confirmed.json()) as { verificationToken: string };
  const created = await post("/studio/accounts", {
    verificationToken,
    name,
    password,
    birthDate: "2000-01-01",
    ...(phone ? { phoneVerificationToken: await verifiedPhone(verificationToken) } : {}),
  });
  expect(created.status).toBe(201);
  return { email, name };
}

// A session of the account's own, for calling the API directly the way the studio server does.
export async function apiSession(account: Account): Promise<string> {
  const response = await post("/studio/sessions", { email: account.email, password });
  expect(response.status).toBe(201);
  return ((await response.json()) as { sessionToken: string }).sessionToken;
}

export function callApi(method: "GET" | "POST" | "PATCH" | "PUT", path: string, token: string, body?: object) {
  return fetch(`${api}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
}

// Makes the account a STAGE admin with the server command, the only way to name one (D14). The
// command reads DATABASE_URL from the shell or the root .env, like the API it runs beside.
export async function stageAdmin(name = "STAGE 관리자"): Promise<{ account: Account; token: string }> {
  const account = await signUp(name, "admin");
  const cli = resolve(__dirname, "../../apps/api/dist/cli/stage-admin.js");
  const output = execFileSync(process.execPath, [cli, "grant", account.email], { encoding: "utf8" });
  expect(output).toMatch(/is now a STAGE admin/);
  return { account, token: await apiSession(account) };
}

interface Campus {
  campusId: string;
  name: string;
}

async function testCampuses(token: string): Promise<Campus[]> {
  const response = await callApi("GET", `/studio/campuses?emailDomain=${testSchool.emailDomain}`, token);
  expect(response.status).toBe(200);
  return (await response.json()) as Campus[];
}

let testCampusId: Promise<string> | undefined;

// Adds the made-up school to the list through the admin screens' API (UC-41), once per worker. The
// e2e database outlives a run, and workers race for it, so a school already there is used as it is.
export function testCampus(token: string): Promise<string> {
  testCampusId ??= (async () => {
    const listed = await testCampuses(token);
    if (listed[0]) return listed[0].campusId;
    const admin = await stageAdmin("학교 목록 관리자");
    const created = await callApi("POST", "/admin/schools", admin.token, testSchool);
    expect([201, 409]).toContain(created.status);
    const [campus] = await testCampuses(token);
    expect(campus?.name).toBe(testSchool.name);
    return campus!.campusId;
  })();
  return testCampusId;
}

export interface ClubInput {
  name: string;
  slug: string;
  // D34: ClubGenre in openapi.yaml. 힙합 unless a spec needs another.
  genre?: string;
}

// UC-30 steps 1–2 through the API: the school email check and the application. The UC-30 spec
// covers the screens.
export async function fileApplication(token: string, club: ClubInput): Promise<string> {
  const campusId = await testCampus(token);
  const schoolEmail = uniqueSchoolEmail("school");
  const started = await callApi("POST", "/studio/school-verifications", token, { email: schoolEmail });
  expect(started.status).toBe(202);
  const { verificationId } = (await started.json()) as { verificationId: string };
  const confirmed = await callApi("POST", `/studio/school-verifications/${verificationId}/confirm`, token, {
    verificationCode: await mailedCode(schoolEmail),
  });
  expect(confirmed.status).toBe(200);
  const { verificationToken } = (await confirmed.json()) as { verificationToken: string };
  const filed = await callApi("POST", "/studio/club-applications", token, {
    genre: "HIP_HOP",
    ...club,
    campusId,
    homepageUrl: "https://stage-e2e.example.com",
    instagramUrl: "https://instagram.com/stage_e2e",
    note: "회장, 2027년 1학기",
    schoolVerificationToken: verificationToken,
  });
  expect(filed.status).toBe(201);
  return ((await filed.json()) as { applicationId: string }).applicationId;
}

// A club whose president is the account: it applies and a STAGE admin approves (UC-30, D13).
export async function registerClub(president: Account, adminToken: string, club: ClubInput): Promise<string> {
  const applicationId = await fileApplication(await apiSession(president), club);
  const approved = await callApi("POST", `/admin/club-applications/${applicationId}/approve`, adminToken);
  expect(approved.status).toBe(200);
  return ((await approved.json()) as { clubId: string }).clubId;
}

export async function logIn(page: Page, account: Account) {
  await page.goto(`${studio}/login`);
  await expect(page.getByRole("heading", { name: "로그인" })).toBeVisible();
  await page.getByLabel("이메일").fill(account.email);
  await page.getByLabel("비밀번호").fill(password);
  await page.getByRole("button", { name: "로그인", exact: true }).click();
  await expect(page.getByText(`${account.name}님, 반가워요!`)).toBeVisible();
}

// The phone and birth date of the S080 profile step, for specs that sign up on screen. UC-01 checks
// each state of these fields.
export async function fillProfileStep(page: Page) {
  const phone = uniquePhone();
  await page.getByLabel("휴대전화 번호").fill(formatPhone(phone));
  await page.getByRole("button", { name: "인증", exact: true }).click();
  await page.getByLabel("인증번호").fill(await textedCode(phone));
  await page.getByRole("button", { name: "확인", exact: true }).click();
  await expect(page.getByText("인증한 번호입니다")).toBeVisible();
  await page.getByLabel("생년월일").fill("2000-01-01");
}

// The three required agreements of the sign-up email step (S078).
export async function agree(page: Page) {
  for (const name of ["[필수] 이용약관 동의", "[필수] 개인정보 수집·이용 동의", "[필수] 만 14세 이상입니다"]) {
    await page.getByRole("checkbox", { name }).check();
  }
}

// Next.js adds its own role=alert route announcer, so look for the form's message by its text.
export const alertWith = (page: Page, text: string) => page.getByRole("alert").filter({ hasText: text });

export async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}
