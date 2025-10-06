"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";

export default function AutoFillButton({ weekId }: { weekId: number }) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  async function handleClick() {
    const res = await fetch(`/api/roster/auto-fill?weekId=${weekId}`, { method: "POST" });
    if (!res.ok) {
      let msg = `Auto-fill mislukt (${res.status})`;
      try {
        const j = await res.json();
        if (j?.error) msg = `Auto-fill mislukt: ${j.error}`;
      } catch {}
      alert(msg);
      return;
    }
    // optioneel: toon resultaat
    // const j = await res.json();
    // alert(`Auto-fill klaar: ${j.created ?? 0} toewijzingen gemaakt`);
    startTransition(() => router.refresh());
  }

  return (
    <button
      onClick={handleClick}
      disabled={pending}
      className="px-3 py-2 border rounded"
      aria-busy={pending}
    >
      {pending ? "Bezig..." : "Auto-fill"}
    </button>
  );
}

