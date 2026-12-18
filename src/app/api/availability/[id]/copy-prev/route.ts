import prisma from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isoWeekStart } from '@/lib/isoWeek';

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  const id = Number(params.id);
  if (!Number.isSafeInteger(id) || id < 1) return NextResponse.json({ message: 'Invalid id' }, { status: 400 });
  const availabilityWeek = await prisma.availabilityWeek.findFirst({
    where: { id, user: { email: session.user.email } },
    include: { week: true, user: true },
  });
  if (!availabilityWeek) return NextResponse.json({ message: 'Not found' }, { status: 404 });
  const { week } = availabilityWeek;
  if (week.state !== 'DRAFT') return NextResponse.json({ message: 'Locked' }, { status: 423 });
  // Determine previous ISO week (with wrap-around)
  let prevYear = week.isoYear;
  let prevWeek = week.isoWeek - 1;
  if (prevWeek < 1) {
    prevYear = prevYear - 1;
    // Determine number of ISO weeks in previous year
    const lastDec28 = new Date(Date.UTC(prevYear, 11, 28));
    const prevWeeks = Math.ceil(((lastDec28.getTime() - new Date(Date.UTC(prevYear, 0, 1)).getTime()) / 86400000 + 1) / 7);
    prevWeek = prevWeeks;
  }
  // Find previous week record for same company
  const prevWeekRecord = await prisma.week.findFirst({
    where: {
      companyId: week.companyId,
      isoYear: prevYear,
      isoWeek: prevWeek,
    },
  });
  let entries: any[] = [];
  if (prevWeekRecord) {
    const prevAvailWeek = await prisma.availabilityWeek.findFirst({
      where: { weekId: prevWeekRecord.id, userId: availabilityWeek.userId },
      include: { items: true },
    });
    if (prevAvailWeek) {
      // Copy items but update dates to current week
      const thisWeekStart = isoWeekStart(week.isoYear, week.isoWeek);
      entries = prevAvailWeek.items.map((item) => {
        // Determine day offset from previous week's Monday
        const offset = (item.date.getUTCDay() + 6) % 7; // Monday=0
        const newDate = new Date(thisWeekStart);
        newDate.setUTCDate(newDate.getUTCDate() + offset);
        return {
          date: newDate.toISOString().substring(0, 10),
          type: item.type,
          time: item.time || '',
        };
      });
    }
  }
  // If nothing to copy, just return default All Day for each day
  if (entries.length === 0) {
    const start = isoWeekStart(week.isoYear, week.isoWeek);
    for (let i = 0; i < 7; i++) {
      const d = new Date(start);
      d.setUTCDate(d.getUTCDate() + i);
      entries.push({ date: d.toISOString().substring(0, 10), type: 'ALL_DAY', time: '' });
    }
  }
  return NextResponse.json({ entries });
}