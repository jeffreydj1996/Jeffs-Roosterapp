"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { AvailabilityEntry } from "@/lib/availability";
type Preview = {
  token: string;
  errors: string[];
  people: {
    userId: number;
    name: string;
    entries: AvailabilityEntry[];
    existing: boolean;
  }[];
  requiresOverwrite: boolean;
  imported: number;
};
const names = {
  ALL_DAY: "Hele dag",
  NONE: "Niet beschikbaar",
  FROM: "Vanaf",
  UNTIL: "Tot",
};
export default function AvailabilityImport({
  weekId,
  dates,
  week,
}: {
  weekId: number;
  dates: string[];
  week: string;
}) {
  const [file, setFile] = useState<File | null>(null),
    [preview, setPreview] = useState<Preview | null>(null),
    [overwrite, setOverwrite] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const router = useRouter();
  function template() {
    const data =
      "\uFEFFmedewerker;datum;beschikbaarheid;tijd\r\n" +
      dates.map((d) => `;${d};;`).join("\r\n") +
      "\r\n";
    const url = URL.createObjectURL(
      new Blob([data], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `beschikbaarheid-${week}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }
  async function run(apply: boolean) {
    if (!file) return;
    setBusy(true);
    setMessage("");
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("action", apply ? "apply" : "preview");
      if (apply && preview) {
        body.append("token", preview.token);
        body.append("overwrite", overwrite ? "yes" : "no");
      }
      const res = await fetch(
        `/api/roster/availability-import?weekId=${weekId}`,
        { method: "POST", body },
      );
      const json = await res.json();
      if (!res.ok) {
        setMessage(json.error ?? "Import mislukt.");
        setPreview(null);
        return;
      }
      if (apply) {
        setMessage(
          `Beschikbaarheid van ${json.imported} medewerker(s) opgeslagen.`,
        );
        setPreview(null);
        router.refresh();
      } else {
        setPreview(json);
        setOverwrite(false);
      }
    } catch {
      setMessage("Verbinding mislukt.");
      setPreview(null);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="border border-border rounded-lg p-4 space-y-3">
      <h2 className="font-semibold text-lg">Beschikbaarheid importeren</h2>
      <p className="text-sm">
        Upload Excel (.xlsx, eerste tabblad) of CSV voor {week}. Gebruik de vier
        voorbeeldkolommen en zeven dagen per medewerker. Naam of exact
        e-mailadres, datum, ALL_DAY / FROM / UNTIL / NONE (of hele dag / vanaf /
        tot / niet beschikbaar), tijd alleen bij vanaf/tot.
      </p>
      <button className="underline text-accent" onClick={template}>
        Download CSV-voorbeeld voor deze week
      </button>
      <div className="flex flex-wrap gap-3 items-center">
        <input
          aria-label="Beschikbaarheidsbestand"
          type="file"
          accept=".xlsx,.csv"
          disabled={busy}
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setPreview(null);
            setOverwrite(false);
            setMessage("");
          }}
        />
        <button
          className="border border-border rounded px-3 py-2"
          disabled={!file || busy}
          onClick={() => void run(false)}
        >
          Controleer bestand
        </button>
      </div>
      {preview && (
        <div className="space-y-3">
          <p className="font-medium">
            {preview.people.length} medewerker(s) herkend.{" "}
            {preview.errors.length} fout(en).
          </p>
          {preview.errors.length > 0 && (
            <ul className="text-sm list-disc pl-5 text-accent">
              {preview.errors.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          )}
          <div className="overflow-x-auto">
            <table className="text-sm w-full min-w-[720px]">
              <thead>
                <tr>
                  <th className="text-left">Medewerker</th>
                  {dates.map((d) => (
                    <th key={d}>{d.slice(5)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.people.map((p) => (
                  <tr key={p.userId} className="border-t border-border">
                    <th className="text-left p-2">
                      {p.name}
                      {p.existing && (
                        <span className="block text-accent">Overschrijven</span>
                      )}
                    </th>
                    {p.entries.map((e) => (
                      <td key={e.date} className="p-2">
                        {names[e.type]} {e.time}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.requiresOverwrite && (
            <label className="flex gap-2">
              <input
                type="checkbox"
                checked={overwrite}
                onChange={(e) => setOverwrite(e.target.checked)}
                disabled={busy}
              />{" "}
              Ik bevestig het vervangen van bestaande beschikbaarheid.
            </label>
          )}
          <button
            className="bg-accent text-white rounded px-4 py-2"
            disabled={
              busy ||
              !!preview.errors.length ||
              !preview.people.length ||
              (preview.requiresOverwrite && !overwrite)
            }
            onClick={() => void run(true)}
          >
            Beschikbaarheid opslaan
          </button>
        </div>
      )}
      <p role="status" className="text-sm">
        {message}
      </p>
    </section>
  );
}
