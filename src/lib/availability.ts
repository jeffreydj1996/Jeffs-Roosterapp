import { weekDates } from "./isoWeek";
export const availabilityTypes = ["ALL_DAY", "FROM", "UNTIL", "NONE"] as const;
export type AvailabilityType = (typeof availabilityTypes)[number];
export type AvailabilityEntry = {
  date: string;
  type: AvailabilityType;
  time: string | null;
};
export function minutesOf(value: unknown): number | null {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value))
    return null;
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
}
export function parseEntries(
  value: unknown,
  year: number,
  week: number,
): AvailabilityEntry[] | null {
  if (!Array.isArray(value) || value.length !== 7) return null;
  const expected = new Set(weekDates(year, week));
  const entries: AvailabilityEntry[] = [];
  for (const raw of value) {
    if (
      !raw ||
      typeof raw !== "object" ||
      !expected.delete(raw.date) ||
      !availabilityTypes.includes(raw.type)
    )
      return null;
    const timed = raw.type === "FROM" || raw.type === "UNTIL";
    const m = minutesOf(raw.time);
    if (timed && (m === null || m % 30 !== 0)) return null;
    if (!timed && raw.time !== "" && raw.time != null) return null;
    entries.push({
      date: raw.date,
      type: raw.type,
      time: timed ? raw.time : null,
    });
  }
  return expected.size === 0
    ? entries.sort((a, b) => a.date.localeCompare(b.date))
    : null;
}
