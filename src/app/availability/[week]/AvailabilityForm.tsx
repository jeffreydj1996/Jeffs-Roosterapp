"use client";
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';

type Entry = {
  date: string;
  type: 'ALL_DAY' | 'FROM' | 'UNTIL' | 'NONE';
  time: string;
};

export default function AvailabilityForm({
  weekId,
  userId,
  entries: initialEntries,
  locked,
}: {
  weekId: number;
  userId: number;
  entries: Entry[];
  locked: boolean;
}) {
  const [entries, setEntries] = useState<Entry[]>(initialEntries);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  if (locked) {
    return (
      <div className="space-y-2">
        {entries.map((entry) => (
          <div key={entry.date} className="flex items-center justify-between p-2 border border-border rounded bg-secondary">
            <span>{new Date(entry.date).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'short' })}</span>
            <span>{entry.type === 'ALL_DAY' ? 'Hele dag' : entry.type === 'NONE' ? 'Niet beschikbaar' : `${entry.type === 'FROM' ? 'Vanaf' : 'Tot'} ${entry.time}`}</span>
          </div>
        ))}
        <p className="italic mt-4">De week is gepubliceerd en kan niet meer worden aangepast.</p>
      </div>
    );
  }

  function handleTypeChange(index: number, type: Entry['type']) {
    const next = [...entries];
    next[index] = { ...next[index], type };
    if (type === 'ALL_DAY' || type === 'NONE') {
      next[index].time = '';
    }
    setEntries(next);
  }

  function handleTimeChange(index: number, time: string) {
    const next = [...entries];
    next[index] = { ...next[index], time };
    setEntries(next);
  }

  async function handleCopyPrev() {
    startTransition(async () => {
      const res = await fetch(`/api/availability/${weekId}/copy-prev`, { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        setEntries(data.entries);
      }
    });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const body = { entries };
      const res = await fetch(`/api/availability/${weekId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        router.refresh();
      }
    });
  }

  return (
    <form onSubmit={handleSave} className="space-y-4">
      {entries.map((entry, index) => (
        <div key={entry.date} className="flex items-center justify-between gap-4 p-2 border border-border rounded bg-secondary">
          <div className="w-1/3">
            {new Date(entry.date).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'short' })}
          </div>
          <div className="flex-1 flex gap-2">
            <select
              value={entry.type}
              onChange={(e) => handleTypeChange(index, e.target.value as Entry['type'])}
              className="p-1 border border-border rounded bg-primary text-text"
            >
              <option value="ALL_DAY">Hele dag</option>
              <option value="FROM">Vanaf</option>
              <option value="UNTIL">Tot</option>
              <option value="NONE">Niet</option>
            </select>
            {(entry.type === 'FROM' || entry.type === 'UNTIL') && (
              <input
                type="time"
                step={1800}
                value={entry.time || ''}
                onChange={(e) => handleTimeChange(index, e.target.value)}
                className="p-1 border border-border rounded bg-primary text-text"
              />
            )}
          </div>
        </div>
      ))}
      <div className="flex justify-between gap-4">
        <button
          type="button"
          onClick={handleCopyPrev}
          className="bg-secondary border border-border py-2 px-4 rounded"
          disabled={pending}
        >
          Kopieer vorige week
        </button>
        <button
          type="submit"
          className="bg-accent text-white py-2 px-4 rounded"
          disabled={pending}
        >
          Opslaan
        </button>
      </div>
    </form>
  );
}