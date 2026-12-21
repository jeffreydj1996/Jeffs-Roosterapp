import type { Actor } from "./access";
import { canPlan, canPublish } from "./access";
import { ApiError, mutateCompany } from "./transaction";
import { loadPlanningInput } from "./planning/input";
import { optimize } from "./planning/optimizer";
import { validateSchedule } from "./planning/validator";
import { parseIsoWeek, weekDates } from "./isoWeek";
import { parseDemand, demandData } from "./planning/demand";
import { fingerprint } from "./planning/fingerprint";
import type { Prisma } from "@prisma/client";
export async function recheckActor(
  tx: Prisma.TransactionClient,
  actor: Actor,
  mode: "plan" | "publish",
) {
  const fresh = await tx.user.findFirst({
    where: { id: actor.id, companyId: actor.companyId, active: true },
    select: { id: true, companyId: true, role: true, active: true },
  });
  if (!fresh || !(mode === "plan" ? canPlan(fresh) : canPublish(fresh)))
    throw new ApiError(403, "Onvoldoende rechten");
  return fresh;
}
export async function autoFillWeek(actor: Actor, weekId: number) {
  if (!canPlan(actor)) throw new ApiError(403, "Onvoldoende rechten");
  return mutateCompany(actor.companyId, async (tx) => {
    await recheckActor(tx, actor, "plan");
    const week = await tx.week.findFirst({
      where: { id: weekId, companyId: actor.companyId },
    });
    if (!week) throw new ApiError(404, "Week niet gevonden");
    if (
      week.state !== "DRAFT" ||
      week.lockedAt ||
      (await tx.shift.count({
        where: { weekId: week.id, status: "PUBLISHED" },
      }))
    )
      throw new ApiError(423, "Rooster is vergrendeld");
    const input = await loadPlanningInput(tx, week);
    const result = optimize(input);
    if (
      result.status === "invalid-existing" ||
      result.status === "invalid-result" ||
      result.status === "too-large"
    )
      return { ...result, created: 0 };
    const data = result.assignments.map((a) => ({ ...a, source: "auto" }));
    if (data.length) {
      await tx.assignment.createMany({ data });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          action: "AUTO_FILL",
          entity: "Week",
          entityId: week.id,
          after: {
            engine: result.version,
            created: data.length,
            unfilled: result.unfilled,
            status: result.status,
          },
        },
      });
    }
    return { ...result, created: data.length };
  });
}
export function ensurePublicationAllowed() {
  // Publication is explicitly gated until production policy/security are reviewed.
  const url = new URL(
    process.env.DATABASE_URL || "postgresql://invalid/invalid",
  );
  const localTest =
    process.env.ROOSTERAPP_TEST_DB === "1" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
    /_test$/.test(url.pathname);
  if (!localTest && process.env.ROOSTERAPP_ENABLE_PUBLISH !== "1")
    throw new ApiError(
      423,
      "Publicatie buiten de lokale testomgeving is nog niet vrijgegeven.",
    );
}
export async function publishWeek(actor: Actor, weekParam: string) {
  if (!canPublish(actor)) throw new ApiError(403, "Onvoldoende rechten");
  ensurePublicationAllowed();
  const parsed = parseIsoWeek(weekParam);
  if (!parsed) throw new ApiError(400, "Ongeldige ISO-week");
  return mutateCompany(actor.companyId, async (tx) => {
    await recheckActor(tx, actor, "publish");
    const week = await tx.week.findFirst({
      where: {
        companyId: actor.companyId,
        isoYear: parsed.isoYear,
        isoWeek: parsed.isoWeek,
      },
    });
    if (!week) throw new ApiError(404, "Week niet gevonden");
    if (
      week.state !== "DRAFT" ||
      week.lockedAt ||
      (await tx.shift.count({
        where: { weekId: week.id, status: "PUBLISHED" },
      }))
    )
      throw new ApiError(423, "Rooster is al gepubliceerd of gesloten");
    const input = await loadPlanningInput(tx, week);
    if (!input.shifts.some((s) => s.editable))
      throw new ApiError(409, "Een leeg rooster kan niet worden gepubliceerd");
    const violations = validateSchedule(input, input.existing, {
      requireCoverage: true,
    });
    if (violations.length) return { ok: false, violations };
    if (
      !week.reviewFingerprint ||
      week.reviewFingerprint !== fingerprint(input)
    )
      throw new ApiError(
        409,
        "Stuur het actuele rooster eerst ter review; gegevens kunnen gewijzigd zijn.",
      );
    const now = new Date();
    await tx.shift.updateMany({
      where: { weekId: week.id },
      data: { status: "PUBLISHED" },
    });
    await tx.week.update({
      where: { id: week.id },
      data: { state: "PUBLISHED", publishAt: now, lockedAt: now },
    });
    const { recordRevision } = await import("./roster-review");
    await recordRevision(tx, week, actor.id);
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: "PUBLISH",
        entity: "Week",
        entityId: week.id,
        after: { state: "PUBLISHED", at: now.toISOString() },
      },
    });
    return { ok: true, violations: [] };
  });
}
// Simple manual demand editor; templates and adjustment previews are later work.
export async function createShift(actor: Actor, weekId: number, body: unknown) {
  if (!canPlan(actor)) throw new ApiError(403, "Onvoldoende rechten");
  const data = demandData(parseDemand(body));
  return mutateCompany(actor.companyId, async (tx) => {
    await recheckActor(tx, actor, "plan");
    const week = await tx.week.findFirst({
      where: { id: weekId, companyId: actor.companyId },
    });
    if (!week) throw new ApiError(404, "Week niet gevonden");
    if (week.state !== "DRAFT" || week.lockedAt)
      throw new ApiError(423, "Week is vergrendeld");
    if (
      !weekDates(week.isoYear, week.isoWeek).includes(
        data.date.toISOString().slice(0, 10),
      )
    )
      throw new ApiError(400, "De dienst ligt niet in deze week");
    const shift = await tx.shift.create({ data: { ...data, weekId } });
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: "CREATE_SHIFT",
        entity: "Shift",
        entityId: shift.id,
      },
    });
    return shift;
  });
}
