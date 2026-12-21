import { minutesOf } from "../availability";
import { parseDate } from "../isoWeek";
import { interval, overlaps } from "./time";
import type {
  Employee,
  PlanningInput,
  Placement,
  PreparedShift,
  Violation,
} from "./types";
const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
export function prepare(input: PlanningInput) {
  return new Map(
    input.shifts.map((s) => [
      s.id,
      { ...s, interval: interval(s.date, s.start, s.end, s.breakMinutes) },
    ]),
  );
}
export function fitsAvailability(employee: Employee, shift: PreparedShift) {
  return (
    !!shift.interval &&
    shift.interval.segments.every((s) => {
      const day = parseDate(s.date)!;
      const rule =
        employee.availability[s.date] ?? employee.fixed[day.getUTCDay() || 7];
      if (!rule || rule.type === "NONE") return false;
      if (rule.type === "ALL_DAY") return true;
      const min = minutesOf(rule.time);
      return (
        min !== null && (rule.type === "FROM" ? s.from >= min : s.until <= min)
      );
    })
  );
}
export function eligibility(
  input: PlanningInput,
  e: Employee,
  s: PreparedShift,
): string[] {
  const result: string[] = [];
  if (!e.active || !e.planningEnabled || e.companyId !== input.companyId)
    result.push("INACTIVE_OR_NOT_ENABLED");
  if (
    !e.workRoles.includes(s.role) ||
    s.requiredSkills.some((skill) => !e.skills.includes(skill))
  )
    result.push("QUALIFICATION");
  if (
    !s.interval ||
    !validTeamSettings(s) ||
    !isInt(s.requiredCount, 1, 20) ||
    !s.role
  )
    result.push("INVALID_SHIFT");
  const i = s.interval;
  if (!i) return result;
  if (
    !e.contractStart ||
    !parseDate(e.contractStart) ||
    !isInt(e.targetWeeklyMinutes, 0, 10080) ||
    !isInt(e.maxWeeklyMinutes, 1, 10080) ||
    e.targetWeeklyMinutes > e.maxWeeklyMinutes ||
    !isInt(e.maxDailyMinutes, 1, 1440) ||
    !isInt(e.minRestMinutes, 0, 10080) ||
    (e.contractEnd !== null && !parseDate(e.contractEnd)) ||
    i.segments.some(
      (seg) =>
        seg.date < e.contractStart! ||
        (e.contractEnd !== null && seg.date > e.contractEnd),
    )
  )
    result.push("CONTRACT");
  if (e.requiresMentor && !(s.mentorCapacity ?? 0))
    result.push("MENTOR_REQUIRED");
  if (!fitsAvailability(e, s)) result.push("AVAILABILITY");
  if (e.leaves.some((l) => l.start < i.end && i.start < l.end))
    result.push("LEAVE");
  if (e.maxDailyMinutes !== null && i.minutes > e.maxDailyMinutes)
    result.push("DAILY_LIMIT");
  return result;
}
// Checks every candidate against the entire existing/new schedule, including adjacent weeks.
export function conflicts(
  e: Employee,
  s: PreparedShift,
  placed: Placement[],
  shifts: Map<number, PreparedShift>,
): string[] {
  if (!s.interval) return ["INVALID_SHIFT"];
  const i = s.interval,
    result = new Set<string>();
  const weekly = { ...i.weekMinutes };
  for (const p of placed) {
    if (p.userId !== e.id) continue;
    const other = shifts.get(p.shiftId);
    if (!other?.interval) {
      result.add("INVALID_EXISTING_SHIFT");
      continue;
    }
    const o = other.interval;
    if (p.shiftId === s.id) result.add("DUPLICATE");
    if (overlaps(i, o)) result.add("OVERLAP");
    // Business rule: one shift that starts on each local calendar day.
    if (s.date === other.date) result.add("ONE_SHIFT_PER_DAY");
    const rest = Math.max(i.start - o.end, o.start - i.end) / 60000;
    if (!overlaps(i, o) && e.minRestMinutes !== null && rest < e.minRestMinutes)
      result.add("REST");
    for (const [w, m] of Object.entries(o.weekMinutes))
      weekly[w] = (weekly[w] ?? 0) + m;
  }
  // Count full presence (including breaks) towards upper limits, deliberately conservative.
  if (
    e.maxWeeklyMinutes !== null &&
    Object.keys(i.weekMinutes).some((w) => weekly[w] > e.maxWeeklyMinutes!)
  )
    result.add("WEEKLY_LIMIT");
  // Also check sum across local calendar days, including overnight work.
  if (e.maxDailyMinutes !== null) {
    for (const seg of i.segments) {
      // Conservative: full shift counted on every touched date.
      let total = i.minutes;
      for (const p of placed)
        if (p.userId === e.id) {
          const o = shifts.get(p.shiftId)?.interval;
          if (o?.segments.some((x) => x.date === seg.date)) total += o.minutes;
        }
      if (total > e.maxDailyMinutes) result.add("DAILY_LIMIT");
    }
  }
  return [...result];
}
export function validTeamSettings(s: {
  requiredCount: number;
  minLeaders?: number;
  mentorCapacity?: number;
}) {
  return (
    isInt(s.minLeaders ?? 0, 0, s.requiredCount) &&
    isInt(s.mentorCapacity ?? 0, 0, 5)
  );
}
// Explicitly scoped to one shift group: each member covers the same time interval.
// A learner cannot supervise another learner. Stand-by is not counted across groups.
export function teamIssues(input: PlanningInput, placements: Placement[]) {
  const employees = new Map(input.employees.map((e) => [e.id, e]));
  const grouped = new Map<number, Set<number>>();
  for (const p of placements) {
    if (!grouped.has(p.shiftId)) grouped.set(p.shiftId, new Set());
    grouped.get(p.shiftId)!.add(p.userId);
  }
  const issues: { code: string; shiftId: number; missing: number }[] = [];
  for (const s of input.shifts)
    if (s.editable) {
      const team = [...(grouped.get(s.id) ?? [])]
        .map((id) => employees.get(id))
        .filter(
          (e) =>
            e?.active && e.planningEnabled && e.companyId === input.companyId,
        );
      const trainees = team.filter((e) => e?.requiresMentor).length;
      const mentors = team.filter(
        (e) => e?.isMentor && !e.requiresMentor,
      ).length;
      const leaders = team.filter(
        (e) => e?.isShiftleader && !e.requiresMentor,
      ).length;
      const lackMentor = trainees - mentors * (s.mentorCapacity ?? 0),
        lackLead = (s.minLeaders ?? 0) - leaders;
      if (lackMentor > 0)
        issues.push({
          code: "MENTOR_COVERAGE",
          shiftId: s.id,
          missing: lackMentor,
        });
      if (lackLead > 0)
        issues.push({
          code: "SHIFTLEADER_COVERAGE",
          shiftId: s.id,
          missing: lackLead,
        });
    }
  return issues;
}
export function validateSchedule(
  input: PlanningInput,
  placements: Placement[],
  { requireCoverage = false }: { requireCoverage?: boolean } = {},
): Violation[] {
  const shifts = prepare(input),
    employees = new Map(input.employees.map((e) => [e.id, e])),
    violations: Violation[] = [];
  const add = (code: string, shiftId: number, userId?: number) =>
    violations.push({
      code,
      shiftId,
      ...(userId === undefined ? {} : { userId }),
    });
  // Do not revalidate history availability/contracts; it remains a constraint for new work.
  for (const s of shifts.values())
    if (s.editable) {
      if (
        !s.interval ||
        !validTeamSettings(s) ||
        !isInt(s.requiredCount, 1, 20) ||
        !s.role
      )
        add("INVALID_SHIFT", s.id);
      const count = placements.filter((p) => p.shiftId === s.id).length;
      if (count > s.requiredCount) add("OVER_CAPACITY", s.id);
      if (requireCoverage && count < s.requiredCount) add("UNCOVERED", s.id);
    }
  for (const p of placements) {
    const s = shifts.get(p.shiftId),
      e = employees.get(p.userId);
    if (!s) {
      add("UNKNOWN_SHIFT", p.shiftId, p.userId);
      continue;
    }
    if (!s.editable) continue;
    if (!e) {
      add("UNKNOWN_EMPLOYEE", p.shiftId, p.userId);
      continue;
    }
    const others = placements.filter((x) => x !== p);
    for (const code of [
      ...eligibility(input, e, s),
      ...conflicts(e, s, others, shifts),
    ])
      add(code, s.id, e.id);
  }
  for (const issue of teamIssues(input, placements))
    if (issue.code === "MENTOR_COVERAGE" || requireCoverage)
      add(issue.code, issue.shiftId);
  for (const old of input.existing)
    if (
      !placements.some(
        (p) =>
          p.userId === old.userId &&
          p.shiftId === old.shiftId &&
          (!old.locked || p.locked),
      )
    )
      add("PRESERVE_EXISTING", old.shiftId, old.userId);
  return violations;
}
