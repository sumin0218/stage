// The verification text (D49). Short enough for one SMS: a Korean character counts as two of its 90 bytes.
export function verificationText(code: string): string {
  return `[STAGE] 인증번호 ${code} (3분 안에 입력해 주세요)`;
}
