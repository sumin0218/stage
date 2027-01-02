// Account profile values as the studio shows them (D49, R51). Safe for browser code: no tokens here.

// 01012345678 → 010-1234-5678, 0111234567 → 011-123-4567. Anything else is shown as typed.
export function formatPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (/^01[016789][0-9]{8}$/.test(digits)) return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;
  if (/^01[016789][0-9]{7}$/.test(digits)) return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  return phone;
}

// The date in Korea, as YYYY-MM-DD: the birth date field's last day.
export function koreaToday(now = new Date()): string {
  return new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

// 만 14세: the 14th birthday has come by today in Korea. The API checks the same.
export function isOldEnough(birthDate: string, today = koreaToday()): boolean {
  const year = Number(birthDate.slice(0, 4)) + 14;
  return `${String(year).padStart(4, "0")}${birthDate.slice(4)}` <= today;
}

// 2024 → 24학번
export function admissionYearLabel(year: number): string {
  return `${String(year % 100).padStart(2, "0")}학번`;
}

// The years the picker offers, next year first, as in the mockup (47 years).
export function admissionYears(now = new Date()): number[] {
  const latest = Number(koreaToday(now).slice(0, 4)) + 1;
  return Array.from({ length: 47 }, (_, index) => latest - index);
}

export interface PickedSchool {
  campusId: string;
  // The campus's name as the search shows it, such as 경희대학교 국제캠퍼스.
  name: string;
  department: string;
  admissionYear: number;
}

// 스테이지대학교 · 미디어커뮤니케이션학과 · 24학번
export function schoolSummary(school: PickedSchool): string {
  return `${school.name} · ${school.department} · ${admissionYearLabel(school.admissionYear)}`;
}
