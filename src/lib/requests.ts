import type { Prisma } from "@prisma/client";
import { canPlan, validId, type Actor } from "./access";
import { ApiError, mutateCompany } from "./transaction";
import { addDays, dateKey, parseDate } from "./isoWeek";
import { interval, localInstant } from "./planning/time";
import { loadPlanningInput } from "./planning/input";
import { validateSchedule } from "./planning/validator";
import { recordRevision } from "./roster-review";
import { ensurePublicationAllowed, recheckActor } from "./rules";

async function active(tx: Prisma.TransactionClient, actor: Actor) {
  const u = await tx.user.findFirst({
    where: { id: actor.id, companyId: actor.companyId, active: true },
  });
  if (!actor.active || !u) throw new ApiError(403, "Onvoldoende rechten");
  return u;
}
async function audit(
  tx: Prisma.TransactionClient,
  actor: Actor,
  entity: string,
  id: number,
  status: string,
) {
  await tx.auditLog.create({
    data: {
      actorId: actor.id,
      action: entity.toUpperCase() + "_" + status,
      entity,
      entityId: id,
    },
  });
}
function id(v: unknown) {
  if (typeof v !== "number" || !validId(v))
    throw new ApiError(400, "Ongeldige selectie");
  return v;
}
export async function leaveRequest(actor: Actor, raw: unknown) {
  const b = raw as Record<string, unknown> | null;
  if (!b) throw new ApiError(400, "Ongeldig verzoek");
  return mutateCompany(actor.companyId, async (tx) => {
    await active(tx, actor);
    if (b.action === "create") {
      const first = typeof b.start === "string" ? parseDate(b.start) : null,
        last = typeof b.end === "string" ? parseDate(b.end) : null;
      if (
        !first ||
        !last ||
        last < first ||
        last.getTime() - first.getTime() > 366 * 86400000
      )
        throw new ApiError(
          400,
          "Kies een geldige verlofperiode (maximaal één jaar).",
        );
      const a = localInstant(dateKey(first), "00:00"),
        z = localInstant(dateKey(addDays(last, 1)), "00:00");
      if (a === null || z === null || z <= Date.now())
        throw new ApiError(
          400,
          "Kies een verlofperiode die nog niet verstreken is.",
        );
      const start = new Date(a),
        end = new Date(z);
      if (
        await tx.leave.findFirst({
          where: {
            userId: actor.id,
            status: { in: ["PENDING", "APPROVED"] },
            start: { lt: end },
            end: { gt: start },
          },
        })
      )
        throw new ApiError(409, "Er is al een overlappend verlofverzoek.");
      const row = await tx.leave.create({
        data: {
          userId: actor.id,
          type: "VERLOF",
          start,
          end,
          status: "PENDING",
        },
      });
      await audit(tx, actor, "Leave", row.id, "PENDING");
      return { ok: true };
    }
    const row = await tx.leave.findFirst({
      where: { id: id(b.id), user: { companyId: actor.companyId } },
    });
    if (!row) throw new ApiError(404, "Verzoek niet gevonden");
    if (row.status !== "PENDING")
      throw new ApiError(409, "Verzoek is al behandeld");
    if (b.action === "cancel") {
      if (row.userId !== actor.id)
        throw new ApiError(404, "Verzoek niet gevonden");
    } else {
      await recheckActor(tx, actor, "plan");
      if (row.userId === actor.id)
        throw new ApiError(403, "Je kunt je eigen verzoek niet beoordelen");
      if (b.action !== "approve" && b.action !== "reject")
        throw new ApiError(400, "Ongeldige actie");
    }
    if (b.action === "approve") {
      const assignments = await tx.assignment.findMany({
        where: {
          userId: row.userId,
          shift: {
            week: { companyId: actor.companyId },
            date: { gte: addDays(row.start, -2), lte: addDays(row.end, 1) },
          },
        },
        include: { shift: true },
      });
      if (
        assignments.some(({ shift: s }) => {
          const i = interval(dateKey(s.date), s.start, s.end, s.breakMinutes);
          return (
            !i || (i.start < row.end.getTime() && row.start.getTime() < i.end)
          );
        })
      )
        throw new ApiError(
          409,
          "Er staat een dienst in deze periode. Los de bezetting eerst op; er wordt niets automatisch verwijderd.",
        );
    }
    const status =
      b.action === "approve"
        ? "APPROVED"
        : b.action === "cancel"
          ? "CANCELLED"
          : "REJECTED";
    await tx.leave.update({ where: { id: row.id }, data: { status } });
    await audit(tx, actor, "Leave", row.id, status);
    return { ok: true };
  });
}
async function ownAssignment(
  tx: Prisma.TransactionClient,
  companyId: number,
  userId: number,
  assignmentId: number,
) {
  const assignment = await tx.assignment.findFirst({
    where: {
      id: assignmentId,
      userId,
      locked: false,
      user: { companyId, active: true, planningEnabled: true },
      shift: { status: "PUBLISHED", week: { companyId, state: "PUBLISHED" } },
    },
    include: { shift: { include: { week: true } } },
  });
  const i =
    assignment &&
    interval(
      dateKey(assignment.shift.date),
      assignment.shift.start,
      assignment.shift.end,
      assignment.shift.breakMinutes,
    );
  if (!assignment || !i || i.start <= Date.now())
    throw new ApiError(
      409,
      "Dienst is niet meer beschikbaar voor ruil (vastgezet, verstreken of gewijzigd).",
    );
  return assignment;
}
export async function swapRequest(actor: Actor, raw: unknown) {
  const b = raw as Record<string, unknown> | null;
  if (!b) throw new ApiError(400, "Ongeldig verzoek");
  return mutateCompany(actor.companyId, async (tx) => {
    await active(tx, actor);
    if (b.action === "create") {
      const from = await ownAssignment(
          tx,
          actor.companyId,
          actor.id,
          id(b.assignmentId),
        ),
        colleague = id(b.colleagueId);
      if (
        colleague === actor.id ||
        !(await tx.assignment.findFirst({
          where: {
            userId: colleague,
            locked: false,
            user: {
              companyId: actor.companyId,
              active: true,
              planningEnabled: true,
            },
            shift: {
              weekId: from.shift.weekId,
              status: "PUBLISHED",
              id: { not: from.shiftId },
            },
          },
        }))
      )
        throw new ApiError(
          400,
          "Kies een collega met een andere gepubliceerde dienst in deze week.",
        );
      if (
        await tx.swapRequest.findFirst({
          where: {
            companyId: actor.companyId,
            requesterAssignmentId: from.id,
            status: {
              in: ["PENDING_COLLEAGUE", "PENDING_REQUESTER", "PENDING_MANAGER"],
            },
          },
        })
      )
        throw new ApiError(409, "Voor deze dienst loopt al een ruilverzoek.");
      const row = await tx.swapRequest.create({
        data: {
          companyId: actor.companyId,
          weekId: from.shift.weekId,
          requesterId: actor.id,
          counterpartyId: colleague,
          requesterAssignmentId: from.id,
          requesterShiftId: from.shiftId,
        },
      });
      await audit(tx, actor, "SwapRequest", row.id, row.status);
      return { ok: true };
    }
    const row = await tx.swapRequest.findFirst({
      where: { id: id(b.id), companyId: actor.companyId },
    });
    if (!row) throw new ApiError(404, "Verzoek niet gevonden");
    const participant = [row.requesterId, row.counterpartyId].includes(
      actor.id,
    );
    if (!participant && !canPlan(actor))
      throw new ApiError(404, "Verzoek niet gevonden");
    if (
      !["PENDING_COLLEAGUE", "PENDING_REQUESTER", "PENDING_MANAGER"].includes(
        row.status,
      )
    )
      throw new ApiError(409, "Verzoek is al behandeld");
    const finish = async (
      status: string,
      data: Prisma.SwapRequestUpdateInput = {},
    ) => {
      await tx.swapRequest.update({
        where: { id: row.id },
        data: { ...data, status },
      });
      await audit(tx, actor, "SwapRequest", row.id, status);
      return { ok: true };
    };
    if (b.action === "cancel" && participant) return finish("CANCELLED");
    if (b.action === "decline" && participant) return finish("REJECTED");
    if (
      b.action === "offer" &&
      row.status === "PENDING_COLLEAGUE" &&
      actor.id === row.counterpartyId
    ) {
      const from = await ownAssignment(
        tx,
        actor.companyId,
        row.requesterId,
        row.requesterAssignmentId,
      );
      const to = await ownAssignment(
        tx,
        actor.companyId,
        actor.id,
        id(b.assignmentId),
      );
      if (
        to.shift.weekId !== row.weekId ||
        from.shift.weekId !== row.weekId ||
        to.shiftId === from.shiftId ||
        from.shiftId !== row.requesterShiftId
      )
        throw new ApiError(409, "Kies een andere dienst in dezelfde week.");
      return finish("PENDING_REQUESTER", {
        counterpartyAssignmentId: to.id,
        counterpartyShiftId: to.shiftId,
      });
    }
    if (!row.counterpartyAssignmentId || !row.counterpartyShiftId)
      throw new ApiError(409, "De collega heeft nog geen dienst aangeboden.");
    if (
      b.action === "accept" &&
      actor.id === row.requesterId &&
      row.status === "PENDING_REQUESTER"
    ) {
      await ownAssignment(
        tx,
        actor.companyId,
        row.requesterId,
        row.requesterAssignmentId,
      );
      await ownAssignment(
        tx,
        actor.companyId,
        row.counterpartyId,
        row.counterpartyAssignmentId,
      );
      return finish("PENDING_MANAGER");
    }
    if (
      participant ||
      row.status !== "PENDING_MANAGER" ||
      !["approve", "reject"].includes(String(b.action))
    )
      throw new ApiError(403, "Deze actie is niet toegestaan");
    await recheckActor(tx, actor, "plan");
    if (b.action === "reject") return finish("REJECTED");
    ensurePublicationAllowed();
    const from = await ownAssignment(
      tx,
      actor.companyId,
      row.requesterId,
      row.requesterAssignmentId,
    );
    const to = await ownAssignment(
      tx,
      actor.companyId,
      row.counterpartyId,
      row.counterpartyAssignmentId,
    );
    if (
      from.shift.weekId !== row.weekId ||
      to.shift.weekId !== row.weekId ||
      from.shiftId !== row.requesterShiftId ||
      to.shiftId !== row.counterpartyShiftId ||
      from.shiftId === to.shiftId
    )
      throw new ApiError(409, "Ruildiensten zijn gewijzigd.");
    let week = from.shift.week;
    const input = await loadPlanningInput(tx, week);
    const preserved = input.existing.filter(
      (p) =>
        !(p.shiftId === from.shiftId && p.userId === from.userId) &&
        !(p.shiftId === to.shiftId && p.userId === to.userId),
    );
    const proposed = [
      ...preserved,
      { shiftId: from.shiftId, userId: to.userId, locked: false },
      { shiftId: to.shiftId, userId: from.userId, locked: false },
    ];
    const violations = validateSchedule(
      { ...input, existing: preserved },
      proposed,
      { requireCoverage: true },
    );
    if (violations.length)
      throw new ApiError(
        409,
        "Ruil niet toegestaan: " +
          [...new Set(violations.map((v) => v.code))].join(", "),
      );
    if (week.revision === 0) week = await recordRevision(tx, week, actor.id);
    await tx.assignment.update({
      where: { id: from.id },
      data: { userId: to.userId, source: "swap" },
    });
    await tx.assignment.update({
      where: { id: to.id },
      data: { userId: from.userId, source: "swap" },
    });
    await recordRevision(tx, week, actor.id);
    return finish("APPROVED");
  });
}
