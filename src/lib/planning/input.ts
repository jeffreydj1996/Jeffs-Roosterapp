import type { Prisma } from "@prisma/client";
import {
  addDays,
  dateKey,
  getIsoYear,
  getIsoWeek,
  isoWeekStart,
} from "../isoWeek";
import { parseEntries } from "../availability";
import type { PlanningInput, Employee, ShiftNeed } from "./types";
import type { Week } from "@prisma/client";
export async function loadPlanningInput(
  tx: Prisma.TransactionClient,
  week: Week,
): Promise<PlanningInput> {
  // Include adjacent weeks to catch Sunday/Monday overnight overlap, rest and weekly bounds.
  const start = isoWeekStart(week.isoYear, week.isoWeek),
    from = addDays(start, -7),
    to = addDays(start, 14);
  const neighborDates = [from, start, addDays(start, 7)];
  const neighbors = neighborDates.map((d) => ({
    isoYear: getIsoYear(d),
    isoWeek: getIsoWeek(d),
  }));
  const [users, rows] = await Promise.all([
    tx.user.findMany({
      where: { companyId: week.companyId },
      include: {
        fixedAvailability: true,
        preferShift: true,
        availabilityWeeks: {
          where: {
            submittedAt: { not: null },
            week: { companyId: week.companyId, OR: neighbors },
          },
          include: { items: true, week: true },
        },
        leaves: {
          where: {
            status: { equals: "APPROVED", mode: "insensitive" },
            start: { lt: to },
            end: { gt: from },
          },
        },
      },
      orderBy: { id: "asc" },
    }),
    tx.shift.findMany({
      where: { week: { companyId: week.companyId, OR: neighbors } },
      include: { assignments: true },
      orderBy: { id: "asc" },
    }),
  ]);
  const employees: Employee[] = users.map((u) => {
    const availability: Employee["availability"] = {};
    for (const a of u.availabilityWeeks) {
      const entries = parseEntries(
        a.items.map((i) => ({
          date: dateKey(i.date),
          type: i.type,
          time: i.time,
        })),
        a.week.isoYear,
        a.week.isoWeek,
      );
      if (entries)
        for (const e of entries)
          availability[e.date] = { type: e.type, time: e.time };
    }
    return {
      id: u.id,
      companyId: u.companyId,
      active: u.active,
      planningEnabled: u.planningEnabled,
      workRoles: u.workRoles,
      skills: u.skills,
      contractStart: u.contractStart ? dateKey(u.contractStart) : null,
      contractEnd: u.contractEnd ? dateKey(u.contractEnd) : null,
      targetWeeklyMinutes: u.targetWeeklyMinutes,
      maxWeeklyMinutes: u.maxWeeklyMinutes,
      maxDailyMinutes: u.maxDailyMinutes,
      minRestMinutes: u.minRestMinutes,
      availability,
      fixed: Object.fromEntries(
        u.fixedAvailability.map((a) => [
          a.weekday,
          { type: a.type, time: a.time },
        ]),
      ),
      leaves: u.leaves.map((l) => ({
        start: l.start.getTime(),
        end: l.end.getTime(),
      })),
      preferredRole: u.preferShift?.preferred,
      isMentor: u.isMentor,
      isShiftleader: u.isShiftleader,
      requiresMentor: u.requiresMentor,
    };
  });
  const shifts: ShiftNeed[] = rows.map((s) => ({
    id: s.id,
    date: dateKey(s.date),
    role: s.role,
    start: s.start,
    end: s.end,
    breakMinutes: s.breakMinutes,
    requiredCount: s.requiredCount,
    minLeaders: s.minLeaders,
    mentorCapacity: s.mentorCapacity,
    requiredSkills:
      s.requiredSkills === null
        ? []
        : Array.isArray(s.requiredSkills) &&
            s.requiredSkills.every((x) => typeof x === "string")
          ? (s.requiredSkills as string[])
          : ["__invalid_required_skills__"],
    editable: s.weekId === week.id,
    standby: ["standby", "stand-by", "stand-by dienst", "sb"].includes(
      s.role.toLowerCase(),
    ),
  }));
  return {
    companyId: week.companyId,
    weekKey: `${week.isoYear}-W${week.isoWeek}`,
    employees,
    shifts,
    existing: rows.flatMap((s) =>
      s.assignments.map((a) => ({
        shiftId: s.id,
        userId: a.userId,
        locked: a.locked,
      })),
    ),
  };
}
