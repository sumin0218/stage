import { cookies, headers } from "next/headers";

// httpOnly cookies the studio server keeps for the browser (docs/architecture/api.md, 인증과 권한).
// Browser scripts cannot read them, and they never go into a URL.
const SESSION = "stage_session";
const SIGNUP = "stage_signup";
const SIGNUP_TOKEN = "stage_signup_token";
const SCHOOL = "stage_school";
const SCHOOL_TOKEN = "stage_school_token";
const RETURN_TO = "stage_return_to";

const DAY = 24 * 60 * 60;

// Secure everywhere but plain-http loopback addresses, where local runs and e2e tests serve the studio.
async function secure() {
  const host = (await headers()).get("host") ?? "";
  const loopback = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
  return process.env.NODE_ENV === "production" && !loopback;
}

async function set(name: string, value: string, maxAge: number) {
  (await cookies()).set(name, value, { httpOnly: true, sameSite: "lax", secure: await secure(), path: "/", maxAge });
}

async function remove(name: string) {
  (await cookies()).delete(name);
}

const secondsUntil = (iso: string) => Math.max(1, Math.floor((new Date(iso).getTime() - Date.now()) / 1000));

export async function sessionToken(): Promise<string | undefined> {
  return (await cookies()).get(SESSION)?.value;
}

// A session lasts at most 30 days and the API tells when it ended, so the cookie simply lives 30 days.
export async function keepSession(token: string) {
  await set(SESSION, token, 30 * DAY);
}

export async function forgetSession() {
  await remove(SESSION);
}

// An email check in progress: the email being verified, its verification id and, once the code is
// confirmed, the verification token. Sign-up (UC-01) and the school email of a club application
// (UC-30) each keep one in their own pair of cookies.
export interface EmailCheck {
  email: string;
  verificationId: string;
  verificationToken?: string;
}
export type Signup = EmailCheck;

function emailCheck(name: string, tokenName: string) {
  return {
    async read(): Promise<EmailCheck | undefined> {
      const store = await cookies();
      const raw = store.get(name)?.value;
      if (!raw) return undefined;
      try {
        const value = JSON.parse(raw) as Partial<EmailCheck>;
        if (typeof value.email !== "string" || typeof value.verificationId !== "string") return undefined;
        return { email: value.email, verificationId: value.verificationId, verificationToken: store.get(tokenName)?.value };
      } catch {
        return undefined;
      }
    },
    async start(check: Omit<EmailCheck, "verificationToken">) {
      await set(name, JSON.stringify(check), 30 * 60);
      await remove(tokenName);
    },
    // The token lives 30 minutes from confirmation, so the check cookie is kept as long as the token.
    async keepToken(check: EmailCheck, token: string, expiresAt: string) {
      const maxAge = secondsUntil(expiresAt);
      await set(name, JSON.stringify({ email: check.email, verificationId: check.verificationId }), maxAge);
      await set(tokenName, token, maxAge);
    },
    async end() {
      await remove(name);
      await remove(tokenName);
    },
  };
}

const signup = emailCheck(SIGNUP, SIGNUP_TOKEN);
export const readSignup = signup.read;
export const startSignup = signup.start;
export const keepVerificationToken = signup.keepToken;
export const endSignup = signup.end;

// Where login or sign-up goes next, for a join link opened before signing in (UC-29). Only a join
// link page is kept, so the cookie cannot send the browser anywhere else.
const returnPath = /^\/join\/[A-Za-z0-9_-]{43}$/;

export async function rememberReturnTo(path: string) {
  if (returnPath.test(path)) await set(RETURN_TO, path, 30 * 60);
}

// Read once: the next login or sign-up goes home again.
export async function takeReturnTo(): Promise<string | undefined> {
  const store = await cookies();
  const path = store.get(RETURN_TO)?.value;
  if (path === undefined) return undefined;
  store.delete(RETURN_TO);
  return returnPath.test(path) ? path : undefined;
}

export async function forgetReturnTo() {
  await remove(RETURN_TO);
}

// The school email of a club application. The token is used once by the application (R5) and the
// cookies go with the session at logout, so the next account on this browser cannot use it.
export const schoolCheck = emailCheck(SCHOOL, SCHOOL_TOKEN);
