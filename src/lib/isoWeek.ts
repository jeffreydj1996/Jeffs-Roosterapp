// Helper functions for ISO week calculations
// ISO week starts on Monday (1) and ends on Sunday (7)

export function getCurrentIsoWeek(date = new Date()) {
  const isoYear = getIsoYear(date);
  const isoWeek = getIsoWeek(date);
  return { isoYear, isoWeek };
}

export function getIsoYear(date: Date): number {
  const thursday = new Date(date);
  thursday.setDate(date.getDate() + (4 - ((date.getDay() + 6) % 7)));
  return thursday.getFullYear();
}

export function getIsoWeek(date: Date): number {
  const thursday = new Date(date);
  thursday.setDate(date.getDate() + (4 - ((date.getDay() + 6) % 7)));
  const startOfYear = new Date(thursday.getFullYear(), 0, 1);
  const diff = thursday.getTime() - startOfYear.getTime();
  return Math.floor(diff / (7 * 24 * 60 * 60 * 1000)) + 1;
}

export function isoWeekStart(isoYear: number, isoWeek: number): Date {
  // Find the date of the Monday of a given ISO week
  const simple = new Date(Date.UTC(isoYear, 0, 1 + (isoWeek - 1) * 7));
  const dow = simple.getUTCDay();
  const monday = simple;
  if (dow <= 4) monday.setUTCDate(simple.getUTCDate() - (dow - 1));
  else monday.setUTCDate(simple.getUTCDate() + (8 - dow));
  return new Date(monday);
}

export function formatIsoWeek(isoYear: number, isoWeek: number): string {
  return `${isoYear}-W${String(isoWeek).padStart(2, '0')}`;
}