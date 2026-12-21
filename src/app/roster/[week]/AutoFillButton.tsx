"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
export default function AutoFillButton({
  weekId,
  week,
  canPublish,
  reviewRequested,
}: {
  weekId: number;
  week: string;
  canPublish: boolean;
  reviewRequested: boolean;
}) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const router = useRouter();
  async function action(mode: "fill" | "review" | "publish") {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(
        mode === "publish"
          ? `/api/weeks/${week}/publish`
          : mode === "review"
            ? `/api/roster/review?weekId=${weekId}`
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
        mode === "publish"
          ? "Rooster gepubliceerd."
          : mode === "review"
            ? "Rooster ter review gestuurd. Na wijzigingen opnieuw controleren."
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
          onClick={() => void action("fill")}
        >
          Vul open plaatsen
        </button>
        <button
          disabled={busy}
          className="border rounded px-4 py-2"
          onClick={() => void action("review")}
        >
          Ter review sturen
        </button>
        {canPublish && (
          <button
            disabled={busy || !reviewRequested}
            className="border rounded px-4 py-2"
            onClick={() => {
              if (
                window.confirm(
                  "Rooster publiceren en beschikbaarheid vergrendelen?",
                )
              )
                void action("publish");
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
