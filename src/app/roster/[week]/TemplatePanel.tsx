"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Demand } from "@/lib/planning/demand";
import { fieldClass } from "./ShiftForm";
type Preview = {
  token: string;
  blocked: boolean;
  template: string;
  add: Demand[];
  remove: { date: string; role: string; start: string; end: string }[];
  skipped: number;
};
export default function TemplatePanel({
  weekId,
  dates,
  templates,
  canSave,
}: {
  weekId: number;
  dates: string[];
  templates: { id: number; name: string }[];
  canSave: boolean;
}) {
  const [templateId, setTemplateId] = useState(""),
    [days, setDays] = useState(dates),
    [mode, setMode] = useState<"append" | "replace">("append"),
    [preview, setPreview] = useState<Preview | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [name, setName] = useState("");
  const router = useRouter();
  async function send(action: string) {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(`/api/roster/templates?weekId=${weekId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          name,
          templateId: Number(templateId),
          dates: days,
          mode,
          token: preview?.token,
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setPreview(null);
        setMessage(j.error);
        return;
      }
      if (action === "preview") setPreview(j);
      else {
        setPreview(null);
        setMessage(
          action === "save"
            ? "Template opgeslagen, zonder medewerkers."
            : "Template toegepast.",
        );
        if (action === "save") setName("");
        router.refresh();
      }
    } catch {
      setMessage("Verbinding mislukt.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="border border-border rounded-lg bg-primary p-4">
      <summary className="cursor-pointer font-semibold">Weektemplates</summary>
      <div className="mt-4 space-y-4 text-sm">
        {canSave && (
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void send("save");
            }}
          >
            <label className="flex-1">
              Huidige diensten opslaan als template
              <input
                className={fieldClass}
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Bijv. rustige week"
              />
            </label>
            <button
              className="border px-3 py-2 rounded-md"
              disabled={busy || !name.trim()}
            >
              Opslaan
            </button>
          </form>
        )}
        <label>
          Template
          <select
            className={fieldClass}
            value={templateId}
            onChange={(e) => {
              setTemplateId(e.target.value);
              setPreview(null);
            }}
          >
            <option value="">Selecteer template</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap gap-3">
          {dates.map((d) => (
            <label key={d} className="flex gap-1 items-center">
              <input
                type="checkbox"
                checked={days.includes(d)}
                onChange={(e) => {
                  setDays((old) =>
                    e.target.checked ? [...old, d] : old.filter((x) => x !== d),
                  );
                  setPreview(null);
                }}
              />
              {new Date(d + "T00:00:00Z").toLocaleDateString("nl-NL", {
                weekday: "short",
                day: "numeric",
                timeZone: "UTC",
              })}
            </label>
          ))}
        </div>
        <div className="flex gap-4 flex-wrap">
          <label>
            <input
              type="radio"
              name="mode"
              checked={mode === "append"}
              onChange={() => {
                setMode("append");
                setPreview(null);
              }}
            />{" "}
            Aanvullen
          </label>
          <label>
            <input
              type="radio"
              name="mode"
              checked={mode === "replace"}
              onChange={() => {
                setMode("replace");
                setPreview(null);
              }}
            />{" "}
            Lege diensten vervangen
          </label>
        </div>
        <button
          disabled={busy || !templateId || !days.length}
          onClick={() => void send("preview")}
          className="border rounded-md px-3 py-2"
        >
          Voorbeeld bekijken
        </button>
        {preview && (
          <div className="p-3 bg-secondary rounded-md space-y-2">
            <p className="font-medium">
              {preview.template}: {preview.add.length} toevoegen,{" "}
              {preview.remove.length} verwijderen, {preview.skipped} al
              aanwezig.
            </p>
            {preview.blocked && (
              <p role="alert" className="text-accent">
                Vervangen geblokkeerd: er zijn al medewerkers toegewezen.
              </p>
            )}
            <div className="max-h-60 overflow-y-auto">
              {preview.add.map((d, i) => (
                <div key={i}>
                  + {d.date} · {d.role} {d.start}–{d.end} · {d.requiredCount}{" "}
                  plaatsen
                </div>
              ))}
              {preview.remove.map((d, i) => (
                <div key={i}>
                  − {d.date} · {d.role} {d.start}–{d.end}
                </div>
              ))}
            </div>
            <button
              disabled={preview.blocked || busy}
              className="bg-accent text-white px-3 py-2 rounded-md disabled:opacity-50"
              onClick={() => void send("apply")}
            >
              Bevestig toepassing
            </button>
          </div>
        )}
        <p role="status">{message}</p>
      </div>
    </details>
  );
}
