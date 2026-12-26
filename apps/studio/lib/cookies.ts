import { cookies, headers } from "next/headers";

// httpOnly cookies the studio server keeps for the browser (docs/architecture/api.md, 인증과 권한).
// Browser scripts cannot read them, and they never go into a URL.
const SESSION = "stage_session";
const SIGNUP = "stage_signup";
const SIGNUP_TOKEN = "stage_signup_token";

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

// The sign-up in progress: the email being verified, its verification id and, once the code is
// confirmed, the verification token.
export interface Signup {
  email: string;
  verificationId: string;
  verificationToken?: string;
}

export async function readSignup(): Promise<Signup | undefined> {
  const store = await cookies();
  const raw = store.get(SIGNUP)?.value;
  if (!raw) return undefined;
  try {
    const value = JSON.parse(raw) as Partial<Signup>;
    if (typeof value.email !== "string" || typeof value.verificationId !== "string") return undefined;
    return {
      email: value.email,
      verificationId: value.verificationId,
      verificationToken: store.get(SIGNUP_TOKEN)?.value,
    };
  } catch {
    return undefined;
  }
}

export async function startSignup(signup: Omit<Signup, "verificationToken">) {
  await set(SIGNUP, JSON.stringify(signup), 30 * 60);
  await remove(SIGNUP_TOKEN);
}

// The token lives 30 minutes from confirmation, so the sign-up cookie is kept as long as the token.
export async function keepVerificationToken(signup: Signup, token: string, expiresAt: string) {
  const maxAge = secondsUntil(expiresAt);
  await set(SIGNUP, JSON.stringify({ email: signup.email, verificationId: signup.verificationId }), maxAge);
  await set(SIGNUP_TOKEN, token, maxAge);
}

export async function endSignup() {
  await remove(SIGNUP);
  await remove(SIGNUP_TOKEN);
}
