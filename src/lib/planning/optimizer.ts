import {
  eligibility,
  conflicts,
  prepare,
  validateSchedule,
  teamIssues,
} from "./validator";
import type { PlanningInput, Placement, PreparedShift } from "./types";
export const ENGINE_VERSION = "2.1.0-team-coverage";
const cmp = (a: number[], b: number[]) => {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
};
/** Deterministic bounded global branch-and-bound search, not a per-shift greedy assignment. */
export function optimize(input: PlanningInput, nodeLimit = 40_000) {
  const shifts = prepare(input),
    employees = [...input.employees].sort((a, b) => a.id - b.id),
    employeeById = new Map(employees.map((e) => [e.id, e]));
  const hasTeamRules = input.shifts.some(
    (s) =>
      s.editable && ((s.minLeaders ?? 0) > 0 || (s.mentorCapacity ?? 0) > 0),
  );
  const invalid = validateSchedule(input, input.existing);
  if (invalid.length)
    return {
      version: ENGINE_VERSION,
      status: "invalid-existing" as const,
      assignments: [] as Placement[],
      violations: invalid,
      unfilled: [],
      nodes: 0,
    };
  const candidates = new Map<number, number[]>();
  const needs: PreparedShift[] = [];
  for (const s of shifts.values())
    if (s.editable) {
      candidates.set(
        s.id,
        employees
          .filter((e) => eligibility(input, e, s).length === 0)
          .map((e) => e.id),
      );
      const count = input.existing.filter((p) => p.shiftId === s.id).length;
      for (let i = count; i < s.requiredCount; i++) needs.push(s);
    }
  needs.sort(
    (a, b) =>
      Number(a.standby) - Number(b.standby) ||
      candidates.get(a.id)!.length - candidates.get(b.id)!.length ||
      a.interval!.start - b.interval!.start ||
      a.id - b.id,
  );
  // A bounded recursion protects the API against oversized or pathological requests.
  if (needs.length > 200)
    return {
      version: ENGINE_VERSION,
      status: "too-large" as const,
      assignments: [] as Placement[],
      violations: [],
      unfilled: [],
      nodes: 0,
    };
  const placed = [...input.existing];
  let best: Placement[] = [],
    bestScore = [-1, -1, -Infinity, -Infinity, -Infinity, -Infinity],
    nodes = 0,
    limited = false;
  function score(newItems: Placement[]) {
    const scheduled = [...input.existing, ...newItems],
      hours = new Map<number, number>();
    for (const p of scheduled) {
      const s = shifts.get(p.shiftId);
      if (s?.editable)
        hours.set(
          p.userId,
          (hours.get(p.userId) ?? 0) + (s.interval?.paidMinutes ?? 0),
        );
    }
    let targetDeviation = 0,
      loadSquare = 0,
      preferred = 0;
    for (const e of employees) {
      if (!e.active || !e.planningEnabled || e.targetWeeklyMinutes === null)
        continue;
      const h = hours.get(e.id) ?? 0;
      targetDeviation += Math.abs(e.targetWeeklyMinutes - h);
      loadSquare += h * h;
    }
    for (const p of newItems)
      if (
        employeeById.get(p.userId)?.preferredRole ===
        shifts.get(p.shiftId)?.role
      )
        preferred++;
    const regular = newItems.filter(
      (p) => !shifts.get(p.shiftId)!.standby,
    ).length;
    return [
      regular,
      newItems.length - regular,
      hasTeamRules
        ? -teamIssues(input, scheduled)
            .filter((x) => x.code === "SHIFTLEADER_COVERAGE")
            .reduce((n, x) => n + x.missing, 0)
        : 0,
      -targetDeviation,
      preferred,
      -loadSquare,
    ];
  }
  // Establish a feasible lower bound immediately, then explore alternatives globally.
  for (const s of needs) {
    const ids = candidates
      .get(s.id)!
      .filter(
        (id) =>
          conflicts(employeeById.get(id)!, s, placed, shifts).length === 0 &&
          (!hasTeamRules ||
            !teamIssues(input, [
              ...placed,
              { shiftId: s.id, userId: id, locked: false },
            ]).some((x) => x.code === "MENTOR_COVERAGE")),
      );
    ids.sort(
      (a, b) =>
        cmp(
          score([
            ...placed.slice(input.existing.length),
            { shiftId: s.id, userId: b, locked: false },
          ]),
          score([
            ...placed.slice(input.existing.length),
            { shiftId: s.id, userId: a, locked: false },
          ]),
        ) || a - b,
    );
    if (ids.length)
      placed.push({ shiftId: s.id, userId: ids[0], locked: false });
  }
  best = placed.slice(input.existing.length);
  bestScore = score(best);
  placed.length = input.existing.length;
  const remaining = Array(needs.length + 1).fill(0);
  for (let i = needs.length - 1; i >= 0; i--)
    remaining[i] = remaining[i + 1] + Number(!needs[i].standby);
  function search(index: number, regular: number, standby: number) {
    if (++nodes > nodeLimit) {
      limited = true;
      return;
    }
    if (regular + remaining[index] < bestScore[0]) return;
    if (
      regular + remaining[index] === bestScore[0] &&
      standby + (needs.length - index - remaining[index]) < bestScore[1]
    )
      return;
    if (index === needs.length) {
      if (
        hasTeamRules &&
        teamIssues(input, placed).some((x) => x.code === "MENTOR_COVERAGE")
      )
        return;
      const fresh = placed.slice(input.existing.length),
        s = score(fresh);
      if (cmp(s, bestScore) > 0) {
        best = fresh;
        bestScore = s;
      }
      return;
    }
    const s = needs[index];
    for (const id of candidates.get(s.id)!) {
      if (limited) break;
      if (conflicts(employeeById.get(id)!, s, placed, shifts).length) continue;
      placed.push({ shiftId: s.id, userId: id, locked: false });
      search(
        index + 1,
        regular + Number(!s.standby),
        standby + Number(s.standby),
      );
      placed.pop();
    }
    if (!limited) search(index + 1, regular, standby);
  }
  search(0, 0, 0);
  const final = [...input.existing, ...best],
    violations = validateSchedule(input, final);
  if (violations.length)
    return {
      version: ENGINE_VERSION,
      status: "invalid-result" as const,
      assignments: [] as Placement[],
      violations,
      unfilled: [],
      nodes,
    };
  const unfilled = [...shifts.values()]
    .filter((s) => s.editable)
    .flatMap((s) => {
      const open =
        s.requiredCount - final.filter((p) => p.shiftId === s.id).length;
      if (open <= 0) return [];
      const staticEligible = candidates.get(s.id)!;
      return [
        {
          shiftId: s.id,
          date: s.date,
          role: s.role,
          open,
          eligible: staticEligible.length,
          reason:
            staticEligible.length === 0
              ? "NO_ELIGIBLE_EMPLOYEE"
              : "NO_FEASIBLE_ASSIGNMENT",
        },
      ];
    });
  return {
    version: ENGINE_VERSION,
    status: limited ? ("best-found" as const) : ("optimal" as const),
    assignments: best,
    violations: [],
    unfilled,
    nodes,
    teamWarnings: teamIssues(input, final),
  };
}
