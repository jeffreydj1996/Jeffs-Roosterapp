import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import prisma from '@/lib/db';
import { autoFillWeek } from '@/lib/rules';

export async function POST(req: NextRequest) {
  try {
    // 1) Auth
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // 2) Input
    const weekIdParam = req.nextUrl.searchParams.get('weekId');
    if (!weekIdParam) return NextResponse.json({ error: 'Missing weekId' }, { status: 400 });
    const weekId = Number(weekIdParam);
    if (Number.isNaN(weekId)) return NextResponse.json({ error: 'Invalid weekId' }, { status: 400 });

    // 3) Load user + week
    const [user, week] = await Promise.all([
      prisma.user.findUnique({
        where: { email: session.user.email },
        select: { id: true, role: true, companyId: true },
      }),
      prisma.week.findUnique({
        where: { id: weekId },
        select: { id: true, companyId: true, state: true },
      }),
    ]);

    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    // 4) Authorisatie: OWNER/ADMIN/MANAGER toegestaan
    const allowed = new Set(['OWNER', 'ADMIN', 'MANAGER']);
    if (!allowed.has(user.role)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    if (!week) return NextResponse.json({ error: 'Week not found' }, { status: 404 });
    if (week.companyId !== user.companyId) {
      return NextResponse.json({ error: 'Week does not belong to your company' }, { status: 403 });
    }

    if (week.state !== 'DRAFT') return NextResponse.json({ error: 'Week is gepubliceerd' }, { status: 423 });

    // 5) Rule-engine
    const assignments = await autoFillWeek(weekId);
    if (!assignments?.length) {
      return NextResponse.json({ ok: true, created: 0, message: 'No assignments generated' });
    }

    // 6) Opslaan, dupes overslaan
    const data = assignments.map((a) => ({
      shiftId: a.shiftId,
      userId: a.userId,
      source: 'auto' as const,
      locked: false,
    }));

    const result = await prisma.assignment.createMany({
      data,
      skipDuplicates: true,
    });

    return NextResponse.json({ ok: true, created: result.count });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
