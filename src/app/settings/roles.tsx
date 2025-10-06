"use client";
import { useState, useEffect } from 'react';

// Roles available in the system; toggles allow enabling/disabling them for use in templates and assignments.
const allRoles = [
  { key: 'bediening', label: 'Bedieningsmedewerker' },
  { key: 'bar', label: 'Barmedewerker' },
  { key: 'barback', label: 'Barback' },
  { key: 'host', label: 'Host/Hostess' },
  { key: 'runner', label: 'Runner/Uitloper' },
  { key: 'allround', label: 'Allround' },
  { key: 'standby', label: 'Stand-by' },
  { key: 'barista', label: 'Barista' },
  { key: 'cocktail', label: 'Cocktail bartender' },
  { key: 'sommelier', label: 'Sommelier' },
  { key: 'chefderang', label: 'Chef de rang' },
];

export default function RolesSettings() {
  // In a full implementation, fetch from API
  const [enabled, setEnabled] = useState<Record<string, boolean>>({});

  useEffect(() => {
    // Fetch from API (placeholder)
    const initial: Record<string, boolean> = {};
    allRoles.forEach((role) => { initial[role.key] = true; });
    setEnabled(initial);
  }, []);

  function toggleRole(role: string) {
    setEnabled((prev) => ({ ...prev, [role]: !prev[role] }));
    // TODO: send update to server
  }

  return (
    <main className="p-4 max-w-xl mx-auto space-y-4">
      <h1 className="text-2xl font-semibold mb-2">Rollen en bevoegdheden</h1>
      <p className="text-sm mb-4">Schakel rollen in of uit om ze beschikbaar te maken tijdens het plannen.</p>
      <div className="space-y-2">
        {allRoles.map((role) => (
          <div key={role.key} className="flex items-center justify-between p-2 border border-border rounded bg-secondary">
            <span>{role.label}</span>
            <input
              type="checkbox"
              checked={enabled[role.key] || false}
              onChange={() => toggleRole(role.key)}
            />
          </div>
        ))}
      </div>
    </main>
  );
}