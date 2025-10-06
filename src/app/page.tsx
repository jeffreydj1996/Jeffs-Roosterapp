import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import Link from 'next/link';

export default async function Dashboard() {
  const session = await getServerSession(authOptions);
  if (!session) {
    return (
      <main className="flex flex-col items-center justify-center min-h-screen p-4">
        <h1 className="text-2xl mb-4">Welkom bij Jeff’s Roosterapp</h1>
        <p>Je bent niet ingelogd. <Link href="/login" className="text-accent underline">Log in</Link> om verder te gaan.</p>
      </main>
    );
  }
  // Determine iso week for navigation
  const today = new Date();
  const isoYear = new Date(today).getFullYear();
  const isoWeek = (() => {
    const d = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  })();
  const weekParam = `${isoYear}-W${String(isoWeek).padStart(2, '0')}`;
  return (
    <main className="p-4 space-y-6">
      <h1 className="text-3xl font-bold">Dashboard</h1>
      <p>Welkom, {session.user?.email}</p>
      <div className="space-x-4">
        <Link href={`/availability/${weekParam}`} className="text-accent underline">
          Mijn beschikbaarheid
        </Link>
        <Link href={`/roster/${weekParam}`} className="text-accent underline">
          Weekrooster
        </Link>
        <Link href="/settings" className="text-accent underline">
          Instellingen
        </Link>
      </div>
    </main>
  );
}