// Phone numbers (D49, R64, docs/architecture/api.md 휴대전화 인증). No Nest, Drizzle or pg here.

// A Korean mobile number, digits only. Same check as accounts_phone_check in the database.
const mobile = /^01[016789][0-9]{7,8}$/;

// 010-1234-5678, 010 1234 5678 and 01012345678 are one number. Anything but digits, spaces and
// hyphens is refused rather than stripped, so +82 or a typed letter is not silently read as a number.
export function normalizePhone(input: string): string | undefined {
  if (!/^[0-9 -]+$/.test(input)) return undefined;
  const digits = input.replaceAll(/[ -]/g, '');
  return mobile.test(digits) ? digits : undefined;
}
