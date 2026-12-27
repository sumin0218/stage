import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';

// Codes, tokens and password hashes for the auth context (docs/architecture/api.md, 인증과 권한).
// None of these values goes into a log, an error response or a URL.

// argon2id with the library defaults (19 MiB, 2 passes, 1 lane), the OWASP minimum.
// A six-digit code is hashed the same way: with 10^6 possible codes a fast hash could be reversed
// from a copied table at once, while argon2id makes that take longer than the code lives.
export function slowHash(secret: string): Promise<string> {
  return hash(secret);
}

export async function slowHashMatches(stored: string, secret: string): Promise<boolean> {
  try {
    return await verify(stored, secret);
  } catch {
    return false;
  }
}

// Compared against when the email has no account, so a missing account takes as long as a wrong password.
let decoy: Promise<string> | undefined;
export function decoyPasswordHash(): Promise<string> {
  decoy ??= hash(randomBytes(16).toString('base64url'));
  return decoy;
}

export function newVerificationCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

// Session and verification tokens carry 32 random bytes, so SHA-256 is enough to store them.
export function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function hashesEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, 'hex');
  const right = Buffer.from(b, 'hex');
  return left.length === right.length && timingSafeEqual(left, right);
}

// 43 characters of base64url, like QR and invite link tokens.
export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

// A club join link token: 32 random bytes in 43 base64url characters, stored as its SHA-256 (UC-29).
export function newLinkToken(): string {
  return randomBytes(32).toString('base64url');
}

// A verification token starts with the verification id, so the server finds its row by primary key:
// base64url(16 id bytes + 32 random bytes), 64 characters.
export function newVerificationToken(verificationId: string): string {
  const id = Buffer.from(verificationId.replaceAll('-', ''), 'hex');
  return Buffer.concat([id, randomBytes(32)]).toString('base64url');
}

export function verificationIdOf(token: string): string | undefined {
  if (!/^[A-Za-z0-9_-]{64}$/.test(token)) return undefined;
  const hex = Buffer.from(token, 'base64url').subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
