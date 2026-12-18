import { parseEntries } from "./availability";
import {
  addDays,
  dateKey,
  getIsoWeek,
  getIsoYear,
  isoWeekStart,
  weekDates,
} from "./isoWeek";
import type { Actor } from "./access";
import prisma from "./db";
import { ApiError, mutateCompany } from "./transaction";
export async function ownedAvailability(actor: Actor, id: number) {
  if (!actor.active) throw new ApiError(401, "Niet ingelogd");
  const record = await prisma.availabilityWeek.findFirst({
    where: {
      id,
      userId: actor.id,
      user: { active: true, companyId: actor.companyId },
      week: { companyId: actor.companyId },
    },
    include: { items: true, week: true },
  });
  if (!record) throw new ApiError(404, "Beschikbaarheid niet gevonden");
  return record;
}
export async function submitAvailability(
  actor: Actor,
  id: number,
  raw: unknown,
) {
  return mutateCompany(actor.companyId, async (tx) => {
    const record = await tx.availabilityWeek.findFirst({
      where: {
        id,
        userId: actor.id,
        user: { active: true, companyId: actor.companyId },
        week: { companyId: actor.companyId },
      },
      include: { week: true },
    });
    if (!actor.active || !record)
      throw new ApiError(404, "Beschikbaarheid niet gevonden");
    if (record.week.state !== "DRAFT" || record.week.lockedAt)
      throw new ApiError(423, "Beschikbaarheid is vergrendeld");
    const entries = parseEntries(raw, record.week.isoYear, record.week.isoWeek);
    if (!entries)
      throw new ApiError(
        400,
        "Vul alle zeven dagen in met geldige tijden binnen deze week.",
      );
    await tx.availabilityItem.deleteMany({ where: { weekAvailId: id } });
    await tx.availabilityItem.createMany({
      data: entries.map((e) => ({
        weekAvailId: id,
        date: new Date(e.date + "T00:00:00Z"),
        type: e.type,
        time: e.time,
      })),
    });
    await tx.availabilityWeek.update({
      where: { id },
      data: { submittedAt: new Date(), source: "employee" },
    });
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: "AVAILABILITY_SUBMITTED",
        entity: "AvailabilityWeek",
        entityId: id,
      },
    });
    return { ok: true };
  });
}
export async function copyAvailability(actor: Actor, id: number) {
  const { week } = await ownedAvailability(actor, id);
  if (week.state !== "DRAFT" || week.lockedAt)
    throw new ApiError(423, "Beschikbaarheid is vergrendeld");
  const previous = addDays(isoWeekStart(week.isoYear, week.isoWeek), -7);
  const record = await prisma.availabilityWeek.findFirst({
    where: {
      userId: actor.id,
      submittedAt: { not: null },
      week: {
        companyId: actor.companyId,
        isoYear: getIsoYear(previous),
        isoWeek: getIsoWeek(previous),
      },
    },
    include: { items: true },
  });
  if (!record)
    throw new ApiError(
      404,
      "Geen ingediende beschikbaarheid van vorige week gevonden.",
    );
  const dates = weekDates(week.isoYear, week.isoWeek);
  const input = record.items.map((i) => ({
    date: dateKey(i.date),
    type: i.type,
    time: i.time,
  }));
  const parsed = parseEntries(
    input,
    getIsoYear(previous),
    getIsoWeek(previous),
  );
  if (!parsed) throw new ApiError(409, "De vorige week is onvolledig.");
  return { entries: parsed.map((entry, i) => ({ ...entry, date: dates[i] })) };
}
