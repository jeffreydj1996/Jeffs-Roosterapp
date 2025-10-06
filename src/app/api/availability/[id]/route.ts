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
  if (!session || !session.user) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  const id = parseInt(params.id, 10);
  const availabilityWeek = await prisma.availabilityWeek.findUnique({
    where: { id },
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
  if (!session || !session.user) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  const id = parseInt(params.id, 10);
  const availabilityWeek = await prisma.availabilityWeek.findUnique({ where: { id }, include: { week: true } });
  if (!availabilityWeek) return NextResponse.json({ message: 'Not found' }, { status: 404 });
  if (availabilityWeek.week.state !== 'DRAFT') return NextResponse.json({ message: 'Locked' }, { status: 423 });
  const body = await req.json();
  const entries = body.entries as { date: string; type: string; time?: string }[];
  // Delete existing items and recreate
  await prisma.availabilityItem.deleteMany({ where: { availabilityWeekId: id } });
  await prisma.availabilityItem.createMany({
    data: entries.map((e) => ({
      availabilityWeekId: id,
      date: new Date(e.date),
      type: e.type as any,
      time: e.time || null,
    })),
  });
  return NextResponse.json({ ok: true });
}