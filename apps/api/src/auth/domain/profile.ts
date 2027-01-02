// Birth dates, admission years and 보완 필요 for the account profile (D49, R51, ADR 0018).
// Dates are YYYY-MM-DD strings. No Nest, Drizzle or pg here.

const koreaOffsetMs = 9 * 60 * 60 * 1000;

export const minimumAge = 14;
export const earliestBirthDate = '1900-01-01';
export const earliestAdmissionYear = 1900;

// Today's date in Korea.
export function koreaToday(now: Date): string {
  return new Date(now.getTime() + koreaOffsetMs).toISOString().slice(0, 10);
}

// 만 나이: the 14th birthday has come by today. Someone born on 29 February turns 14 on 1 March in a
// year without one, because the string 'YYYY-02-29' sorts after 'YYYY-02-28'.
export function isOldEnough(birthDate: string, today: string): boolean {
  const year = Number(birthDate.slice(0, 4)) + minimumAge;
  return `${String(year).padStart(4, '0')}${birthDate.slice(4)}` <= today;
}

// Why a birth date is refused, or nothing if it is fine.
export function birthDateProblem(birthDate: string, now: Date): 'range' | 'age' | undefined {
  const today = koreaToday(now);
  if (birthDate < earliestBirthDate || birthDate > today) return 'range';
  if (!isOldEnough(birthDate, today)) return 'age';
  return undefined;
}

// A 학번 can be next year's: admissions are decided in the winter before the year starts.
export function latestAdmissionYear(now: Date): number {
  return Number(koreaToday(now).slice(0, 4)) + 1;
}

// An account without a confirmed phone or a birth date has to finish its profile before booking or
// using an invitation (ADR 0018).
export function needsProfileSetup(profile: { phone: string | null; birthDate: string | null }): boolean {
  return profile.phone === null || profile.birthDate === null;
}
