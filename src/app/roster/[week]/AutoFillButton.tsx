"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
export default function AutoFillButton({
  weekId,
  week,
  canPublish,
}: {
  weekId: number;
  week: string;
  canPublish: boolean;
}) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const router = useRouter();
  async function action(publish: boolean) {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(
        publish
          ? `/api/weeks/${week}/publish`
          : `/api/roster/auto-fill?weekId=${weekId}`,
        { method: "POST" },
      );
      const j = await res.json();
      if (!res.ok) {
        const codes = j.violations?.map((v: { code: string }) => v.code) ?? [];
        setMessage(
          `${j.error ?? "Rooster kan niet worden aangepast."}${codes.length ? " (" + [...new Set(codes)].join(", ") + ")" : ""}`,
        );
        return;
      }
      setMessage(
        publish
          ? "Rooster gepubliceerd."
          : `${j.created} plaatsen ingevuld, ${j.unfilled.reduce((n: number, x: { open: number }) => n + x.open, 0)} open. ${j.status === "best-found" ? "Beste gevonden resultaat binnen de zoekgrens." : ""}`,
      );
      router.refresh();
    } catch {
      setMessage("Verbinding mislukt.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2">
      <div className="flex gap-2 flex-wrap">
        <button
          disabled={busy}
          className="bg-accent text-white rounded px-4 py-2"
          onClick={() => void action(false)}
        >
          Vul open plaatsen
        </button>
        {canPublish && (
          <button
            disabled={busy}
            className="border rounded px-4 py-2"
            onClick={() => {
              if (
                window.confirm(
                  "Rooster publiceren en beschikbaarheid vergrendelen?",
                )
              )
                void action(true);
            }}
          >
            Publiceer
          </button>
        )}
      </div>
      <p role="status" aria-live="polite" className="text-sm">
        {message}
      </p>
    </div>
  );
}
