type Shift = {
  id: number;
  date: string;
  role: string;
  start: string;
  end: string;
  assignments: { userId: number }[];
};
type Change = {
  action: "added" | "removed";
  userId: number;
  shiftId: number;
  date: string;
  role: string;
  start: string;
  end: string;
};
// Snapshots are written by the publication service; expose only authorized assignments.
export function revisionChanges(
  previous: unknown,
  current: unknown,
  userId?: number,
): Change[] {
  const placements = (snapshot: unknown) => {
    if (!Array.isArray(snapshot))
      return new Map<string, Omit<Change, "action">>();
    return new Map<string, Omit<Change, "action">>(
      (snapshot as Shift[]).flatMap((s) =>
        s.assignments
          .filter((a) => userId === undefined || a.userId === userId)
          .map(
            (a) =>
              [
                `${s.id}:${a.userId}:${s.date}:${s.start}:${s.end}:${s.role}`,
                {
                  userId: a.userId,
                  shiftId: s.id,
                  date: s.date.slice(0, 10),
                  role: s.role,
                  start: s.start,
                  end: s.end,
                },
              ] as const,
          ),
      ),
    );
  };
  const old = placements(previous),
    next = placements(current);
  return [
    ...[...old]
      .filter(([key]) => !next.has(key))
      .map(([, p]) => ({ ...p, action: "removed" as const })),
    ...[...next]
      .filter(([key]) => !old.has(key))
      .map(([, p]) => ({ ...p, action: "added" as const })),
  ].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.shiftId - b.shiftId ||
      a.userId - b.userId,
  );
}
