"use client";
import { useState, useId } from "react";
import { useRouter } from "next/navigation";
import type { Demand } from "@/lib/planning/demand";
export const fieldClass =
  "w-full p-2 rounded-md border border-border bg-primary text-text";
export function DemandFields({
  dates,
  roles,
  value,
}: {
  dates: string[];
  roles: string[];
  value?: Demand;
}) {
  const roleListId = useId();
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
      {" "}
      <label>
        Datum
        <select name="date" className={fieldClass} defaultValue={value?.date}>
          {dates.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
      </label>
      <label>
        Werkrol
        <input
          name="role"
          required
          maxLength={80}
          list={roleListId}
          defaultValue={value?.role ?? roles[0] ?? ""}
          className={fieldClass}
        />
      </label>
      <datalist id={roleListId}>
        {roles.map((r) => (
          <option key={r} value={r} />
        ))}
      </datalist>
      <label>
        Start
        <input
          name="start"
          type="time"
          required
          defaultValue={value?.start ?? "10:00"}
          className={fieldClass}
        />
      </label>
      <label>
        Einde
        <input
          name="end"
          type="time"
          required
          defaultValue={value?.end ?? "18:00"}
          className={fieldClass}
        />
      </label>
      <label>
        Plaatsen
        <input
          name="requiredCount"
          type="number"
          min="1"
          max="20"
          required
          defaultValue={value?.requiredCount ?? 1}
          className={fieldClass}
        />
      </label>
      <label>
        Pauze (min)
        <input
          name="breakMinutes"
          type="number"
          min="0"
          max="1439"
          required
          defaultValue={value?.breakMinutes ?? 0}
          className={fieldClass}
        />
      </label>
      <label>
        Min. shiftleaders
        <input
          name="minLeaders"
          type="number"
          min="0"
          max="20"
          required
          defaultValue={value?.minLeaders ?? 0}
          className={fieldClass}
        />
      </label>
      <label>
        Leerlingen per mentor
        <input
          name="mentorCapacity"
          type="number"
          min="0"
          max="5"
          required
          defaultValue={value?.mentorCapacity ?? 0}
          className={fieldClass}
        />
      </label>
      <label className="col-span-2 md:col-span-4">
        Vereiste kwalificaties (komma-gescheiden)
        <input
          name="requiredSkills"
          defaultValue={value?.requiredSkills.join(", ") ?? ""}
          className={fieldClass}
        />
      </label>
    </div>
  );
}
export function readDemand(form: HTMLFormElement) {
  const f = new FormData(form);
  return {
    date: f.get("date"),
    role: f.get("role"),
    start: f.get("start"),
    end: f.get("end"),
    requiredCount: Number(f.get("requiredCount")),
    breakMinutes: Number(f.get("breakMinutes")),
    minLeaders: Number(f.get("minLeaders")),
    mentorCapacity: Number(f.get("mentorCapacity")),
    requiredSkills: String(f.get("requiredSkills") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  };
}
export default function ShiftForm({
  weekId,
  dates,
  roles,
}: {
  weekId: number;
  dates: string[];
  roles: string[];
}) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const router = useRouter();
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const demand = readDemand(e.currentTarget);
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(`/api/roster/shifts?weekId=${weekId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(demand),
      });
      const data = await res.json();
      setMessage(res.ok ? "Dienst toegevoegd" : data.error);
      if (res.ok) router.refresh();
    } catch {
      setMessage("Verbinding mislukt.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="border border-border rounded-lg bg-primary p-4">
      <summary className="cursor-pointer font-semibold">
        Dienst toevoegen
      </summary>
      <form onSubmit={save} className="mt-4 space-y-3">
        <DemandFields dates={dates} roles={roles} />
        <button
          className="bg-accent text-white px-4 py-2 rounded-md"
          disabled={busy}
        >
          Voeg toe
        </button>
        <p role="status">{message}</p>
      </form>
    </details>
  );
}
