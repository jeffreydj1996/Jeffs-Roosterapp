import { currentActor } from "@/lib/actor";
import { canPublish } from "@/lib/access";
import { getCurrentIsoWeek, formatIsoWeek } from "@/lib/isoWeek";
import Link from "next/link";
export default async function Dashboard() {
  const actor = await currentActor();
  if (!actor)
    return (
      <main className="p-6">
        <h1 className="text-2xl font-semibold">Jeff’s Roosterapp</h1>
        <Link href="/login" className="underline">
          Inloggen
        </Link>
      </main>
    );
  const w = getCurrentIsoWeek(),
    week = formatIsoWeek(w.isoYear, w.isoWeek);
  return (
    <main className="p-6 space-y-6">
      <h1 className="text-3xl font-semibold">
        Welkom, {actor.name || actor.email}
      </h1>
      <nav className="flex gap-4 flex-wrap">
        <Link href={`/availability/${week}`} className="underline">
          Mijn beschikbaarheid
        </Link>
        <Link href={`/roster/${week}`} className="underline">
          Weekrooster
        </Link>
        <Link href="/requests" className="underline">
          Verlof en ruilen
        </Link>
        {canPublish(actor) && (
          <Link href="/settings" className="underline">
            Instellingen
          </Link>
        )}
      </nav>
    </main>
  );
}
