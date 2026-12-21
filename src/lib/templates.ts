import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { canPlan, canPublish, validId, type Actor } from "./access";
import { mutateCompany, ApiError } from "./transaction";
import { draftWeek } from "./roster-editor";
import { recheckActor } from "./rules";
import { dateKey, weekDates } from "./isoWeek";
import {
  demandKey,
  parseDemand,
  demandData,
  type Demand,
} from "./planning/demand";
export async function saveWeekTemplate(
  actor: Actor,
  weekId: number,
  name: unknown,
) {
  if (!canPublish(actor))
    throw new ApiError(403, "Alleen beheer kan templates opslaan");
  if (typeof name !== "string" || !name.trim() || name.trim().length > 100)
    throw new ApiError(400, "Geef de template een naam (max. 100 tekens)");
  const clean = name.trim();
  return mutateCompany(actor.companyId, async (tx) => {
    await recheckActor(tx, actor, "publish");
    const week = await tx.week.findFirst({
      where: { id: weekId, companyId: actor.companyId },
      include: { shifts: { orderBy: { id: "asc" } } },
    });
    if (!week) throw new ApiError(404, "Week niet gevonden");
    if (!week.shifts.length || week.shifts.length > 200)
      throw new ApiError(400, "Template moet 1–200 diensten bevatten");
    if (
      await tx.shiftTemplateWeek.findFirst({
        where: {
          companyId: actor.companyId,
          name: { equals: clean, mode: "insensitive" },
        },
      })
    )
      throw new ApiError(409, "Naam bestaat al");
    const dates = weekDates(week.isoYear, week.isoWeek),
      seen = new Set<string>();
    const items = week.shifts.map((s) => {
      const d = parseDemand({
        ...s,
        date: dateKey(s.date),
        requiredSkills: s.requiredSkills ?? [],
      });
      const dayOfWeek = dates.indexOf(d.date) + 1;
      if (dayOfWeek < 1) throw new ApiError(409, "Dienst buiten week");
      const key = demandKey(d);
      if (seen.has(key))
        throw new ApiError(
          409,
          "Dubbele identieke diensten: combineer het aantal plaatsen eerst",
        );
      seen.add(key);
      return {
        dayOfWeek,
        role: d.role,
        start: d.start,
        end: d.end,
        minCount: d.requiredCount,
        maxCount: d.requiredCount,
        requiredSkills: d.requiredSkills,
        breakMinutes: d.breakMinutes,
        minLeaders: d.minLeaders,
        mentorCapacity: d.mentorCapacity,
      };
    });
    const template = await tx.shiftTemplateWeek.create({
      data: {
        companyId: actor.companyId,
        name: clean,
        items: { create: items },
      },
      select: { id: true, name: true },
    });
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: "TEMPLATE_CREATED",
        entity: "ShiftTemplateWeek",
        entityId: template.id,
      },
    });
    return template;
  });
}
function readInput(raw: unknown) {
  const b = raw as Record<string, unknown> | null;
  if (
    !b ||
    typeof b.templateId !== "number" ||
    !validId(b.templateId) ||
    !Array.isArray(b.dates) ||
    b.dates.length < 1 ||
    b.dates.length > 7 ||
    b.dates.some((d) => typeof d !== "string") ||
    new Set(b.dates).size !== b.dates.length ||
    (b.mode !== "append" && b.mode !== "replace")
  )
    throw new ApiError(400, "Ongeldige templatekeuze");
  return {
    templateId: b.templateId,
    dates: (b.dates as string[]).slice().sort(),
    mode: b.mode as "append" | "replace",
    token: b.token,
  };
}
async function calculate(
  tx: Prisma.TransactionClient,
  actor: Actor,
  weekId: number,
  options: ReturnType<typeof readInput>,
) {
  const week = await draftWeek(tx, actor, weekId),
    dates = weekDates(week.isoYear, week.isoWeek);
  if (options.dates.some((d) => !dates.includes(d)))
    throw new ApiError(400, "Datum buiten week");
  const template = await tx.shiftTemplateWeek.findFirst({
    where: { id: options.templateId, companyId: actor.companyId },
    include: { items: { orderBy: { id: "asc" } } },
  });
  if (!template) throw new ApiError(404, "Template niet gevonden");
  const target = await tx.shift.findMany({
    where: {
      weekId,
      date: { in: options.dates.map((d) => new Date(d + "T00:00:00Z")) },
    },
    include: {
      assignments: {
        select: { id: true, locked: true, userId: true },
        orderBy: { id: "asc" },
      },
    },
    orderBy: { id: "asc" },
  });
  const planned: { demand: Demand; templateItemId: number }[] = [],
    keys = new Set<string>();
  for (const row of template.items) {
    if (row.dayOfWeek < 1 || row.dayOfWeek > 7)
      throw new ApiError(400, "Template bevat ongeldige dag");
    const date = dates[row.dayOfWeek - 1];
    if (!options.dates.includes(date)) continue;
    const demand = parseDemand({
      date,
      role: row.role,
      start: row.start,
      end: row.end,
      requiredCount: row.minCount,
      breakMinutes: row.breakMinutes,
      requiredSkills: row.requiredSkills ?? [],
      minLeaders: row.minLeaders,
      mentorCapacity: row.mentorCapacity,
    });
    const key = demandKey(demand);
    if (keys.has(key))
      throw new ApiError(409, "Template bevat dubbele diensten");
    keys.add(key);
    planned.push({ demand, templateItemId: row.id });
  }
  // Replace only dates for which the selected template actually defines shifts, never silent deletion.
  const affected = new Set(planned.map((p) => p.demand.date));
  const existingKeys = new Set(
    target.map((s) => {
      try {
        return demandKey(
          parseDemand({
            ...s,
            date: dateKey(s.date),
            requiredSkills: s.requiredSkills ?? [],
          }),
        );
      } catch {
        return "invalid:" + s.id;
      }
    }),
  );
  const remove =
    options.mode === "replace"
      ? target.filter((s) => affected.has(dateKey(s.date)))
      : [];
  const blocked = remove.some((s) => s.assignments.length > 0);
  const add = planned.filter(
    (p) => options.mode === "replace" || !existingKeys.has(demandKey(p.demand)),
  );
  if (planned.length > 200) throw new ApiError(400, "Template te groot");
  const skipped = planned.length - add.length;
  const token = createHash("sha256")
    .update(
      JSON.stringify({
        weekId,
        options: {
          templateId: options.templateId,
          dates: options.dates,
          mode: options.mode,
        },
        target,
        template,
        add,
        remove: remove.map((s) => s.id),
      }),
    )
    .digest("hex");
  return { token, blocked, add, remove, skipped, template: template.name };
}
export async function applyTemplate(
  actor: Actor,
  weekId: number,
  raw: unknown,
  commit = false,
) {
  if (!canPlan(actor)) throw new ApiError(403, "Onvoldoende rechten");
  const options = readInput(raw);
  return mutateCompany(actor.companyId, async (tx) => {
    const result = await calculate(tx, actor, weekId, options);
    const preview = {
      token: result.token,
      blocked: result.blocked,
      template: result.template,
      add: result.add.map((p) => p.demand),
      remove: result.remove.map((s) => ({
        date: dateKey(s.date),
        role: s.role,
        start: s.start,
        end: s.end,
      })),
      skipped: result.skipped,
    };
    if (!commit) return preview;
    if (options.token !== result.token)
      throw new ApiError(
        409,
        "Rooster of template is gewijzigd. Maak opnieuw een preview.",
      );
    if (result.blocked)
      throw new ApiError(
        409,
        "Vervangen is niet toegestaan: er bestaan toewijzingen op deze dagen.",
      );
    if (result.remove.length)
      await tx.shift.deleteMany({
        where: { id: { in: result.remove.map((s) => s.id) }, weekId },
      });
    if (result.add.length)
      await tx.shift.createMany({
        data: result.add.map((p) => ({
          ...demandData(p.demand),
          templateItemId: p.templateItemId,
          weekId,
        })),
      });
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: "TEMPLATE_APPLIED",
        entity: "Week",
        entityId: weekId,
        after: {
          templateId: options.templateId,
          mode: options.mode,
          added: result.add.length,
          removed: result.remove.length,
          dates: options.dates,
        },
      },
    });
    return { ...preview, applied: true };
  });
}
