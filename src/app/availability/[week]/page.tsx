import { currentActor } from "@/lib/actor";
import prisma from "@/lib/db";
import { parseIsoWeek, weekDates, dateKey } from "@/lib/isoWeek";
import AvailabilityForm from "./AvailabilityForm";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
export default async function AvailabilityPage({
  params,
}: {
  params: Promise<{ week: string }>;
}) {
  const actor = await currentActor();
  if (!actor) redirect("/login");
  const param = (await params).week,
    parsed = parseIsoWeek(param);
  if (!parsed) notFound();
  const { isoYear, isoWeek } = parsed;
  const week = await prisma.week.upsert({
    where: {
      companyId_isoYear_isoWeek: {
        companyId: actor.companyId,
        isoYear,
        isoWeek,
      },
    },
    create: { companyId: actor.companyId, isoYear, isoWeek },
    update: {},
  });
  const locked = week.state !== "DRAFT" || !!week.lockedAt;
  const record = locked
    ? await prisma.availabilityWeek.findUnique({
        where: { userId_weekId: { userId: actor.id, weekId: week.id } },
        include: { items: true },
      })
    : await prisma.availabilityWeek.upsert({
        where: { userId_weekId: { userId: actor.id, weekId: week.id } },
        create: { userId: actor.id, weekId: week.id },
        update: {},
        include: { items: true },
      });
  const fixed = await prisma.fixedAvailability.findMany({
    where: { userId: actor.id },
  });
  const entries = weekDates(isoYear, isoWeek).map((date, i) => {
    const entry =
      record?.items.find((it) => dateKey(it.date) === date) ??
      fixed.find((f) => f.weekday === i + 1);
    return {
      date,
      type: entry?.type ?? ("ALL_DAY" as const),
      time: entry?.time ?? "",
    };
  });
  return (
    <main className="p-4 max-w-3xl mx-auto space-y-4">
      <Link className="underline" href="/">
        Dashboard
      </Link>
      <h1 className="text-2xl font-semibold">Beschikbaarheid {param}</h1>
      <p role="status" className="text-sm">
        {record?.submittedAt
          ? "Ingediend"
          : "Nog niet ingediend — de getoonde conceptwaarden gelden niet als bevestiging."}
      </p>
      {record ? (
        <AvailabilityForm
          weekId={record.id}
          entries={entries}
          locked={locked}
        />
      ) : (
        <p>Deze week is gesloten. Er is geen beschikbaarheid ingediend.</p>
      )}
    </main>
  );
}
