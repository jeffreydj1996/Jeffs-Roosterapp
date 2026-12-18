// Calendar dates are stored at UTC midnight; real shift instants are Amsterdam time.
export const APP_TZ = "Europe/Amsterdam";
const DAY = 86_400_000;
export const dateKey = (date: Date) => date.toISOString().slice(0, 10);
export function addDays(date: Date, days: number) {
  return new Date(date.getTime() + days * DAY);
}
export function parseDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && dateKey(date) === value
    ? date
    : null;
}
export function getIsoYear(date: Date): number {
  return addDays(
    new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
    ),
    4 - (date.getUTCDay() || 7),
  ).getUTCFullYear();
}
export function isoWeekStart(isoYear: number, isoWeek: number): Date {
  const jan4 = new Date(Date.UTC(isoYear, 0, 4));
  return addDays(jan4, 1 - (jan4.getUTCDay() || 7) + (isoWeek - 1) * 7);
}
export function getIsoWeek(date: Date): number {
  const day = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  return (
    Math.floor(
      (day.getTime() - isoWeekStart(getIsoYear(day), 1).getTime()) / (7 * DAY),
    ) + 1
  );
}
const localDateFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
export function localDateKey(date: Date) {
  const parts = localDateFormat.formatToParts(date);
  return ["year", "month", "day"]
    .map((t) => parts.find((p) => p.type === t)!.value)
    .join("-");
}
export function getCurrentIsoWeek(date = new Date()) {
  const day = parseDate(localDateKey(date))!;
  return { isoYear: getIsoYear(day), isoWeek: getIsoWeek(day) };
}
export function formatIsoWeek(isoYear: number, isoWeek: number): string {
  return `${isoYear}-W${String(isoWeek).padStart(2, "0")}`;
}
export function parseIsoWeek(value: string) {
  const m = /^(\d{4})-W(\d{2})$/.exec(value);
  if (!m) return null;
  const isoYear = Number(m[1]),
    isoWeek = Number(m[2]);
  if (isoYear < 1900 || isoYear > 9998 || isoWeek < 1 || isoWeek > 53)
    return null;
  const start = isoWeekStart(isoYear, isoWeek);
  return getIsoYear(start) === isoYear && getIsoWeek(start) === isoWeek
    ? { isoYear, isoWeek, start }
    : null;
}
export function weekDates(year: number, week: number) {
  return Array.from({ length: 7 }, (_, i) =>
    dateKey(addDays(isoWeekStart(year, week), i)),
  );
}
