const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;

function parse(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1));
}

export interface PreviewResult {
  /** Working days the server is expected to charge (it recalculates and is the authority). */
  days: number;
  calendarDays: number;
  skipped: { date: string; reason: 'weekend' | 'holiday' }[];
  error?: string;
}

/**
 * Mirrors the documented leave rule for a live preview: weekends (company setting) and holidays are free, a
 * single-day half-day request costs 0.5, a range without working days is refused. Display only.
 */
export function previewWorkingDays(startIso: string, endIso: string, weekendDays: readonly string[], holidays: readonly string[], halfDay?: string | null): PreviewResult {
  const empty: PreviewResult = { days: 0, calendarDays: 0, skipped: [] };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startIso) || !/^\d{4}-\d{2}-\d{2}$/.test(endIso)) return empty;
  const start = parse(startIso);
  const end = parse(endIso);
  if (end < start) return { ...empty, error: 'The end date is before the start date' };
  if (start.getUTCFullYear() !== end.getUTCFullYear()) return { ...empty, error: 'A request cannot span two calendar years; submit one request per year' };
  const holidaySet = new Set(holidays);
  const weekend = new Set(weekendDays);
  let days = 0;
  let calendarDays = 0;
  const skipped: PreviewResult['skipped'] = [];
  for (let t = start.getTime(); t <= end.getTime(); t += 86_400_000) {
    const d = new Date(t);
    const iso = d.toISOString().slice(0, 10);
    calendarDays++;
    if (weekend.has(DAY_NAMES[d.getUTCDay()]!)) skipped.push({ date: iso, reason: 'weekend' });
    else if (holidaySet.has(iso)) skipped.push({ date: iso, reason: 'holiday' });
    else days++;
  }
  if (halfDay) {
    if (startIso !== endIso) return { days, calendarDays, skipped, error: 'A half day can only be requested for a single day' };
    return { days: days > 0 ? 0.5 : 0, calendarDays, skipped, ...(days === 0 ? { error: 'That day is not a working day' } : {}) };
  }
  return { days, calendarDays, skipped, ...(days === 0 ? { error: 'The selected dates contain no working days' } : {}) };
}

export function monthRange(year: number, month: number): { from: string; to: string } {
  const pad = (n: number) => String(n).padStart(2, '0');
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from: `${year}-${pad(month)}-01`, to: `${year}-${pad(month)}-${pad(last)}` };
}
