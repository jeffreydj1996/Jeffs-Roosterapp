"use client";
import { useState } from 'react';

interface RuleItem {
  id: string;
  label: string;
  description: string;
  enabled: boolean;
  weight?: number;
}

// Hard and soft rules; default values replicate the specification
const defaultRules: RuleItem[] = [
  { id: 'maxOnePerDay', label: 'Maximaal 1 dienst per dag', description: '', enabled: true },
  { id: 'availabilityRequired', label: 'Beschikbaarheid vereist', description: '', enabled: true },
  { id: 'roleQualification', label: 'Rolkwalificatie vereist', description: '', enabled: true },
  { id: 'restHours', label: 'Minimale rusttijd', description: 'Minimaal 11 uur tussen diensten', enabled: true },
  { id: 'maxShiftDuration', label: 'Maximale dienstduur', description: 'Max 10 uur per dienst', enabled: true },
  { id: 'mentorWhenStudent', label: 'Mentor bij leerling', description: '', enabled: true },
  { id: 'shiftLeader', label: 'Shiftleader vereist', description: '', enabled: true },
  // Soft rules example
  { id: 'fairWeekend', label: 'Evenredige weekendverdeling', description: 'Streef naar gelijk aantal weekenddiensten', enabled: true, weight: 3 },
];

export default function RulesSettings() {
  const [rules, setRules] = useState<RuleItem[]>(defaultRules);
  function toggleRule(id: string) {
    setRules((prev) => prev.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)));
    // TODO: update server
  }
  return (
    <main className="p-4 max-w-2xl mx-auto space-y-4">
      <h1 className="text-2xl font-semibold mb-2">Roosterregels</h1>
      <p>Configureer welke regels worden toegepast bij het automatisch vullen van het rooster.</p>
      <table className="w-full text-left border-collapse">
        <thead>
          <tr>
            <th className="border border-border p-2">Regel</th>
            <th className="border border-border p-2">Actief</th>
            <th className="border border-border p-2">Gewicht</th>
          </tr>
        </thead>
        <tbody>
          {rules.map((rule) => (
            <tr key={rule.id}>
              <td className="border border-border p-2">
                <div className="font-medium">{rule.label}</div>
                <div className="text-xs text-gray-500">{rule.description}</div>
              </td>
              <td className="border border-border p-2 text-center">
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  onChange={() => toggleRule(rule.id)}
                />
              </td>
              <td className="border border-border p-2">
                {rule.weight !== undefined ? (
                  <input
                    type="number"
                    value={rule.weight}
                    min={-10}
                    max={10}
                    step={1}
                    className="w-16 p-1 border border-border rounded"
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setRules((prev) => prev.map((r) => (r.id === rule.id ? { ...r, weight: val } : r)));
                    }}
                  />
                ) : (
                  '-'
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}