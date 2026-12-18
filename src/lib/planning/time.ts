import {
  addDays,
  APP_TZ,
  dateKey,
  getIsoWeek,
  getIsoYear,
  isoWeekStart,
  parseDate,
} from "../isoWeek";
import { minutesOf } from "../availability";
const MIN = 60_000;
const format = new Intl.DateTimeFormat("en-GB", {
  timeZone: APP_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const cache = new Map<string, number | null>();
function localParts(ms: number) {
  const p = Object.fromEntries(
    format.formatToParts(new Date(ms)).map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
// Reject ambiguous and nonexistent DST times rather than choosing an offset silently.
export function localInstant(date: string, time: string): number | null {
  const key = `${date}T${time}`;
  if (cache.has(key)) return cache.get(key)!;
  const day = parseDate(date),
    minute = minutesOf(time);
  if (!day || minute === null) return null;
  const naive = day.getTime() + minute * MIN;
  // Amsterdam uses UTC+1 or UTC+2 for the supported current planning dates.
  const matches = [60, 120]
    .map((offset) => naive - offset * MIN)
    .filter((ms) => localParts(ms) === key);
  const result = matches.length === 1 ? matches[0] : null;
  if (cache.size > 10000) cache.clear();
  cache.set(key, result);
  return result;
}
export type CalendarSegment = {
  date: string;
  from: number;
  until: number;
  week: string;
};
export type Interval = {
  start: number;
  end: number;
  minutes: number;
  paidMinutes: number;
  segments: CalendarSegment[];
  weekMinutes: Record<string, number>;
};
export function interval(
  date: string,
  start: string,
  end: string,
  breakMinutes: number,
): Interval | null {
  const day = parseDate(date),
    from = minutesOf(start),
    until = minutesOf(end);
  if (
    !day ||
    from === null ||
    until === null ||
    from === until ||
    !Number.isSafeInteger(breakMinutes) ||
    breakMinutes < 0
  )
    return null;
  const next = addDays(day, 1),
    overnight = until < from;
  const last = overnight ? dateKey(next) : date;
  const a = localInstant(date, start),
    b = localInstant(last, end);
  if (a === null || b === null || b <= a) return null;
  const minutes = (b - a) / MIN;
  if (breakMinutes >= minutes) return null;
  const week = (d: Date) => `${getIsoYear(d)}-W${getIsoWeek(d)}`;
  const segments: CalendarSegment[] = [
    { date, from, until: overnight ? 1440 : until, week: week(day) },
  ];
  const weekMinutes: Record<string, number> = { [week(day)]: minutes };
  if (overnight && until > 0) {
    const midnight = localInstant(last, "00:00");
    if (midnight === null) return null;
    segments.push({ date: last, from: 0, until, week: week(next) });
    if (week(day) !== week(next)) {
      weekMinutes[week(day)] = (midnight - a) / MIN;
      weekMinutes[week(next)] = (b - midnight) / MIN;
    }
  }
  return {
    start: a,
    end: b,
    minutes,
    paidMinutes: minutes - breakMinutes,
    segments,
    weekMinutes,
  };
}
export function overlaps(a: Interval, b: Interval) {
  return a.start < b.end && b.start < a.end;
}
export function weekBoundary(year: number, week: number) {
  return localInstant(dateKey(isoWeekStart(year, week)), "00:00");
}
