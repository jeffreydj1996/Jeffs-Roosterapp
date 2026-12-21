import { canPublish, type Actor } from "./access";
import { normalizeEmail } from "./auth-adapter";
import { parseDate } from "./isoWeek";
import { mutateCompany, ApiError } from "./transaction";
import {
  minutesOf,
  availabilityTypes,
  type AvailabilityType,
} from "./availability";
const asObject = (value: unknown) =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
function parseList(value: unknown) {
  if (
    !Array.isArray(value) ||
    value.length > 40 ||
    value.some((v) => typeof v !== "string" || !v.trim() || v.length > 80)
  )
    throw new ApiError(400, "Ongeldige werkrollen of kwalificaties");
  return [...new Set(value.map((v) => (v as string).trim()))];
}
function limit(value: unknown, max: number, min = 0) {
  if (value === null) return null;
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < min ||
    value > max
  )
    throw new ApiError(400, "Ongeldige contractgrens");
  return value;
}
function optionalDate(value: unknown) {
  if (value === null) return null;
  if (typeof value !== "string" || !parseDate(value))
    throw new ApiError(400, "Ongeldige contractdatum");
  return parseDate(value);
}
export async function saveProfile(
  actor: Actor,
  id: number | null,
  value: unknown,
) {
  if (!canPublish(actor)) throw new ApiError(403, "Onvoldoende rechten");
  const b = asObject(value);
  if (!b) throw new ApiError(400, "Ongeldige invoer");
  if (
    typeof b.name !== "string" ||
    !b.name.trim() ||
    b.name.length > 150 ||
    typeof b.active !== "boolean" ||
    typeof b.planningEnabled !== "boolean"
  )
    throw new ApiError(400, "Ongeldig profiel");
  const workRoles = parseList(b.workRoles),
    skills = parseList(b.skills),
    contractStart = optionalDate(b.contractStart),
    contractEnd = optionalDate(b.contractEnd),
    targetWeeklyMinutes = limit(b.targetWeeklyMinutes, 10080),
    maxWeeklyMinutes = limit(b.maxWeeklyMinutes, 10080, 1),
    maxDailyMinutes = limit(b.maxDailyMinutes, 1440, 1),
    minRestMinutes = limit(b.minRestMinutes, 10080);
  if (contractEnd && (!contractStart || contractEnd < contractStart))
    throw new ApiError(400, "Contracteinde vóór contractstart");
  if (
    b.planningEnabled &&
    (!workRoles.length ||
      !contractStart ||
      targetWeeklyMinutes === null ||
      maxWeeklyMinutes === null ||
      maxDailyMinutes === null ||
      minRestMinutes === null ||
      targetWeeklyMinutes > maxWeeklyMinutes)
  )
    throw new ApiError(
      400,
      "Voor inzetbaarheid moeten rollen, contractstart en alle grenzen zijn ingevuld.",
    );
  if (!Array.isArray(b.fixed) || b.fixed.length > 7)
    throw new ApiError(400, "Ongeldig vast patroon");
  const fixed: {
    weekday: number;
    type: AvailabilityType;
    time: string | null;
  }[] = [];
  for (const x of b.fixed) {
    const f = asObject(x);
    if (
      !f ||
      typeof f.weekday !== "number" ||
      !Number.isInteger(f.weekday) ||
      f.weekday < 1 ||
      f.weekday > 7 ||
      fixed.some((i) => i.weekday === f.weekday) ||
      !availabilityTypes.includes(f.type as AvailabilityType)
    )
      throw new ApiError(400, "Ongeldig vast patroon");
    const timed = f.type === "FROM" || f.type === "UNTIL";
    const m = minutesOf(f.time);
    if (timed && (m === null || m % 30 !== 0))
      throw new ApiError(400, "Ongeldige vaste tijd");
    fixed.push({
      weekday: f.weekday,
      type: f.type as AvailabilityType,
      time: timed ? (f.time as string) : null,
    });
  }
  for (const key of ["isMentor", "requiresMentor", "isShiftleader"]) {
    if (b[key] !== undefined && typeof b[key] !== "boolean")
      throw new ApiError(400, "Ongeldige teamkwalificatie");
  }
  if (b.isMentor === true && b.requiresMentor === true)
    throw new ApiError(
      400,
      "Een leerling kan niet tegelijk als mentor worden ingezet",
    );
  const data = {
    name: b.name.trim(),
    active: b.active,
    planningEnabled: b.planningEnabled,
    workRoles,
    skills,
    contractStart,
    contractEnd,
    targetWeeklyMinutes,
    maxWeeklyMinutes,
    maxDailyMinutes,
    minRestMinutes,
    ...(typeof b.isMentor === "boolean" ? { isMentor: b.isMentor } : {}),
    ...(typeof b.isShiftleader === "boolean"
      ? { isShiftleader: b.isShiftleader }
      : {}),
    ...(typeof b.requiresMentor === "boolean"
      ? { requiresMentor: b.requiresMentor }
      : {}),
  };
  let email = "";
  if (id === null) {
    try {
      if (typeof b.email !== "string") throw new Error();
      email = normalizeEmail(b.email);
    } catch {
      throw new ApiError(400, "Ongeldig e-mailadres");
    }
  }
  return mutateCompany(actor.companyId, async (tx) => {
    const fresh = await tx.user.findFirst({
      where: { id: actor.id, companyId: actor.companyId, active: true },
      select: { id: true, companyId: true, role: true, active: true },
    });
    if (!fresh || !canPublish(fresh))
      throw new ApiError(403, "Onvoldoende rechten");
    let profile;
    if (id !== null) {
      const old = await tx.user.findFirst({
        where: { id, companyId: actor.companyId },
      });
      if (!old) throw new ApiError(404, "Medewerker niet gevonden");
      if (
        (data.isMentor ?? old.isMentor) &&
        (data.requiresMentor ?? old.requiresMentor)
      )
        throw new ApiError(400, "Een leerling kan niet tegelijk mentor zijn");
      if (
        data.active !== old.active &&
        (old.id === actor.id ||
          old.role === "OWNER" ||
          (old.role === "ADMIN" && fresh.role !== "OWNER"))
      )
        throw new ApiError(403, "Deze accountstatus mag je niet wijzigen");
      profile = await tx.user.update({ where: { id }, data });
      if (!data.active) await tx.session.deleteMany({ where: { userId: id } });
    } else {
      if (await tx.user.findUnique({ where: { email } }))
        throw new ApiError(409, "Dit account bestaat al");
      profile = await tx.user.create({
        data: { ...data, email, companyId: actor.companyId, role: "EMPLOYEE" },
      });
    }
    await tx.fixedAvailability.deleteMany({ where: { userId: profile.id } });
    if (fixed.length)
      await tx.fixedAvailability.createMany({
        data: fixed.map((f) => ({ ...f, userId: profile.id })),
      });
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: id === null ? "INVITE_ACCOUNT" : "UPDATE_PROFILE",
        entity: "User",
        entityId: profile.id,
      },
    });
    return { id: profile.id };
  });
}
