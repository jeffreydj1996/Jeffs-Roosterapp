"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { DemandFields, readDemand, fieldClass } from "./ShiftForm";
import type { Demand } from "@/lib/planning/demand";
type Worker = {
  id: number;
  name: string;
  workRoles: string[];
  isMentor: boolean;
  requiresMentor: boolean;
  isShiftleader: boolean;
};
type Assigned = { userId: number; name: string; locked: boolean };
const labels: Record<string, string> = {
  QUALIFICATION: "Niet gekwalificeerd",
  AVAILABILITY: "Niet beschikbaar",
  LEAVE: "Verlof",
  OVERLAP: "Overlappende dienst",
  ONE_SHIFT_PER_DAY: "Al een dienst op deze dag",
  REST: "Onvoldoende rust",
  WEEKLY_LIMIT: "Weekgrens overschreden",
  DAILY_LIMIT: "Daggrens overschreden",
  MENTOR_COVERAGE: "Onvoldoende begeleiding",
  MENTOR_REQUIRED: "Geen mentorplaatsen ingesteld",
  CONTRACT: "Contractgrenzen ontbreken of gelden niet",
  OVER_CAPACITY: "Geen open plaats",
};
export default function ShiftEditor({
  weekId,
  shiftId,
  demand,
  dates,
  roles,
  workers,
  assigned,
}: {
  weekId: number;
  shiftId: number;
  demand: Demand;
  dates: string[];
  roles: string[];
  workers: Worker[];
  assigned: Assigned[];
}) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [selected, setSelected] = useState("");
  const router = useRouter();
  const eligible = workers.filter(
    (w) =>
      w.workRoles.includes(demand.role) &&
      !assigned.some((a) => a.userId === w.id),
  );
  async function action(name: string, extra: Record<string, unknown> = {}) {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(`/api/roster/editor?weekId=${weekId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: name, shiftId, ...extra }),
      });
      const j = await res.json();
      if (!res.ok) {
        let msg = String(j.error ?? "Actie mislukt");
        for (const [k, v] of Object.entries(labels)) msg = msg.replaceAll(k, v);
        setMessage(msg);
      } else {
        setMessage("Opgeslagen.");
        setSelected("");
        router.refresh();
      }
    } catch {
      setMessage("Verbinding mislukt.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer text-accent font-medium">
        Dienst bewerken
      </summary>
      <div className="space-y-3 pt-3">
        {assigned.map((a) => (
          <div
            key={a.userId}
            className="flex gap-2 items-center justify-between flex-wrap"
          >
            <span>
              {a.name}
              {a.locked ? " · vast" : ""}
            </span>
            <div className="flex gap-2">
              <button
                disabled={busy}
                className="underline"
                onClick={() =>
                  void action(a.locked ? "unlock" : "lock", {
                    userId: a.userId,
                  })
                }
              >
                {a.locked ? "Ontgrendel" : "Vergrendel"}
              </button>
              <button
                disabled={busy || a.locked}
                className="underline disabled:opacity-40"
                onClick={() => void action("remove", { userId: a.userId })}
              >
                Verwijder
              </button>
            </div>
          </div>
        ))}
        {assigned.length < demand.requiredCount && (
          <div className="flex gap-2">
            <select
              aria-label="Medewerker selecteren"
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
              className={fieldClass}
            >
              <option value="">Kies medewerker</option>
              {eligible.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                  {w.isShiftleader ? " · SL" : ""}
                  {w.isMentor ? " · mentor" : ""}
                  {w.requiresMentor ? " · leerling" : ""}
                </option>
              ))}
            </select>
            <button
              disabled={busy || !selected}
              className="border rounded-md px-3"
              onClick={() =>
                void action("assign", { userId: Number(selected) })
              }
            >
              Toewijzen
            </button>
          </div>
        )}
        {assigned.length === 0 && (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void action("update", { demand: readDemand(e.currentTarget) });
              }}
              className="space-y-3"
            >
              <DemandFields dates={dates} roles={roles} value={demand} />
              <button disabled={busy} className="border rounded px-3 py-2">
                Wijzig dienst
              </button>
            </form>
            <button
              disabled={busy}
              className="text-accent underline"
              onClick={() => {
                if (window.confirm("Deze lege dienst verwijderen?"))
                  void action("delete");
              }}
            >
              Verwijder lege dienst
            </button>
          </>
        )}
        {assigned.length > 0 && (
          <p className="text-sm opacity-70">
            Voor wijziging van tijden of bezetting eerst alle toewijzingen
            verwijderen.
          </p>
        )}
        <p role="status" aria-live="polite">
          {message}
        </p>
      </div>
    </details>
  );
}
