"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
type Fixed = { weekday: number; type: string; time: string | null };
type Profile = {
  id: number;
  name: string | null;
  email: string;
  active: boolean;
  planningEnabled: boolean;
  workRoles: string[];
  skills: string[];
  isMentor: boolean;
  isShiftleader: boolean;
  requiresMentor: boolean;
  contractStart: string | null;
  contractEnd: string | null;
  targetWeeklyMinutes: number | null;
  maxWeeklyMinutes: number | null;
  maxDailyMinutes: number | null;
  minRestMinutes: number | null;
  fixed: Fixed[];
};
const empty = {
  name: "",
  email: "",
  active: true,
  planningEnabled: false,
  workRoles: [],
  skills: [],
  isMentor: false,
  isShiftleader: false,
  requiresMentor: false,
  contractStart: null,
  contractEnd: null,
  targetWeeklyMinutes: null,
  maxWeeklyMinutes: null,
  maxDailyMinutes: null,
  minRestMinutes: null,
  fixed: [],
};
const days = [
  "Maandag",
  "Dinsdag",
  "Woensdag",
  "Donderdag",
  "Vrijdag",
  "Zaterdag",
  "Zondag",
];
export default function ProfileForm({ profile }: { profile?: Profile }) {
  const p = profile ?? empty;
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [fixed, setFixed] = useState<Fixed[]>(p.fixed);
  const router = useRouter();
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const hours = (k: string) =>
      f.get(k) === "" ? null : Math.round(Number(f.get(k)) * 60);
    const list = (k: string) =>
      String(f.get(k) || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/settings/employees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: profile?.id,
          name: f.get("name"),
          email: f.get("email"),
          active: f.has("active"),
          planningEnabled: f.has("planningEnabled"),
          workRoles: list("workRoles"),
          skills: list("skills"),
          isMentor: f.has("isMentor"),
          isShiftleader: f.has("isShiftleader"),
          requiresMentor: f.has("requiresMentor"),
          contractStart: f.get("contractStart") || null,
          contractEnd: f.get("contractEnd") || null,
          targetWeeklyMinutes: hours("targetWeeklyMinutes"),
          maxWeeklyMinutes: hours("maxWeeklyMinutes"),
          maxDailyMinutes: hours("maxDailyMinutes"),
          minRestMinutes: hours("minRestMinutes"),
          fixed,
        }),
      });
      const j = await res.json();
      setMessage(res.ok ? "Profiel opgeslagen." : j.error);
      if (res.ok) router.refresh();
    } catch {
      setMessage("Verbinding mislukt.");
    } finally {
      setBusy(false);
    }
  }
  const setDay = (weekday: number, type: string, time: string | null) =>
    setFixed((old) => [
      ...old.filter((x) => x.weekday !== weekday),
      ...(type ? [{ weekday, type, time }] : []),
    ]);
  return (
    <form className="space-y-3 mt-4" onSubmit={save}>
      <div className="grid md:grid-cols-2 gap-3">
        {(
          [
            ["Naam", "name", p.name],
            ["E-mailadres", "email", p.email],
            [
              "Werkrollen (komma-gescheiden)",
              "workRoles",
              p.workRoles.join(", "),
            ],
            ["Kwalificaties (komma-gescheiden)", "skills", p.skills.join(", ")],
          ] as const
        ).map(([label, name, value]) => (
          <label key={name}>
            {label}
            <input
              className="w-full p-2 border rounded bg-primary"
              name={name}
              defaultValue={value ?? ""}
              type={name === "email" ? "email" : "text"}
              readOnly={name === "email" && !!profile}
              required={name === "name" || name === "email"}
            />
          </label>
        ))}
        {(
          [
            ["Contractstart", "contractStart", p.contractStart],
            ["Contracteinde (optioneel)", "contractEnd", p.contractEnd],
          ] as const
        ).map(([label, name, value]) => (
          <label key={name}>
            {label}
            <input
              className="w-full p-2 border rounded bg-primary"
              type="date"
              name={name}
              defaultValue={value ?? ""}
            />
          </label>
        ))}
        {(
          [
            [
              "Contractdoel per week (uur)",
              "targetWeeklyMinutes",
              p.targetWeeklyMinutes,
            ],
            ["Max. week (uur)", "maxWeeklyMinutes", p.maxWeeklyMinutes],
            ["Max. dag (uur)", "maxDailyMinutes", p.maxDailyMinutes],
            ["Min. rust (uur)", "minRestMinutes", p.minRestMinutes],
          ] as const
        ).map(([label, name, value]) => (
          <label key={name}>
            {label}
            <input
              className="w-full p-2 border rounded bg-primary"
              type="number"
              step="0.25"
              min="0"
              name={name}
              defaultValue={value === null ? "" : value / 60}
            />
          </label>
        ))}
      </div>
      <div className="flex gap-4 flex-wrap">
        <label>
          <input name="active" type="checkbox" defaultChecked={p.active} />{" "}
          Account actief
        </label>
        <label>
          <input
            name="planningEnabled"
            type="checkbox"
            defaultChecked={p.planningEnabled}
          />{" "}
          Inzetbaar voor planning
        </label>
      </div>
      <h3 className="font-medium">Teamkwalificaties</h3>
      <div className="flex gap-4 flex-wrap">
        <label>
          <input name="isMentor" type="checkbox" defaultChecked={p.isMentor} />{" "}
          Mentor
        </label>
        <label>
          <input
            name="isShiftleader"
            type="checkbox"
            defaultChecked={p.isShiftleader}
          />{" "}
          Shiftleader
        </label>
        <label>
          <input
            name="requiresMentor"
            type="checkbox"
            defaultChecked={p.requiresMentor}
          />{" "}
          Leerling (begeleiding vereist)
        </label>
      </div>
      <h3 className="font-medium">Vaste beschikbaarheid</h3>
      {days.map((day, i) => {
        const a = fixed.find((f) => f.weekday === i + 1);
        return (
          <div key={day} className="flex gap-3 items-center">
            <label
              htmlFor={`fixed-${profile?.id ?? "new"}-${i}`}
              className="w-28"
            >
              {day}
            </label>
            <select
              className="p-2 border rounded bg-primary"
              id={`fixed-${profile?.id ?? "new"}-${i}`}
              value={a?.type ?? ""}
              onChange={(e) =>
                setDay(
                  i + 1,
                  e.target.value,
                  ["FROM", "UNTIL"].includes(e.target.value) ? "10:00" : null,
                )
              }
            >
              <option value="">Geen patroon</option>
              <option value="ALL_DAY">Hele dag</option>
              <option value="FROM">Vanaf</option>
              <option value="UNTIL">Tot</option>
              <option value="NONE">Niet</option>
            </select>
            {a && ["FROM", "UNTIL"].includes(a.type) && (
              <input
                aria-label="Vaste tijd"
                type="time"
                step="1800"
                required
                className="p-2 border rounded bg-primary"
                value={a.time ?? ""}
                onChange={(e) => setDay(i + 1, a.type, e.target.value)}
              />
            )}
          </div>
        );
      })}
      <button
        className="bg-accent text-white px-4 py-2 rounded"
        disabled={busy}
      >
        Opslaan
      </button>
      <p role="status">{message}</p>
    </form>
  );
}
