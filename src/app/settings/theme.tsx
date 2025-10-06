"use client";
import { useState, useRef } from 'react';

export default function ThemeSettings() {
  const [light, setLight] = useState({ primary: '#ffffff', secondary: '#f2f0ed', accent: '#7a0026', text: '#000000', border: '#e5e1dc', accentWeak: '#f7ecef' });
  const [dark, setDark] = useState({ primary: '#0f0f10', secondary: '#171516', accent: '#c33555', text: '#ffffff', border: '#2a2426', accentWeak: '#2a0f17' });
  const logoRef = useRef<HTMLInputElement>(null);
  function handleColorChange(mode: 'light' | 'dark', key: string, value: string) {
    if (mode === 'light') setLight((prev) => ({ ...prev, [key]: value }));
    else setDark((prev) => ({ ...prev, [key]: value }));
  }
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    // TODO: send to API
    alert('Thema opgeslagen (stub)');
  }
  return (
    <main className="p-4 max-w-3xl mx-auto space-y-4">
      <h1 className="text-2xl font-semibold mb-2">Vormgeving</h1>
      <form onSubmit={handleSubmit} className="space-y-6">
        <div>
          <label className="block font-medium mb-2">Logo upload</label>
          <input type="file" accept="image/*" ref={logoRef} />
        </div>
        <div className="flex gap-8">
          {(['light', 'dark'] as const).map((mode) => (
            <div key={mode} className="flex-1 space-y-2">
              <h2 className="font-semibold mb-1">{mode === 'light' ? 'Lichte modus' : 'Donkere modus'}</h2>
              {Object.keys(light).map((key) => (
                <div key={key} className="flex items-center justify-between gap-2">
                  <label className="w-24 capitalize">{key}</label>
                  <input
                    type="color"
                    value={mode === 'light' ? light[key as keyof typeof light] : dark[key as keyof typeof dark]}
                    onChange={(e) => handleColorChange(mode, key, e.target.value)}
                    className="h-8 w-16 p-0 border border-border"
                  />
                </div>
              ))}
            </div>
          ))}
        </div>
        <button type="submit" className="bg-accent text-white py-2 px-4 rounded">Opslaan</button>
      </form>
    </main>
  );
}