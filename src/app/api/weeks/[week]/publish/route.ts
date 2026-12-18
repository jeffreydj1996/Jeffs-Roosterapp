import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import prisma from '@/lib/db';

export async function POST(
  req: NextRequest,
  { params }: { params: { week: string } },
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  const user = await prisma.user.findUnique({ where: { email: session.user.email } });
  if (!user || (user.role !== 'ADMIN' && user.role !== 'OWNER')) return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
  const [yearStr, weekStr] = params.week.split('-W');
  const isoYear = parseInt(yearStr, 10);
  const isoWeek = parseInt(weekStr, 10);
  if (isNaN(isoYear) || isNaN(isoWeek)) return NextResponse.json({ message: 'Invalid param' }, { status: 400 });
  const week = await prisma.week.findFirst({ where: { isoYear, isoWeek, companyId: user.companyId } });
  if (!week) return NextResponse.json({ message: 'Week not found' }, { status: 404 });
  if (week.state !== 'DRAFT') return NextResponse.json({ message: 'Already published' }, { status: 400 });
  await prisma.week.update({
    where: { id: week.id },
    data: { state: 'PUBLISHED', publishAt: new Date(), lockedAt: new Date() },
  });
  return NextResponse.redirect(new URL('/roster/' + params.week, req.url), 303);
}