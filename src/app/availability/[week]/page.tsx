import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import prisma from '@/lib/db';
import { isoWeekStart, formatIsoWeek } from '@/lib/isoWeek';
import AvailabilityForm from './AvailabilityForm';
import { notFound } from 'next/navigation';

interface Params {
  week: string; // format YYYY-Www
}

export default async function AvailabilityPage({ params }: { params: Params }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    notFound();
  }
  const profile = await prisma.user.findUnique({ where: { email: session.user.email } });
  if (!profile) notFound();
  const userId = profile.id;
  const [yearStr, weekStr] = params.week.split('-W');
  const isoYear = parseInt(yearStr, 10);
  const isoWeek = parseInt(weekStr, 10);
  if (isNaN(isoYear) || isNaN(isoWeek)) {
    notFound();
  }
  // Find or create the week record
  let week = await prisma.week.findFirst({
    where: { isoYear, isoWeek, company: { users: { some: { id: userId } } } },
  });
  if (!week) {
    // Determine the user's company
    const user = await prisma.user.findUnique({ where: { id: userId }, include: { company: true } });
    if (!user) notFound();
    week = await prisma.week.create({
      data: {
        companyId: user.companyId,
        isoYear,
        isoWeek,
        state: 'DRAFT',
      },
    });
  }
  // Check for existing availability week for this user
  let availabilityWeek = await prisma.availabilityWeek.findFirst({
    where: { weekId: week.id, userId },
    include: { items: true },
  });
  if (!availabilityWeek) {
    availabilityWeek = await prisma.availabilityWeek.create({
      data: {
        weekId: week.id,
        userId,
      },
      include: { items: true },
    });
  }
  // Determine if week is published (lock editing)
  const isLocked = week.state !== 'DRAFT';
  // Determine dates for Monday to Sunday of this week
  const weekStart = isoWeekStart(isoYear, isoWeek);
  const dates: string[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + i);
    dates.push(d.toISOString().substring(0, 10));
  }
  // Build day entries from existing items
  const entries = dates.map((date) => {
    const item = availabilityWeek!.items.find((it) => it.date.toISOString().startsWith(date));
    return {
      date,
      type: item?.type ?? 'ALL_DAY',
      time: item?.time ?? '',
    };
  });
  return (
    <main className="p-4 max-w-3xl mx-auto">
      <h1 className="text-2xl font-semibold mb-4">Beschikbaarheid week {formatIsoWeek(isoYear, isoWeek)}</h1>
      <AvailabilityForm
        weekId={availabilityWeek.id}
        userId={userId}
        entries={entries}
        locked={isLocked}
      />
    </main>
  );
}