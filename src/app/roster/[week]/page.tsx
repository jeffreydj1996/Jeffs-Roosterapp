import AutoFillButton from "./AutoFillButton";
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import prisma from '@/lib/db';
import { isoWeekStart, formatIsoWeek } from '@/lib/isoWeek';
import Link from 'next/link';
import { notFound } from 'next/navigation'; 



interface Params {
  week: string;
}

<AutoFillButton weekId={week.id} />


export default async function RosterPage({ params }: { params: Params }) {
  const session = await getServerSession(authOptions);
  if (!session || !session.user) {
    notFound();
  }
  // Only managers or above can view roster
  const userId = Number(session.user.id);
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || (user.role === 'employee')) {
    return (
      <main className="p-4">
        <p>Je hebt geen toegang tot deze pagina.</p>
      </main>
    );
  }
  const [yearStr, weekStr] = params.week.split('-W');
  const isoYear = parseInt(yearStr, 10);
  const isoWeek = parseInt(weekStr, 10);
  if (isNaN(isoYear) || isNaN(isoWeek)) notFound();
  // Fetch week and shifts
  let week = await prisma.week.findFirst({
    where: { isoYear, isoWeek, companyId: user.companyId },
    include: { shifts: { include: { assignments: { include: { user: true } } } } },
  });
  if (!week) {
    week = await prisma.week.create({ data: { companyId: user.companyId, isoYear, isoWeek, state: 'DRAFT' } });
    week.shifts = [];
  }
  // Determine days array
  const weekStartDate = isoWeekStart(isoYear, isoWeek);
  const days: { date: string; shifts: typeof week.shifts }[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(weekStartDate);
    d.setDate(d.getDate() + i);
    const dateStr = d.toISOString().substring(0, 10);
    const dayShifts = week.shifts.filter((shift) => shift.date.toISOString().startsWith(dateStr));
    days.push({ date: dateStr, shifts: dayShifts });
  }
  return (
    <main className="p-4 space-y-4 max-w-5xl mx-auto">
      <h1 className="text-2xl font-semibold mb-2">Rooster week {formatIsoWeek(isoYear, isoWeek)}</h1>
      <div className="flex gap-4 mb-4">
        {week.state === 'DRAFT' && (
          <form action={`/api/roster/auto-fill?weekId=${week.id}`} method="post">
            <button type="submit" className="bg-secondary border border-border py-2 px-4 rounded">Auto-fill</button>
          </form>
        )}
        {week.state === 'DRAFT' && (
          <form action={`/api/weeks/${isoYear}-W${String(isoWeek).padStart(2, '0')}/publish`} method="post">
            <button type="submit" className="bg-accent text-white py-2 px-4 rounded">Publiceer</button>
          </form>
        )}
        {week.state === 'PUBLISHED' && <span className="px-4 py-2 bg-green-200 rounded">Gepubliceerd</span>}
      </div>
      <table className="w-full text-left border-collapse">
        <thead>
          <tr>
            <th className="border border-border p-2">Datum</th>
            <th className="border border-border p-2">Rol</th>
            <th className="border border-border p-2">Tijd</th>
            <th className="border border-border p-2">Medewerker(s)</th>
          </tr>
        </thead>
        <tbody>
          {days.map((day) => (
            day.shifts.length > 0 ? (
              day.shifts.map((shift) => (
                <tr key={shift.id}>
                  <td className="border border-border p-2">{new Date(day.date).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'short' })}</td>
                  <td className="border border-border p-2">{shift.role}</td>
                  <td className="border border-border p-2">{shift.startTime} – {shift.endTime}</td>
                  <td className="border border-border p-2">
                    {shift.assignments.length > 0 ? shift.assignments.map((a) => a.user?.name || a.user?.email).join(', ') : <em>open</em>}
                  </td>
                </tr>
              ))
            ) : (
              <tr key={day.date}>
                <td className="border border-border p-2">{new Date(day.date).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'short' })}</td>
                <td className="border border-border p-2" colSpan={3}><em>Geen diensten</em></td>
              </tr>
            )
          ))}
        </tbody>
      </table>
    </main>
  );
}