"use client";
import { useState } from "react";
import { signIn } from "next-auth/react";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      await signIn("email", { email, callbackUrl: "/", redirect: false });
      setSent(true);
    } catch {
      setSent(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col items-center justify-center min-h-screen px-4">
      <div className="max-w-md w-full bg-secondary p-6 rounded-lg shadow-md border border-border">
        <h1 className="text-2xl font-bold mb-4 text-center">
          Log in bij Jeff’s Roosterapp
        </h1>
        {sent ? (
          <p className="text-center">
            Als dit adres is uitgenodigd en e-mail beschikbaar is, ontvang je
            een inloglink. Controleer je inbox.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="flex flex-col">
              <label htmlFor="email" className="mb-1 text-sm font-medium">
                E-mailadres
              </label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="p-2 border border-border rounded bg-primary text-text"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full bg-accent text-white py-2 px-4 rounded disabled:opacity-50"
            >
              {loading ? "Verzenden..." : "Stuur magic link"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
