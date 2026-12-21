"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
type Leave = {
  id: number;
  userId: number;
  name: string;
  start: string;
  end: string;
  status: string;
};
type Swap = {
  id: number;
  weekId: number;
  requesterId: number;
  counterpartyId: number;
  requester: string;
  counterparty: string;
  from: string;
  to: string;
  status: string;
};
const status: Record<string, string> = {
  PENDING: "In behandeling",
  APPROVED: "Goedgekeurd",
  REJECTED: "Afgewezen",
  CANCELLED: "Ingetrokken",
  PENDING_COLLEAGUE: "Wacht op collega",
  PENDING_REQUESTER: "Wacht op akkoord aanvrager",
  PENDING_MANAGER: "Wacht op planner",
};
const button = "border border-border rounded px-3 py-2";
export default function RequestPanel({
  actorId,
  planner,
  leaves,
  swaps,
  own,
  colleagues,
}: {
  actorId: number;
  planner: boolean;
  leaves: Leave[];
  swaps: Swap[];
  own: { id: number; weekId: number; label: string }[];
  colleagues: { id: number; name: string }[];
}) {
  const router = useRouter(),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [start, setStart] = useState(""),
    [end, setEnd] = useState(""),
    [assignmentId, setAssignment] = useState(""),
    [colleague, setColleague] = useState(""),
    [offers, setOffers] = useState<Record<number, string>>({});
  async function act(
    kind: string,
    action: string,
    extra: Record<string, unknown>,
  ) {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, action, ...extra }),
      });
      const j = await res.json();
      setMessage(
        res.ok ? "Verzoek bijgewerkt." : (j.error ?? "Verzoek mislukt."),
      );
      if (res.ok) router.refresh();
    } catch {
      setMessage("Verbinding mislukt.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-5">
      <p role="status" className="text-sm sticky top-0 bg-primary">
        {message}
      </p>
      <section className="space-y-3 border border-border rounded-lg p-4">
        <h2 className="text-lg font-semibold">Verlof aanvragen</h2>
        <form
          className="flex flex-wrap gap-3 items-end"
          onSubmit={(e) => {
            e.preventDefault();
            void act("leave", "create", { start, end });
          }}
        >
          <label className="grid gap-1">
            Vanaf
            <input
              className={button}
              type="date"
              required
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </label>
          <label className="grid gap-1">
            Tot en met
            <input
              className={button}
              type="date"
              required
              min={start}
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
          <button
            disabled={busy}
            className="bg-accent text-white px-4 py-2 rounded"
          >
            Verlof aanvragen
          </button>
        </form>
        {leaves.map((l) => (
          <article key={l.id} className="border-t border-border pt-3 space-y-2">
            <p>
              <strong>{l.name}</strong> · {l.start} t/m {l.end}
            </p>
            <p className="text-sm">{status[l.status] ?? l.status}</p>
            {l.status === "PENDING" && (
              <div className="flex gap-2 flex-wrap">
                {l.userId === actorId ? (
                  <button
                    className={button}
                    disabled={busy}
                    onClick={() => void act("leave", "cancel", { id: l.id })}
                  >
                    Intrekken
                  </button>
                ) : (
                  planner && (
                    <>
                      <button
                        className={button}
                        disabled={busy}
                        onClick={() =>
                          void act("leave", "approve", { id: l.id })
                        }
                      >
                        Goedkeuren
                      </button>
                      <button
                        className={button}
                        disabled={busy}
                        onClick={() =>
                          void act("leave", "reject", { id: l.id })
                        }
                      >
                        Afwijzen
                      </button>
                    </>
                  )
                )}
              </div>
            )}
          </article>
        ))}
        {!leaves.length && <p className="text-sm">Geen verlofverzoeken.</p>}
      </section>
      <section className="space-y-3 border border-border rounded-lg p-4">
        <h2 className="text-lg font-semibold">Dienst ruilen</h2>
        <p className="text-sm">
          Kies een eigen toekomstige, niet vastgezette gepubliceerde dienst. Je
          collega kiest een dienst in dezelfde week; na jouw akkoord beoordeelt
          de planner de ruil.
        </p>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void act("swap", "create", {
              assignmentId: Number(assignmentId),
              colleagueId: Number(colleague),
            });
          }}
        >
          <label className="grid gap-1">
            Mijn dienst
            <select
              className={button}
              required
              value={assignmentId}
              onChange={(e) => setAssignment(e.target.value)}
            >
              <option value="">Kies dienst</option>
              {own.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1">
            Collega
            <select
              className={button}
              required
              value={colleague}
              onChange={(e) => setColleague(e.target.value)}
            >
              <option value="">Kies collega</option>
              {colleagues.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={busy || !own.length}
            className="bg-accent text-white px-4 py-2 rounded"
          >
            Ruilverzoek sturen
          </button>
        </form>
        {swaps.map((s) => {
          const participant =
            s.requesterId === actorId || s.counterpartyId === actorId;
          return (
            <article
              key={s.id}
              className="border-t border-border pt-3 space-y-2"
            >
              <p>
                <strong>{s.requester}</strong> ↔{" "}
                <strong>{s.counterparty}</strong>
              </p>
              <p className="text-sm">
                {s.from}
                <br />
                {s.to}
              </p>
              <p className="text-sm">{status[s.status] ?? s.status}</p>
              {s.status === "PENDING_COLLEAGUE" &&
                s.counterpartyId === actorId && (
                  <div className="flex gap-2 flex-wrap">
                    <select
                      aria-label="Mijn aangeboden dienst"
                      className={button}
                      value={offers[s.id] ?? ""}
                      onChange={(e) =>
                        setOffers({ ...offers, [s.id]: e.target.value })
                      }
                    >
                      <option value="">Kies eigen dienst</option>
                      {own
                        .filter((a) => a.weekId === s.weekId)
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.label}
                          </option>
                        ))}
                    </select>
                    <button
                      disabled={busy || !offers[s.id]}
                      className={button}
                      onClick={() =>
                        void act("swap", "offer", {
                          id: s.id,
                          assignmentId: Number(offers[s.id]),
                        })
                      }
                    >
                      Dienst aanbieden
                    </button>
                  </div>
                )}
              {s.status === "PENDING_REQUESTER" &&
                s.requesterId === actorId && (
                  <button
                    disabled={busy}
                    className={button}
                    onClick={() => void act("swap", "accept", { id: s.id })}
                  >
                    Akkoord met deze ruil
                  </button>
                )}
              {s.status.startsWith("PENDING_") && participant && (
                <button
                  disabled={busy}
                  className={button}
                  onClick={() => void act("swap", "cancel", { id: s.id })}
                >
                  Intrekken / weigeren
                </button>
              )}
              {s.status === "PENDING_MANAGER" && planner && !participant && (
                <div className="flex gap-2">
                  <button
                    disabled={busy}
                    className={button}
                    onClick={() => {
                      if (
                        window.confirm(
                          "Ruil goedkeuren en het gepubliceerde rooster wijzigen?",
                        )
                      )
                        void act("swap", "approve", { id: s.id });
                    }}
                  >
                    Goedkeuren en verwerken
                  </button>
                  <button
                    disabled={busy}
                    className={button}
                    onClick={() => void act("swap", "reject", { id: s.id })}
                  >
                    Afwijzen
                  </button>
                </div>
              )}
            </article>
          );
        })}
        {!swaps.length && <p className="text-sm">Geen ruilverzoeken.</p>}
      </section>
    </div>
  );
}
