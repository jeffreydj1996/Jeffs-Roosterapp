import prisma from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';

// GET availability for a given availabilityWeek id
export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  const id = Number(params.id);
  if (!Number.isSafeInteger(id) || id < 1) return NextResponse.json({ message: 'Invalid id' }, { status: 400 });
  const availabilityWeek = await prisma.availabilityWeek.findFirst({
    where: { id, user: { email: session.user.email } },
    include: { items: true },
  });
  if (!availabilityWeek) return NextResponse.json({ message: 'Not found' }, { status: 404 });
  return NextResponse.json(availabilityWeek);
}

// PUT to update availability items for a given availabilityWeek id
export async function PUT(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  const id = Number(params.id);
  if (!Number.isSafeInteger(id) || id < 1) return NextResponse.json({ message: 'Invalid id' }, { status: 400 });
  const availabilityWeek = await prisma.availabilityWeek.findFirst({ where: { id, user: { email: session.user.email } }, include: { week: true } });
  if (!availabilityWeek) return NextResponse.json({ message: 'Not found' }, { status: 404 });
  if (availabilityWeek.week.state !== 'DRAFT') return NextResponse.json({ message: 'Locked' }, { status: 423 });
  const body = await req.json();
  const entries = body.entries as { date: string; type: string; time?: string }[];
  // Delete existing items and recreate
  await prisma.availabilityItem.deleteMany({ where: { weekAvailId: id } });
  await prisma.availabilityItem.createMany({
    data: entries.map((e) => ({
      weekAvailId: id,
      date: new Date(e.date),
      type: e.type as any,
      time: e.time || null,
    })),
  });
  return NextResponse.json({ ok: true });
}