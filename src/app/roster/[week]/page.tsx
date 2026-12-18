import AutoFillButton from "./AutoFillButton";
import ShiftForm from "./ShiftForm";
import { currentActor } from "@/lib/actor";
import { canPlan, canPublish } from "@/lib/access";
import prisma from "@/lib/db";
import {
  parseIsoWeek,
  weekDates,
  dateKey,
  addDays,
  getIsoWeek,
  getIsoYear,
  formatIsoWeek,
} from "@/lib/isoWeek";
import { interval } from "@/lib/planning/time";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
export default async function RosterPage({
  params,
}: {
  params: Promise<{ week: string }>;
}) {
  const actor = await currentActor();
  if (!actor) redirect("/login");
  const param = (await params).week,
    parsed = parseIsoWeek(param);
  if (!parsed) notFound();
  const { isoYear, isoWeek, start } = parsed;
  const planner = canPlan(actor),
    key = { companyId: actor.companyId, isoYear, isoWeek };
  if (planner)
    await prisma.week.upsert({
      where: { companyId_isoYear_isoWeek: key },
      create: key,
      update: {},
    });
  const week = await prisma.week.findFirst({
    where: {
      ...key,
      ...(!planner ? { state: { in: ["PUBLISHED", "CLOSED"] } } : {}),
    },
    include: {
      shifts: {
        where: planner
          ? {}
          : {
              status: "PUBLISHED",
              assignments: { some: { userId: actor.id } },
            },
        include: {
          assignments: {
            where: planner
              ? { user: { companyId: actor.companyId } }
              : { userId: actor.id },
            select: {
              id: true,
              locked: true,
              userId: true,
              user: { select: { name: true, email: true } },
            },
          },
        },
        orderBy: [{ date: "asc" }, { start: "asc" }, { id: "asc" }],
      },
    },
  });
  const dates = weekDates(isoYear, isoWeek),
    previous = addDays(start, -7),
    next = addDays(start, 7),
    prevParam = formatIsoWeek(getIsoYear(previous), getIsoWeek(previous)),
    nextParam = formatIsoWeek(getIsoYear(next), getIsoWeek(next));
  const roles = planner
    ? Array.from(
        new Set(
          (
            await prisma.user.findMany({
              where: {
                companyId: actor.companyId,
                active: true,
                planningEnabled: true,
              },
              select: { workRoles: true },
            })
          ).flatMap((u) => u.workRoles),
        ),
      ).sort()
    : [];
  const editable = planner && week?.state === "DRAFT" && !week.lockedAt;
  const open =
    week?.shifts.reduce(
      (sum, s) => sum + Math.max(0, s.requiredCount - s.assignments.length),
      0,
    ) ?? 0;
  return (
    <main className="p-4 space-y-4 max-w-6xl mx-auto">
      <Link href="/" className="underline">
        Dashboard
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">
          {planner ? "Weekrooster" : "Mijn rooster"} {param}
        </h1>
        <nav className="flex gap-4">
          <Link className="underline" href={`/roster/${prevParam}`}>
            Vorige week
          </Link>
          <Link className="underline" href={`/roster/${nextParam}`}>
            Volgende week
          </Link>
        </nav>
      </div>
      {!week ? (
        <p>Er is nog geen gepubliceerd rooster voor deze week.</p>
      ) : (
        <>
          <p>
            {week.state === "DRAFT" ? "Concept" : "Gepubliceerd"}
            {planner ? ` · ${open} open plaatsen` : ""}
          </p>
          {editable && (
            <>
              <AutoFillButton
                weekId={week.id}
                week={param}
                canPublish={canPublish(actor)}
              />
              <ShiftForm weekId={week.id} dates={dates} roles={roles} />
            </>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr>
                  {[
                    "Datum",
                    "Rol",
                    "Tijd",
                    "Geplande uren",
                    ...(planner ? ["Bezetting", "Medewerkers"] : []),
                  ].map((h) => (
                    <th key={h} className="border border-border p-2">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dates.map((d) => {
                  const shifts = week.shifts.filter(
                    (s) => dateKey(s.date) === d,
                  );
                  return shifts.length ? (
                    shifts.map((s) => {
                      const duration = interval(
                        d,
                        s.start,
                        s.end,
                        s.breakMinutes,
                      );
                      return (
                        <tr key={s.id}>
                          <td className="border p-2">{d}</td>
                          <td className="border p-2">{s.role}</td>
                          <td className="border p-2">
                            {s.start} – {s.end}
                          </td>
                          <td className="border p-2">
                            {duration
                              ? (duration.paidMinutes / 60).toLocaleString(
                                  "nl-NL",
                                )
                              : "Ongeldig"}
                          </td>
                          {planner && (
                            <>
                              <td className="border p-2">
                                {s.assignments.length}/{s.requiredCount}
                              </td>
                              <td className="border p-2">
                                {s.assignments
                                  .map(
                                    (a) =>
                                      `${a.user.name || a.user.email}${a.locked ? " (vast)" : ""}`,
                                  )
                                  .join(", ") || "Open"}
                              </td>
                            </>
                          )}
                        </tr>
                      );
                    })
                  ) : (
                    <tr key={d}>
                      <td className="border p-2">{d}</td>
                      <td colSpan={planner ? 5 : 3} className="border p-2">
                        Geen diensten
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </main>
  );
}
