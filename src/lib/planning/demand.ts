import { ApiError } from "../transaction";
import { parseDate } from "../isoWeek";
import { interval } from "./time";
import { validTeamSettings } from "./validator";
export type Demand = {
  date: string;
  role: string;
  start: string;
  end: string;
  requiredCount: number;
  breakMinutes: number;
  requiredSkills: string[];
  minLeaders: number;
  mentorCapacity: number;
};
export function parseDemand(raw: unknown): Demand {
  const b = raw as Partial<Demand> | null;
  if (
    !b ||
    typeof b.date !== "string" ||
    !parseDate(b.date) ||
    typeof b.role !== "string" ||
    !b.role.trim() ||
    b.role.length > 80 ||
    typeof b.start !== "string" ||
    typeof b.end !== "string" ||
    typeof b.requiredCount !== "number" ||
    !Number.isInteger(b.requiredCount) ||
    b.requiredCount < 1 ||
    b.requiredCount > 20 ||
    typeof b.breakMinutes !== "number" ||
    !interval(b.date, b.start, b.end, b.breakMinutes)
  )
    throw new ApiError(
      400,
      "Ongeldige dienst (datum, tijden, pauze of bezetting).",
    );
  const requiredSkills = b.requiredSkills ?? [];
  if (
    !Array.isArray(requiredSkills) ||
    requiredSkills.length > 40 ||
    requiredSkills.some(
      (x) => typeof x !== "string" || !x.trim() || x.length > 80,
    )
  )
    throw new ApiError(400, "Ongeldige kwalificaties");
  const result = {
    date: b.date,
    role: b.role.trim(),
    start: b.start,
    end: b.end,
    requiredCount: b.requiredCount,
    breakMinutes: b.breakMinutes,
    requiredSkills: [...new Set(requiredSkills.map((x) => x.trim()))].sort(),
    minLeaders: b.minLeaders ?? 0,
    mentorCapacity: b.mentorCapacity ?? 0,
  };
  if (!validTeamSettings(result))
    throw new ApiError(400, "Ongeldige teamdekking");
  return result;
}
export function demandData(d: Demand) {
  return { ...d, date: new Date(d.date + "T00:00:00Z") };
}
export function demandKey(d: Demand) {
  return JSON.stringify([
    d.date,
    d.role,
    d.start,
    d.end,
    d.requiredCount,
    d.breakMinutes,
    d.requiredSkills,
    d.minLeaders,
    d.mentorCapacity,
  ]);
}
