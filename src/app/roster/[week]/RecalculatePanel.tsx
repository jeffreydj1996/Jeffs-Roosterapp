"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
type Change = {
  userId: number;
  shiftId: number;
  date: string;
  role: string;
  start: string;
  end: string;
};
type Preview = {
  token: string;
  blocked: boolean;
  status: string;
  add: Change[];
  remove: Change[];
  protected: number;
  unfilled: { open: number }[];
  violations: { code: string }[];
};
export default function RecalculatePanel({
  weekId,
  workers,
}: {
  weekId: number;
  workers: { id: number; name: string }[];
}) {
  const router = useRouter(),
    [p, setP] = useState<Preview | null>(null),
    [busy, setBusy] = useState(false),
    [msg, setMsg] = useState("");
  async function run(action: "preview" | "apply" | "undo") {
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch(`/api/roster/recalculate?weekId=${weekId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          token: p?.token,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setMsg(json.error ?? "Herberekening mislukt.");
        setP(null);
      } else if (action !== "preview") {
        setMsg(
          action === "undo"
            ? "Laatste herberekening ongedaan gemaakt."
            : "Herberekening toegepast.",
        );
        setP(null);
        router.refresh();
      } else setP(json);
    } catch {
      setMsg("Verbinding mislukt.");
      setP(null);
    } finally {
      setBusy(false);
    }
  }
  const desc = (c: Change) =>
    `${workers.find((w) => w.id === c.userId)?.name ?? "Medewerker"} · ${c.date} · ${c.start}–${c.end} · ${c.role}`;
  return (
    <section className="border border-border rounded-lg p-4 space-y-3">
      <h2 className="font-semibold">Gecontroleerd herberekenen</h2>
      <p className="text-sm">
        Alleen automatische, niet vastgezette toewijzingen kunnen veranderen.
        Handmatige en vaste diensten blijven staan.
      </p>
      <button
        className="border border-border rounded px-3 py-2"
        disabled={busy}
        onClick={() => void run("preview")}
      >
        Bereken voorstel
      </button>
      <button
        className="border border-border rounded px-3 py-2 ml-2"
        disabled={busy}
        onClick={() => {
          if (
            window.confirm(
              "Laatste herberekening ongedaan maken? Dit kan alleen als het vorige rooster nog geldig is.",
            )
          )
            void run("undo");
        }}
      >
        Laatste herberekening ongedaan maken
      </button>
      {p && (
        <div className="space-y-2 text-sm">
          <p>
            {p.protected} toewijzing(en) beschermd · {p.add.length} erbij ·{" "}
            {p.remove.length} eraf ·{" "}
            {p.unfilled.reduce((n, x) => n + x.open, 0)} open.
          </p>
          {p.blocked && (
            <p className="text-accent">
              Niet veilig uitvoerbaar:{" "}
              {p.violations.map((v) => v.code).join(", ") || p.status}. Pas
              eerst de bestaande planning aan.
            </p>
          )}
          {p.status === "best-found" && (
            <p>Beste gevonden resultaat binnen de zoekgrens.</p>
          )}
          <ul>
            {p.remove.map((c) => (
              <li key={`r${c.shiftId}-${c.userId}`}>− {desc(c)}</li>
            ))}
            {p.add.map((c) => (
              <li key={`a${c.shiftId}-${c.userId}`}>+ {desc(c)}</li>
            ))}
          </ul>
          <button
            className="bg-accent text-white px-3 py-2 rounded"
            disabled={busy || p.blocked || (!p.add.length && !p.remove.length)}
            onClick={() => void run("apply")}
          >
            Pas dit voorstel toe
          </button>
        </div>
      )}
      <p role="status">{msg}</p>
    </section>
  );
}
