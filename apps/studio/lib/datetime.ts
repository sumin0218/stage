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

// The time of day alone, in Korea time, for the setlist: 19:12.
export function showClock(instant: string): string {
  const part = Object.fromEntries(shortParts.formatToParts(new Date(instant)).map(({ type, value }) => [type, value]));
  return `${part.hour}:${part.minute}`;
}
