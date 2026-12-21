import type { Prisma } from "@prisma/client";
import { canPlan, validId, type Actor } from "./access";
import { ApiError, mutateCompany } from "./transaction";
import { recheckActor } from "./rules";
import { loadPlanningInput } from "./planning/input";
import { validateSchedule, teamIssues } from "./planning/validator";
import { parseDemand, demandData } from "./planning/demand";
import { weekDates } from "./isoWeek";
export async function draftWeek(
  tx: Prisma.TransactionClient,
  actor: Actor,
  weekId: number,
) {
  await recheckActor(tx, actor, "plan");
  const week = await tx.week.findFirst({
    where: { id: weekId, companyId: actor.companyId },
  });
  if (!week) throw new ApiError(404, "Week niet gevonden");
  if (
    week.state !== "DRAFT" ||
    week.lockedAt ||
    (await tx.shift.count({ where: { weekId, status: "PUBLISHED" } }))
  )
    throw new ApiError(423, "Rooster is vergrendeld");
  return week;
}
export async function editRoster(actor: Actor, weekId: number, raw: unknown) {
  if (!canPlan(actor)) throw new ApiError(403, "Onvoldoende rechten");
  const b = raw as Record<string, unknown> | null;
  if (
    !b ||
    typeof b.shiftId !== "number" ||
    !validId(b.shiftId) ||
    !["assign", "remove", "lock", "unlock", "update", "delete"].includes(
      String(b.action),
    )
  )
    throw new ApiError(400, "Ongeldige roosteractie");
  const shiftId = b.shiftId;
  return mutateCompany(actor.companyId, async (tx) => {
    const week = await draftWeek(tx, actor, weekId);
    const shift = await tx.shift.findFirst({
      where: { id: shiftId, weekId },
      include: { assignments: true },
    });
    if (!shift) throw new ApiError(404, "Dienst niet gevonden");
    if (b.action === "update" || b.action === "delete") {
      if (shift.assignments.length)
        throw new ApiError(
          409,
          "Verwijder eerst de toewijzingen (ontgrendel indien nodig).",
        );
      if (b.action === "delete")
        await tx.shift.delete({ where: { id: shiftId } });
      else {
        const d = parseDemand(b.demand);
        if (!weekDates(week.isoYear, week.isoWeek).includes(d.date))
          throw new ApiError(400, "Datum buiten week");
        await tx.shift.update({
          where: { id: shiftId },
          data: { ...demandData(d), templateItemId: null },
        });
      }
    } else {
      if (typeof b.userId !== "number" || !validId(b.userId))
        throw new ApiError(400, "Ongeldige medewerker");
      const userId = b.userId,
        assignment = shift.assignments.find((a) => a.userId === userId);
      const input = await loadPlanningInput(tx, week);
      if (b.action === "assign") {
        if (assignment) throw new ApiError(409, "Medewerker is al toegewezen");
        const candidate = { shiftId, userId, locked: false };
        const baseline = new Set(
          validateSchedule(input, input.existing).map(
            (v) => `${v.code}:${v.shiftId}:${v.userId ?? ""}`,
          ),
        );
        const violations = validateSchedule(input, [
          ...input.existing,
          candidate,
        ]).filter(
          (v) =>
            !baseline.has(`${v.code}:${v.shiftId}:${v.userId ?? ""}`) ||
            (v.userId === userId && v.shiftId === shiftId),
        );
        const oldMentor =
          teamIssues(input, input.existing).find(
            (x) => x.shiftId === shiftId && x.code === "MENTOR_COVERAGE",
          )?.missing ?? 0;
        const newMentor =
          teamIssues(input, [...input.existing, candidate]).find(
            (x) => x.shiftId === shiftId && x.code === "MENTOR_COVERAGE",
          )?.missing ?? 0;
        if (
          shift.assignments.length >= shift.requiredCount ||
          violations.length ||
          newMentor > oldMentor
        )
          throw new ApiError(
            409,
            `Niet toegestaan: ${[...new Set([...violations.map((v) => v.code), ...(newMentor > oldMentor ? ["MENTOR_COVERAGE"] : []), ...(shift.assignments.length >= shift.requiredCount ? ["OVER_CAPACITY"] : [])])].join(", ")}`,
          );
        // Do not store an individually invalid candidate or an unaccompanied learner.
        await tx.assignment.create({
          data: { ...candidate, source: "manual" },
        });
      } else {
        if (!assignment) throw new ApiError(404, "Toewijzing niet gevonden");
        if (b.action === "remove") {
          if (assignment.locked)
            throw new ApiError(423, "Ontgrendel de toewijzing eerst");
          const remaining = input.existing.filter(
            (p) => !(p.shiftId === shiftId && p.userId === userId),
          );
          const oldIssue =
            teamIssues(input, input.existing).find(
              (x) => x.shiftId === shiftId && x.code === "MENTOR_COVERAGE",
            )?.missing ?? 0;
          const issue =
            teamIssues(input, remaining).find(
              (x) => x.shiftId === shiftId && x.code === "MENTOR_COVERAGE",
            )?.missing ?? 0;
          if (issue > oldIssue)
            throw new ApiError(
              409,
              "Er blijven leerlingen zonder voldoende begeleiding achter",
            );
          await tx.assignment.delete({ where: { id: assignment.id } });
        } else
          await tx.assignment.update({
            where: { id: assignment.id },
            data: { locked: b.action === "lock" },
          });
      }
    }
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: `ROSTER_${String(b.action).toUpperCase()}`,
        entity: "Shift",
        entityId: shiftId,
        after: {
          ...(typeof b.userId === "number" ? { userId: b.userId } : {}),
        },
      },
    });
    return { ok: true };
  });
}
