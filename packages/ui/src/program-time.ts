const dateAndTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function parts(instant: string) {
  const values = Object.fromEntries(dateAndTime.formatToParts(new Date(instant)).map(({ type, value }) => [type, value]));
  return {
    dayKey: `${values.year}-${values.month}-${values.day}`,
    date: `${values.year}년 ${Number(values.month)}월 ${Number(values.day)}일`,
    time: `${values.hour}:${values.minute}`,
  };
}

export function formatProgramSchedule(startsAt: string, endsAt: string | null | undefined) {
  const start = parts(startsAt);
  if (!endsAt) return `${start.date} ${start.time}`;
  const end = parts(endsAt);
  return `${start.date} ${start.time}–${start.dayKey === end.dayKey ? end.time : `${end.dayKey} ${end.time}`}`;
}
