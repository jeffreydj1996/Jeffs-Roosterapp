import type { Prisma, Week } from "@prisma/client";
import { canPlan, type Actor } from "./access";
import { ApiError, mutateCompany } from "./transaction";
import { draftWeek } from "./roster-editor";
import { loadPlanningInput } from "./planning/input";
import { fingerprint } from "./planning/fingerprint";
import { validateSchedule } from "./planning/validator";
import type { Placement } from "./planning/types";
import { optimize } from "./planning/optimizer";
export async function requestReview(actor: Actor, weekId: number) {
  if (!canPlan(actor)) throw new ApiError(403, "Onvoldoende rechten");
  return mutateCompany(actor.companyId, async (tx) => {
    const week = await draftWeek(tx, actor, weekId),
      input = await loadPlanningInput(tx, week);
    if (!input.shifts.some((s) => s.editable))
      throw new ApiError(409, "Een leeg rooster kan niet ter review.");
    const violations = validateSchedule(input, input.existing, {
      requireCoverage: true,
    });
    if (violations.length) return { ok: false, violations };
    await tx.week.update({
      where: { id: weekId },
      data: {
        reviewRequestedAt: new Date(),
        reviewRequestedById: actor.id,
        reviewFingerprint: fingerprint(input),
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: "REQUEST_REVIEW",
        entity: "Week",
        entityId: weekId,
      },
    });
    return { ok: true, violations: [] };
  });
}
export async function recordRevision(
  tx: Prisma.TransactionClient,
  week: Week,
  actorId: number,
) {
  const snapshot = await tx.shift.findMany({
    where: { weekId: week.id },
    orderBy: { id: "asc" },
    select: {
      id: true,
      date: true,
      role: true,
      start: true,
      end: true,
      breakMinutes: true,
      requiredCount: true,
      minLeaders: true,
      mentorCapacity: true,
      requiredSkills: true,
      assignments: {
        orderBy: { id: "asc" },
        select: { id: true, userId: true, locked: true, source: true },
      },
    },
  });
  const version = week.revision + 1;
  await tx.rosterRevision.create({
    data: {
      weekId: week.id,
      actorId,
      version,
      snapshot: snapshot.map((s) => ({
        ...s,
        date: s.date.toISOString(),
        requiredSkills: s.requiredSkills,
      })),
    },
  });
  return tx.week.update({
    where: { id: week.id },
    data: { revision: version },
  });
}
const key = (p: { shiftId: number; userId: number }) =>
  `${p.shiftId}:${p.userId}`;
export async function recalculateWeek(
  actor: Actor,
  weekId: number,
  token?: string,
) {
  if (!canPlan(actor)) throw new ApiError(403, "Onvoldoende rechten");
  return mutateCompany(actor.companyId, async (tx) => {
    const week = await draftWeek(tx, actor, weekId),
      input = await loadPlanningInput(tx, week);
    const auto = await tx.assignment.findMany({
      where: { shift: { weekId }, source: "auto", locked: false },
      orderBy: { id: "asc" },
    });
    const autoKeys = new Set(auto.map(key));
    const preserved = input.existing.filter((p) => !autoKeys.has(key(p)));
    const result = optimize({ ...input, existing: preserved });
    const blocked = [
      "invalid-existing",
      "invalid-result",
      "too-large",
    ].includes(result.status);
    const newKeys = new Set(result.assignments.map(key));
    const remove = blocked ? [] : auto.filter((a) => !newKeys.has(key(a)));
    const add = blocked
      ? []
      : result.assignments.filter((p) => !autoKeys.has(key(p)));
    const previewToken = fingerprint({
      input,
      auto,
      add,
      remove,
      status: result.status,
    });
    const details = (p: { shiftId: number; userId: number }) => {
      const s = input.shifts.find((s) => s.id === p.shiftId)!;
      return {
        userId: p.userId,
        shiftId: p.shiftId,
        date: s.date,
        role: s.role,
        start: s.start,
        end: s.end,
      };
    };
    if (token !== undefined) {
      if (blocked || token !== previewToken)
        throw new ApiError(
          409,
          "Voorbeeld is gewijzigd of ongeldig. Bereken opnieuw.",
        );
      if (!add.length && !remove.length)
        throw new ApiError(409, "Geen wijzigingen om toe te passen.");
      const violations = validateSchedule({ ...input, existing: preserved }, [
        ...preserved,
        ...result.assignments,
      ]);
      if (violations.length)
        throw new ApiError(409, "Herberekening is niet geldig.");
      await tx.assignment.deleteMany({
        where: { id: { in: remove.map((a) => a.id) } },
      });
      if (add.length)
        await tx.assignment.createMany({
          data: add.map((a) => ({ ...a, source: "auto" })),
        });
      const updatedInput = await loadPlanningInput(tx, week);
      const updatedAuto = await tx.assignment.findMany({
        where: { shift: { weekId }, source: "auto", locked: false },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          action: "RECALCULATE",
          entity: "Week",
          entityId: weekId,
          before: {
            remove: remove.map((a) => ({
              shiftId: a.shiftId,
              userId: a.userId,
              locked: false,
            })),
            add: add.map((a) => ({
              shiftId: a.shiftId,
              userId: a.userId,
              locked: false,
            })),
          },
          after: {
            undoFingerprint: fingerprint({
              input: updatedInput,
              auto: updatedAuto,
            }),
            removed: remove.length,
            added: add.length,
            engine: result.version,
          },
        },
      });
    }
    return {
      token: previewToken,
      blocked,
      status: result.status,
      violations: result.violations,
      unfilled: result.unfilled,
      remove: remove.map(details),
      add: add.map(details),
      protected: preserved.filter((p) =>
        input.shifts.some((s) => s.id === p.shiftId && s.editable),
      ).length,
    };
  });
}

// One-step undo is intentionally conservative: only the last applied recalculation,
// and only if its exact planning context still holds and restoring it is valid.
export async function undoRecalculation(actor: Actor, weekId: number) {
  if (!canPlan(actor)) throw new ApiError(403, "Onvoldoende rechten");
  return mutateCompany(actor.companyId, async (tx) => {
    const week = await draftWeek(tx, actor, weekId),
      input = await loadPlanningInput(tx, week);
    const latest = await tx.auditLog.findFirst({
      where: {
        entity: "Week",
        entityId: weekId,
        action: { in: ["RECALCULATE", "RECALCULATE_UNDO"] },
      },
      orderBy: [{ at: "desc" }, { id: "desc" }],
    });
    const details = latest?.before as {
      add: Placement[];
      remove: Placement[];
    } | null;
    const after = latest?.after as { undoFingerprint?: string } | null;
    if (
      latest?.action !== "RECALCULATE" ||
      !details ||
      !Array.isArray(details.add) ||
      !Array.isArray(details.remove)
    )
      throw new ApiError(
        409,
        "Geen toegepaste herberekening om ongedaan te maken.",
      );
    const auto = await tx.assignment.findMany({
      where: { shift: { weekId }, source: "auto", locked: false },
    });
    if (after?.undoFingerprint !== fingerprint({ input, auto }))
      throw new ApiError(
        409,
        "Rooster of invoer is gewijzigd. Ongedaan maken is niet veilig.",
      );
    const added = new Set(details.add.map(key)),
      addedRows = auto.filter((a) => added.has(key(a)));
    if (addedRows.length !== details.add.length)
      throw new ApiError(409, "Ongedaan maken is niet veilig.");
    const preserved = input.existing.filter((p) => !added.has(key(p)));
    const proposed = [...preserved, ...details.remove];
    if (validateSchedule({ ...input, existing: preserved }, proposed).length)
      throw new ApiError(
        409,
        "Het vorige rooster voldoet niet meer aan de regels.",
      );
    await tx.assignment.deleteMany({
      where: { id: { in: addedRows.map((a) => a.id) } },
    });
    if (details.remove.length)
      await tx.assignment.createMany({
        data: details.remove.map((p) => ({
          shiftId: p.shiftId,
          userId: p.userId,
          locked: false,
          source: "auto",
        })),
      });
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: "RECALCULATE_UNDO",
        entity: "Week",
        entityId: weekId,
        after: { restored: details.remove.length, removed: details.add.length },
      },
    });
    return { ok: true };
  });
}
