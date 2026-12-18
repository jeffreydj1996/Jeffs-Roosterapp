"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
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
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(`/api/roster/shifts?weekId=${weekId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: f.get("date"),
          role: f.get("role"),
          start: f.get("start"),
          end: f.get("end"),
          requiredCount: Number(f.get("requiredCount")),
          breakMinutes: Number(f.get("breakMinutes")),
        }),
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
    <form
      onSubmit={save}
      className="border border-border rounded p-4 space-y-3"
    >
      <h2 className="font-semibold">Dienst toevoegen</h2>
      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
        {[
          ["Datum", "date"],
          ["Werkrol", "role"],
        ].map(([label, name]) => (
          <label key={name}>
            {label}
            <select
              name={name}
              required
              className="w-full p-2 border rounded bg-primary"
            >
              {(name === "date" ? dates : roles).map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        ))}
        {[
          ["Start", "start", "10:00"],
          ["Eind", "end", "18:00"],
        ].map(([label, name, value]) => (
          <label key={name}>
            {label}
            <input
              className="w-full border rounded p-2 bg-primary"
              name={name}
              type="time"
              defaultValue={value}
              required
            />
          </label>
        ))}
        {[
          ["Aantal", "requiredCount", 1, 1, 20],
          ["Pauze (min)", "breakMinutes", 0, 0, 1439],
        ].map(([label, name, value, min, max]) => (
          <label key={name}>
            {label}
            <input
              className="w-full border rounded p-2 bg-primary"
              name={String(name)}
              type="number"
              defaultValue={value}
              min={min}
              max={max}
              required
            />
          </label>
        ))}
      </div>
      <button
        className="border px-3 py-2 rounded"
        disabled={busy || !roles.length}
      >
        Voeg toe
      </button>
      <p role="status">{message}</p>
    </form>
  );
}
