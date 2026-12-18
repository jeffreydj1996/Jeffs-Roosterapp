import type { PrismaClient, UserRole } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { weekDates } from "../src/lib/isoWeek";
export async function makeFixture(db: PrismaClient) {
  const key = randomUUID().slice(0, 12),
    company = await db.company.create({
      data: { name: `Fictief testrestaurant ${key}` },
    });
  const create = (
    name: string,
    role: UserRole,
    enabled: boolean,
    index: number,
  ) =>
    db.user.create({
      data: {
        name,
        email: `${key}-${index}@example.test`,
        role,
        companyId: company.id,
        planningEnabled: enabled,
        workRoles: enabled
          ? index % 3 === 0
            ? ["bediening", "bar"]
            : ["bediening"]
          : [],
        skills: enabled ? ["sluiten"] : [],
        contractStart: enabled ? new Date("2026-01-01") : null,
        targetWeeklyMinutes: enabled ? 1200 : null,
        maxWeeklyMinutes: enabled ? 2400 : null,
        maxDailyMinutes: enabled ? 720 : null,
        minRestMinutes: enabled ? 660 : null,
        fixedAvailability: enabled
          ? {
              create: Array.from({ length: 7 }, (_, i) => ({
                weekday: i + 1,
                type: "ALL_DAY",
              })),
            }
          : undefined,
      },
    });
  const admin = await create("Testbeheerder", "ADMIN", false, 100),
    manager = await create("Testplanner", "MANAGER", true, 0);
  const team = await Promise.all(
    Array.from({ length: 11 }, (_, i) =>
      create(`Testmedewerker ${i + 1}`, "EMPLOYEE", true, i + 1),
    ),
  );
  const week = await db.week.create({
      data: { companyId: company.id, isoYear: 2026, isoWeek: 52 },
    }),
    next = await db.week.create({
      data: { companyId: company.id, isoYear: 2026, isoWeek: 53 },
    });
  await db.shift.createMany({
    data: weekDates(2026, 52).flatMap((date) => [
      {
        weekId: week.id,
        date: new Date(date),
        role: "bediening",
        start: "10:00",
        end: "16:00",
        requiredCount: 2,
        breakMinutes: 30,
      },
      {
        weekId: week.id,
        date: new Date(date),
        role: "bar",
        start: "10:00",
        end: "16:00",
        requiredCount: 1,
        breakMinutes: 30,
      },
    ]),
  });
  const availability = await db.availabilityWeek.create({
    data: { userId: team[0].id, weekId: week.id },
  });
  return { company, admin, manager, team, week, next, availability };
}
