import RecalculatePanel from "./RecalculatePanel";
import AvailabilityImport from "./AvailabilityImport";
import AutoFillButton from "./AutoFillButton";
import ShiftForm from "./ShiftForm";
import ShiftEditor from "./ShiftEditor";
import TemplatePanel from "./TemplatePanel";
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
import { loadPlanningInput } from "@/lib/planning/input";
import { revisionChanges } from "@/lib/planning/revisions";
import { fingerprint } from "@/lib/planning/fingerprint";
import { interval, localInstant } from "@/lib/planning/time";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
const dayName = (d: string) =>
  new Date(d + "T00:00:00Z").toLocaleDateString("nl-NL", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
const hours = (n: number) =>
  `${(n / 60).toLocaleString("nl-NL", { maximumFractionDigits: 1 })} u`;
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
              user: {
                select: {
                  name: true,
                  email: true,
                  isMentor: true,
                  isShiftleader: true,
                  requiresMentor: true,
                  active: true,
                  planningEnabled: true,
                },
              },
            },
          },
        },
        orderBy: [{ date: "asc" }, { start: "asc" }, { id: "asc" }],
      },
    },
  });
  const dates = weekDates(isoYear, isoWeek),
    prev = addDays(start, -7),
    next = addDays(start, 7),
    prevParam = formatIsoWeek(getIsoYear(prev), getIsoWeek(prev)),
    nextParam = formatIsoWeek(getIsoYear(next), getIsoWeek(next));
  const workers = planner
    ? (
        await prisma.user.findMany({
          where: {
            companyId: actor.companyId,
            OR: [
              { active: true, planningEnabled: true },
              ...(week
                ? [{ Assignment: { some: { shift: { weekId: week.id } } } }]
                : []),
            ],
          },
          select: {
            id: true,
            name: true,
            email: true,
            workRoles: true,
            isMentor: true,
            requiresMentor: true,
            isShiftleader: true,
            targetWeeklyMinutes: true,
            active: true,
            planningEnabled: true,
          },
          orderBy: [{ name: "asc" }, { id: "asc" }],
        })
      ).map((u) => ({ ...u, name: u.name ?? u.email }))
    : [];
  const templates = planner
    ? await prisma.shiftTemplateWeek.findMany({
        where: { companyId: actor.companyId },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      })
    : [];
  const roles = Array.from(new Set(workers.flatMap((w) => w.workRoles))).sort();
  const editable = planner && week?.state === "DRAFT" && !week.lockedAt;
  const planning =
    editable && week ? await loadPlanningInput(prisma, week) : null;
  const reviewCurrent = !!(
    editable &&
    week?.reviewFingerprint &&
    week.reviewFingerprint === fingerprint(planning)
  );
  const revisions =
    week && week.state !== "DRAFT" && week.revision > 1
      ? await prisma.rosterRevision.findMany({
          where: { weekId: week.id },
          orderBy: { version: "desc" },
          take: 2,
        })
      : [];
  const changes =
    revisions.length === 2
      ? revisionChanges(
          revisions[1].snapshot,
          revisions[0].snapshot,
          planner ? undefined : actor.id,
        )
      : [];
  const availabilityLabel = (userId: number, date: string) => {
    const e = planning?.employees.find((e) => e.id === userId);
    if (!e) return "";
    const from = localInstant(date, "00:00"),
      until = localInstant(
        dateKey(addDays(new Date(date + "T00:00:00Z"), 1)),
        "00:00",
      );
    if (
      from !== null &&
      until !== null &&
      e.leaves.some((l) => l.start < until && from < l.end)
    )
      return "Verlof";
    const submitted = e.availability[date],
      rule =
        submitted ?? e.fixed[new Date(date + "T00:00:00Z").getUTCDay() || 7];
    if (!rule) return "Niet bevestigd";
    const label = {
      ALL_DAY: "Hele dag",
      NONE: "Niet beschikbaar",
      FROM: `Vanaf ${rule.time}`,
      UNTIL: `Tot ${rule.time}`,
    }[rule.type];
    return submitted ? label : `${label} · vast`;
  };
  const shifts = week?.shifts ?? [],
    total = shifts.reduce((n, s) => n + s.requiredCount, 0),
    filled = shifts.reduce(
      (n, s) => n + Math.min(s.requiredCount, s.assignments.length),
      0,
    ),
    open = total - filled;
  const shiftMinutes = (s: (typeof shifts)[number]) =>
    interval(dateKey(s.date), s.start, s.end, s.breakMinutes)?.paidMinutes ?? 0;
  const teamGap = (s: (typeof shifts)[number]) => {
    const team = s.assignments
      .filter((a) => a.user.active && a.user.planningEnabled)
      .map((a) => a.user);
    return {
      leaders: Math.max(
        0,
        s.minLeaders -
          team.filter((e) => e.isShiftleader && !e.requiresMentor).length,
      ),
      mentors: Math.max(
        0,
        team.filter((e) => e.requiresMentor).length -
          s.mentorCapacity *
            team.filter((e) => e.isMentor && !e.requiresMentor).length,
      ),
    };
  };
  const teamOpen = shifts.filter((s) => {
    const g = teamGap(s);
    return g.leaders || g.mentors;
  }).length;
  return (
    <main className="p-4 md:p-8 max-w-[1500px] mx-auto space-y-5">
      <header className="flex flex-wrap gap-4 items-end justify-between">
        <div>
          <Link href="/" className="text-sm text-accent underline">
            Dashboard
          </Link>
          <h1 className="text-3xl font-semibold mt-2">
            {planner ? "Weekrooster" : "Mijn rooster"}
          </h1>
          <p className="text-sm mt-1">
            {dayName(dates[0])} – {dayName(dates[6])} · {param}
          </p>
        </div>
        <nav className="flex gap-2">
          <Link
            className="border border-border rounded-md px-4 py-2"
            href={`/roster/${prevParam}`}
          >
            ← Vorige
          </Link>
          <Link
            className="border border-border rounded-md px-4 py-2"
            href={`/roster/${nextParam}`}
          >
            Volgende →
          </Link>
        </nav>
      </header>
      {revisions.length === 2 && (
        <section className="border border-border rounded-lg p-4 space-y-2">
          <h2 className="font-semibold">
            Laatste wijziging · versie {revisions[0].version}
          </h2>
          {changes.length ? (
            <ul className="text-sm space-y-1">
              {changes.map((c) => (
                <li key={`${c.action}-${c.shiftId}-${c.userId}`}>
                  {c.action === "added" ? "+" : "−"} {dayName(c.date)} ·{" "}
                  {c.start}–{c.end} · {c.role}
                  {planner
                    ? ` · ${workers.find((w) => w.id === c.userId)?.name ?? "Medewerker"}`
                    : ""}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm">Geen wijzigingen in jouw diensten.</p>
          )}
        </section>
      )}
      {!week ? (
        <p>Er is nog geen gepubliceerd rooster voor deze week.</p>
      ) : !planner ? (
        <section className="grid gap-3 max-w-2xl">
          {dates.map((d) => (
            <div
              key={d}
              className="border border-border bg-secondary p-4 rounded-lg"
            >
              <h2 className="font-medium">{dayName(d)}</h2>
              {shifts
                .filter((s) => dateKey(s.date) === d)
                .map((s) => (
                  <div key={s.id} className="flex gap-3 justify-between mt-2">
                    <span>
                      {s.role} · {s.start}–{s.end}
                    </span>
                    <span>{hours(shiftMinutes(s))}</span>
                  </div>
                ))}
              {!shifts.some((s) => dateKey(s.date) === d) && (
                <p className="text-sm opacity-70">Geen dienst</p>
              )}
            </div>
          ))}
        </section>
      ) : (
        <>
          <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-4 border border-border rounded-lg">
              <p className="text-sm">Status</p>
              <p className="font-semibold text-lg">
                {week.state === "DRAFT"
                  ? reviewCurrent
                    ? "Review aangevraagd"
                    : week.reviewRequestedAt
                      ? "Review verlopen"
                      : "Concept"
                  : `Gepubliceerd · v${week.revision || 1}`}
              </p>
            </div>
            <div className="p-4 border border-border rounded-lg">
              <p className="text-sm">Bezetting</p>
              <p className="font-semibold text-lg">
                {filled}/{total}
              </p>
            </div>
            <div className="p-4 border border-border rounded-lg">
              <p className="text-sm">Open plaatsen</p>
              <p className="font-semibold text-lg text-accent">{open}</p>
            </div>
            <div className="p-4 border border-border rounded-lg">
              <p className="text-sm">Teamdekking ontbreekt</p>
              <p className="font-semibold text-lg">{teamOpen}</p>
            </div>
          </section>
          {editable && (
            <section className="space-y-3">
              <AvailabilityImport weekId={week.id} dates={dates} week={param} />
              <AutoFillButton
                weekId={week.id}
                week={param}
                canPublish={canPublish(actor)}
                reviewRequested={reviewCurrent}
              />
              <RecalculatePanel weekId={week.id} workers={workers} />
              <div className="grid lg:grid-cols-2 gap-3">
                <ShiftForm weekId={week.id} dates={dates} roles={roles} />
                <TemplatePanel
                  weekId={week.id}
                  dates={dates}
                  templates={templates}
                  canSave={canPublish(actor)}
                />
              </div>
            </section>
          )}
          <section>
            <h2 className="text-lg font-semibold mb-3">Medewerkersplanning</h2>
            <div className="overflow-x-auto border border-border rounded-lg">
              <table className="w-full text-sm text-left min-w-[1000px]">
                <thead className="bg-secondary">
                  <tr>
                    <th className="sticky left-0 bg-secondary p-3 min-w-44">
                      Medewerker
                    </th>
                    {dates.map((d) => (
                      <th
                        key={d}
                        className="p-3 min-w-28 border-l border-border"
                      >
                        {dayName(d)}
                      </th>
                    ))}
                    <th className="p-3 min-w-28 border-l border-border">
                      Gepland / doel
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {workers.map((w) => {
                    const own = shifts.filter((s) =>
                      s.assignments.some((a) => a.userId === w.id),
                    );
                    return (
                      <tr key={w.id} className="border-t border-border">
                        <th className="sticky left-0 bg-primary p-3 font-medium">
                          {w.name}
                          <span className="block text-xs opacity-70 font-normal">
                            {[
                              w.isShiftleader ? "SL" : "",
                              w.isMentor ? "mentor" : "",
                              w.requiresMentor ? "leerling" : "",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </th>
                        {dates.map((d) => (
                          <td
                            key={d}
                            className="p-2 border-l border-border align-top"
                          >
                            {editable && (
                              <p className="text-xs opacity-70 mb-1">
                                {availabilityLabel(w.id, d)}
                              </p>
                            )}
                            {own
                              .filter((s) => dateKey(s.date) === d)
                              .map((s) => (
                                <a
                                  href={`#shift-${s.id}`}
                                  key={s.id}
                                  className="block p-2 mb-1 bg-accent-weak rounded text-xs"
                                >
                                  <strong className="block">
                                    {s.start}–{s.end}
                                  </strong>
                                  {s.role}
                                  {s.assignments.find((a) => a.userId === w.id)
                                    ?.locked
                                    ? " · vast"
                                    : ""}
                                </a>
                              ))}
                          </td>
                        ))}
                        <td className="p-3 border-l border-border">
                          {hours(own.reduce((n, s) => n + shiftMinutes(s), 0))}{" "}
                          /{" "}
                          {w.targetWeeklyMinutes === null
                            ? "—"
                            : hours(w.targetWeeklyMinutes)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!workers.length && (
                <p className="p-4">
                  Nog geen planbare medewerkers. Voeg ze toe in Instellingen.
                </p>
              )}
            </div>
          </section>
          <section>
            <h2 className="text-lg font-semibold mb-3">
              Diensten en bezetting
            </h2>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {dates.map((d) => (
                <article
                  key={d}
                  className="border border-border bg-secondary rounded-lg p-3 space-y-3"
                >
                  <h3 className="font-semibold capitalize">{dayName(d)}</h3>
                  {shifts
                    .filter((s) => dateKey(s.date) === d)
                    .map((s) => {
                      const gap = teamGap(s),
                        missing = s.requiredCount - s.assignments.length,
                        assigned = s.assignments.map((a) => ({
                          userId: a.userId,
                          name: a.user.name ?? a.user.email,
                          locked: a.locked,
                        }));
                      return (
                        <div
                          id={`shift-${s.id}`}
                          key={s.id}
                          className="bg-primary border border-border rounded-md p-3 space-y-2 scroll-m-4"
                        >
                          <div className="flex justify-between gap-2">
                            <div>
                              <h4 className="font-medium">{s.role}</h4>
                              <p className="text-sm">
                                {s.start}–{s.end} · {hours(shiftMinutes(s))}
                              </p>
                            </div>
                            <span
                              className={
                                missing
                                  ? "text-accent font-semibold"
                                  : "font-semibold"
                              }
                            >
                              {s.assignments.length}/{s.requiredCount}
                            </span>
                          </div>
                          {(gap.leaders > 0 || gap.mentors > 0) && (
                            <p className="text-sm text-accent">
                              {gap.leaders
                                ? `${gap.leaders} shiftleader(s) tekort. `
                                : ""}
                              {gap.mentors
                                ? `${gap.mentors} leerling(en) zonder begeleiding.`
                                : ""}
                            </p>
                          )}
                          <p className="text-sm">
                            {assigned
                              .map((a) => a.name + (a.locked ? " (vast)" : ""))
                              .join(", ") || "Nog niet toegewezen"}
                          </p>
                          {editable && (
                            <ShiftEditor
                              weekId={week.id}
                              shiftId={s.id}
                              demand={{
                                date: d,
                                role: s.role,
                                start: s.start,
                                end: s.end,
                                requiredCount: s.requiredCount,
                                breakMinutes: s.breakMinutes,
                                requiredSkills:
                                  Array.isArray(s.requiredSkills) &&
                                  s.requiredSkills.every(
                                    (x) => typeof x === "string",
                                  )
                                    ? (s.requiredSkills as string[])
                                    : [],
                                minLeaders: s.minLeaders,
                                mentorCapacity: s.mentorCapacity,
                              }}
                              dates={dates}
                              roles={roles}
                              workers={workers.filter(
                                (w) => w.active && w.planningEnabled,
                              )}
                              assigned={assigned}
                            />
                          )}
                        </div>
                      );
                    })}
                  {!shifts.some((s) => dateKey(s.date) === d) && (
                    <p className="text-sm opacity-70">Geen diensten</p>
                  )}
                </article>
              ))}
            </div>
          </section>
        </>
      )}{" "}
    </main>
  );
}
