import { currentActor } from "@/lib/actor";
import { canPlan } from "@/lib/access";
import prisma from "@/lib/db";
import { localDateKey, dateKey } from "@/lib/isoWeek";
import { interval } from "@/lib/planning/time";
import { redirect } from "next/navigation";
import Link from "next/link";
import RequestPanel from "./RequestPanel";
export default async function RequestsPage() {
  const actor = await currentActor();
  if (!actor) redirect("/login");
  const planner = canPlan(actor);
  const [leaves, swaps, assignments, users] = await Promise.all([
    prisma.leave.findMany({
      where: {
        user: { companyId: actor.companyId },
        ...(planner ? {} : { userId: actor.id }),
      },
      include: { user: { select: { name: true, email: true } } },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    prisma.swapRequest.findMany({
      where: {
        companyId: actor.companyId,
        ...(planner
          ? {}
          : { OR: [{ requesterId: actor.id }, { counterpartyId: actor.id }] }),
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    prisma.assignment.findMany({
      where: {
        userId: actor.id,
        locked: false,
        shift: {
          status: "PUBLISHED",
          week: { companyId: actor.companyId, state: "PUBLISHED" },
        },
      },
      include: { shift: true },
      orderBy: { shift: { date: "asc" } },
    }),
    prisma.user.findMany({
      where: { companyId: actor.companyId, active: true },
      select: { id: true, name: true, email: true, planningEnabled: true },
      orderBy: { name: "asc" },
    }),
  ]);
  const ids = [
    ...new Set(
      swaps.flatMap((s) => [
        s.requesterShiftId,
        ...(s.counterpartyShiftId ? [s.counterpartyShiftId] : []),
      ]),
    ),
  ];
  const shifts = await prisma.shift.findMany({
    where: { id: { in: ids }, week: { companyId: actor.companyId } },
  });
  const label = (s: { date: Date; role: string; start: string; end: string }) =>
    `${dateKey(s.date)} · ${s.start}–${s.end} · ${s.role}`;
  const name = (id: number) => {
    const u = users.find((u) => u.id === id);
    return (
      u?.name ?? (planner || id === actor.id ? u?.email : null) ?? "Medewerker"
    );
  };
  const shiftLabel = (id: number | null) => {
    const s = shifts.find((s) => s.id === id);
    return s ? label(s) : "Nog geen dienst gekozen";
  };
  return (
    <main className="p-4 md:p-8 max-w-4xl mx-auto space-y-5">
      <Link href="/" className="underline text-accent">
        Dashboard
      </Link>
      <h1 className="text-3xl font-semibold">Verlof en diensten ruilen</h1>
      <RequestPanel
        actorId={actor.id}
        planner={planner}
        leaves={leaves.map((l) => ({
          id: l.id,
          userId: l.userId,
          name: l.user.name ?? l.user.email,
          start: localDateKey(l.start),
          end: localDateKey(new Date(l.end.getTime() - 1)),
          status: l.status,
        }))}
        swaps={swaps.map((s) => ({
          id: s.id,
          weekId: s.weekId,
          requesterId: s.requesterId,
          counterpartyId: s.counterpartyId,
          requester: name(s.requesterId),
          counterparty: name(s.counterpartyId),
          from: shiftLabel(s.requesterShiftId),
          to: shiftLabel(s.counterpartyShiftId),
          status: s.status,
        }))}
        own={assignments
          .filter(
            (a) =>
              (interval(
                dateKey(a.shift.date),
                a.shift.start,
                a.shift.end,
                a.shift.breakMinutes,
              )?.start ?? 0) > Date.now(),
          )
          .map((a) => ({
            id: a.id,
            weekId: a.shift.weekId,
            label: label(a.shift),
          }))}
        colleagues={users
          .filter((u) => u.id !== actor.id && u.planningEnabled && u.name)
          .map((u) => ({ id: u.id, name: u.name! }))}
      />
    </main>
  );
}
