import { Role, ShiftStatus, UserRole, PrismaClient, Shift, Assignment, User, ShiftTemplateItem } from '@prisma/client';
import prisma from './db';

/**
 * Core auto-fill scoring engine.
 * This function takes all unassigned shifts and candidates, applies hard constraints and assigns scores
 * based on soft constraints. It returns a list of assignments to be created.
 *
 * NOTE: This is a simplified placeholder implementation. A production-grade solution would require
 * a more robust scheduler/optimizer and configurable weighting.
 */
export async function autoFillWeek(weekId: number): Promise<Assignment[]> {
  // Fetch all shifts that are unassigned
  const shifts = await prisma.shift.findMany({
    where: { weekId, status: ShiftStatus.UNASSIGNED },
    include: { assignments: true },
  });
  const week = await prisma.week.findUnique({ where: { id: weekId }, include: { availabilityWeek: { include: { user: true, items: true } } } });
  if (!week) throw new Error('Week not found');
  const assignments: Assignment[] = [];

  // For each shift, determine eligible candidates and pick one based on a naive scoring.
  for (const shift of shifts) {
    // Candidates are employees in the same company
    const candidates = await prisma.user.findMany({
      where: { companyId: week.companyId, role: { in: [UserRole.employee, UserRole.manager] } },
    });
    let bestCandidate: User | null = null;
    let bestScore = -Infinity;
    for (const candidate of candidates) {
      // Apply hard constraints: role qualification, availability etc.
      if (!canPerformRole(candidate, shift.role)) continue;
      if (!isAvailable(candidate, shift.date, shift.startTime, shift.endTime, week)) continue;
      // Compute a basic score (prefer preferences matching)
      let score = 0;
      if (candidate.preferShiftId) {
        // TODO: incorporate shift preferences into scoring
        score += 1;
      }
      if (candidate.isShiftLeader) {
        score += 2;
      }
      if (candidate.isMentor) {
        score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        bestCandidate = candidate;
      }
    }
    if (bestCandidate) {
      assignments.push({
        id: 0,
        shiftId: shift.id,
        userId: bestCandidate.id,
        source: 'auto',
        locked: false,
        user: bestCandidate,
        shift,
      } as Assignment);
    }
  }
  return assignments;
}

function canPerformRole(user: User, role: Role): boolean {
  // Placeholder: in the real implementation we'd check the user’s role list or skills
  return true;
}

function isAvailable(user: User, date: Date, start: string, end: string, week: any): boolean {
  // Simplified availability check: ensure the user has a week availability entry and the type is not NONE
  const avail = week.availabilityWeek.find((aw: any) => aw.userId === user.id);
  if (!avail) return false;
  const day = avail.items.find((item: any) => new Date(item.date).getTime() === date.getTime());
  if (!day) return true; // default to available
  if (day.type === 'NONE') return false;
  // TODO: handle FROM/UNTIL times vs. shift
  return true;
}