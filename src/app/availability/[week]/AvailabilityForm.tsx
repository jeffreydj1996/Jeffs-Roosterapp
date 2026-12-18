"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
type Entry = {
  date: string;
  type: "ALL_DAY" | "FROM" | "UNTIL" | "NONE";
  time: string;
};
const label = (e: Entry) =>
  e.type === "ALL_DAY"
    ? "Hele dag"
    : e.type === "NONE"
      ? "Niet beschikbaar"
      : `${e.type === "FROM" ? "Vanaf" : "Tot"} ${e.time}`;
export default function AvailabilityForm({
  weekId,
  entries: initial,
  locked,
}: {
  weekId: number;
  entries: Entry[];
  locked: boolean;
}) {
  const [entries, setEntries] = useState(initial),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const router = useRouter();
  const update = (i: number, patch: Partial<Entry>) =>
    setEntries((rows) =>
      rows.map((r, j) => (i === j ? { ...r, ...patch } : r)),
    );
  async function send(copy: boolean) {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(
        copy
          ? `/api/availability/${weekId}/copy-prev`
          : `/api/availability/${weekId}`,
        copy
          ? { method: "POST" }
          : {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ entries }),
            },
      );
      const data = await res.json();
      if (!res.ok) {
        setMessage(data.error || "Actie mislukt");
        return;
      }
      if (copy) {
        setEntries(
          data.entries.map((e: Entry) => ({ ...e, time: e.time ?? "" })),
        );
        setMessage(
          "Vorige week gekopieerd als concept. Controleer en dien in.",
        );
      } else {
        setMessage("Beschikbaarheid ingediend.");
        router.refresh();
      }
    } catch {
      setMessage("Verbinding mislukt. Probeer opnieuw.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void send(false);
      }}
    >
      {entries.map((entry, i) => (
        <div
          key={entry.date}
          className="flex flex-wrap items-center justify-between gap-3 p-3 border border-border rounded bg-secondary"
        >
          <label htmlFor={`day-${i}`} className="min-w-32">
            {new Date(entry.date + "T00:00:00Z").toLocaleDateString("nl-NL", {
              weekday: "long",
              day: "numeric",
              month: "short",
              timeZone: "UTC",
            })}
          </label>
          {locked ? (
            <span>{label(entry)}</span>
          ) : (
            <div className="flex gap-2 flex-wrap">
              <select
                id={`day-${i}`}
                disabled={busy}
                value={entry.type}
                onChange={(e) => {
                  const type = e.target.value as Entry["type"];
                  update(i, {
                    type,
                    time:
                      type === "FROM" || type === "UNTIL"
                        ? entry.time || "10:00"
                        : "",
                  });
                }}
                className="p-2 border border-border rounded bg-primary"
              >
                <option value="ALL_DAY">Hele dag</option>
                <option value="FROM">Vanaf</option>
                <option value="UNTIL">Tot</option>
                <option value="NONE">Niet</option>
              </select>
              {(entry.type === "FROM" || entry.type === "UNTIL") && (
                <input
                  aria-label="Tijd"
                  type="time"
                  step={1800}
                  required
                  disabled={busy}
                  value={entry.time}
                  onChange={(e) => update(i, { time: e.target.value })}
                  className="p-2 border border-border rounded bg-primary"
                />
              )}
            </div>
          )}
        </div>
      ))}
      {locked ? (
        <p>Deze week is vergrendeld.</p>
      ) : (
        <div className="flex justify-between gap-3 flex-wrap">
          <button
            type="button"
            disabled={busy}
            onClick={() => void send(true)}
            className="border border-border rounded p-3"
          >
            Kopieer vorige week
          </button>
          <button
            type="submit"
            disabled={busy}
            className="bg-accent text-white rounded p-3"
          >
            {busy ? "Bezig…" : "Dien beschikbaarheid in"}
          </button>
        </div>
      )}
      <p role="status" aria-live="polite">
        {message}
      </p>
    </form>
  );
}
