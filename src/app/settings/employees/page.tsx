import { currentActor } from "@/lib/actor";
import { canPublish } from "@/lib/access";
import prisma from "@/lib/db";
import { redirect } from "next/navigation";
import { dateKey } from "@/lib/isoWeek";
import ProfileForm from "./ProfileForm";
import Link from "next/link";
export default async function EmployeeSettings() {
  const actor = await currentActor();
  if (!actor) redirect("/login");
  if (!canPublish(actor))
    return <main className="p-4">Onvoldoende rechten.</main>;
  const users = await prisma.user.findMany({
    where: { companyId: actor.companyId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      active: true,
      planningEnabled: true,
      workRoles: true,
      skills: true,
      isMentor: true,
      isShiftleader: true,
      requiresMentor: true,
      contractStart: true,
      contractEnd: true,
      targetWeeklyMinutes: true,
      maxWeeklyMinutes: true,
      maxDailyMinutes: true,
      minRestMinutes: true,
      fixedAvailability: { select: { weekday: true, type: true, time: true } },
    },
    orderBy: { name: "asc" },
  });
  return (
    <main className="max-w-4xl mx-auto p-4 space-y-4">
      <Link className="underline" href="/settings">
        Instellingen
      </Link>
      <h1 className="text-2xl font-semibold">Medewerkers en inzetbaarheid</h1>
      <p className="text-sm">
        Voer uitsluitend gecontroleerde contractgrenzen in. Een account
        uitnodigen betekent dat de medewerker met het e-mailadres een magic link
        kan aanvragen.
      </p>
      <details className="border rounded p-3">
        <summary className="font-medium">Medewerker uitnodigen</summary>
        <ProfileForm />
      </details>
      {users.map((u) => (
        <details key={u.id} className="border rounded p-3">
          <summary>
            {u.name ?? u.email} · {u.role} ·{" "}
            {u.planningEnabled ? "Planbaar" : "Niet planbaar"}
          </summary>
          <ProfileForm
            profile={{
              ...u,
              contractStart: u.contractStart ? dateKey(u.contractStart) : null,
              contractEnd: u.contractEnd ? dateKey(u.contractEnd) : null,
              fixed: u.fixedAvailability,
            }}
          />
        </details>
      ))}
    </main>
  );
}
