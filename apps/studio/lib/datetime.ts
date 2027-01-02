// The studio shows and takes show times in Korea time. Korea keeps UTC+9 all year, so a fixed
// offset is exact. The API takes and gives instants with an offset (openapi.yaml, date-time).

const seoulOffsetMs = 9 * 60 * 60 * 1000;
const localInput = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(:\d{2})?$/;

// The value of <input type="datetime-local"> as an instant in Korea time. "" is no date; a value
// in any other shape goes to the API as it is and comes back as a field error.
export function fromLocalInput(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const match = localInput.exec(trimmed);
  return match ? `${match[1]}${match[2] ?? ":00"}+09:00` : trimmed;
}

// An instant from the API as the datetime-local value in Korea time, such as 2027-03-14T19:00.
export function toLocalInput(instant: string | null | undefined): string {
  if (!instant) return "";
  const time = Date.parse(instant);
  if (Number.isNaN(time)) return "";
  return new Date(time + seoulOffsetMs).toISOString().slice(0, 16);
}

const parts = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  weekday: "short",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

// A show time in Korea time, such as 2027년 3월 14일 (일) 오후 7:00. Put together from parts so the
// result does not change with the runtime's ICU version.
export function formatShowTime(instant: string): string {
  const part = Object.fromEntries(parts.formatToParts(new Date(instant)).map(({ type, value }) => [type, value]));
  return `${part.year}년 ${part.month}월 ${part.day}일 (${part.weekday}) ${part.dayPeriod} ${part.hour}:${part.minute}`;
}

const shortParts = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  month: "2-digit",
  day: "2-digit",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

// The same time for a show card, in Korea time and without the year: 03.14 (일) 19:00.
export function shortShowTime(instant: string): string {
  const part = Object.fromEntries(shortParts.formatToParts(new Date(instant)).map(({ type, value }) => [type, value]));
  return `${part.month}.${part.day} (${part.weekday}) ${part.hour}:${part.minute}`;
}

const dayParts = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function seoul(instant: string) {
  return Object.fromEntries(dayParts.formatToParts(new Date(instant)).map(({ type, value }) => [type, value]));
}

// The day alone in the show frame and the booking tab: 3월 14일 (일).
export function frameDay(instant: string): string {
  const part = seoul(instant);
  return `${part.month}월 ${part.day}일 (${part.weekday})`;
}

// A time in the show frame: 3월 14일 (일) 19:00.
export function frameTime(instant: string): string {
  const part = seoul(instant);
  return `${frameDay(instant)} ${part.hour}:${part.minute}`;
}

// A show's span: 3월 14일 (일) 19:00–20:00, or with the end day when it ends on another day.
export function frameSpan(startsAt: string, endsAt: string | null): string {
  if (!endsAt) return frameTime(startsAt);
  const start = seoul(startsAt);
  const end = seoul(endsAt);
  const sameDay = start.year === end.year && start.month === end.month && start.day === end.day;
  return `${frameTime(startsAt)}–${sameDay ? `${end.hour}:${end.minute}` : frameTime(endsAt)}`;
}

// Days from today to the show day, both in Korea time: 12 on the twelfth day before, 0 on the day.
export function daysUntil(instant: string, now = Date.now()): number {
  const day = (time: number) => Math.floor((time + seoulOffsetMs) / 86_400_000);
  return day(Date.parse(instant)) - day(now);
}

const stampParts = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

// When something was filed or decided, in Korea time, as in STAGE ADMIN: 2026.12.29 01:32, or 12.29 01:32
// in a list (S179, S180).
export function stamp(instant: string, { year = true } = {}): string {
  const part = Object.fromEntries(stampParts.formatToParts(new Date(instant)).map(({ type, value }) => [type, value]));
  const rest = `${part.month}.${part.day} ${part.hour}:${part.minute}`;
  return year ? `${part.year}.${rest}` : rest;
}
