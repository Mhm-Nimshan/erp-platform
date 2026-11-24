/** Pure date logic for leave. All dates are calendar dates (YYYY-MM-DD) handled in UTC, never local time. */

const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
export type DayName = (typeof DAY_NAMES)[number];

export const dayNumber = (name: string): number => DAY_NAMES.indexOf(name as DayName);

export function toDate(s: string): Date {
  return new Date(`${s}T00:00:00Z`);
}

export const toIso = (d: Date): string => d.toISOString().slice(0, 10);

/** Every calendar date from start to end inclusive. */
export function eachDate(start: Date, end: Date): Date[] {
  const out: Date[] = [];
  for (let t = start.getTime(); t <= end.getTime(); t += 86_400_000) out.push(new Date(t));
  return out;
}

/**
 * Leave days charged for a request: calendar days minus weekend days and public/company holidays.
 * A half-day request on a working day counts 0.5 (and 0 if the day is not a working day).
 */
export function countLeaveDays(start: Date, end: Date, weekendDays: ReadonlySet<number>, holidays: ReadonlySet<string>, halfDay = false): number {
  let days = 0;
  for (const d of eachDate(start, end)) {
    if (weekendDays.has(d.getUTCDay()) || holidays.has(toIso(d))) continue;
    days += 1;
  }
  return halfDay ? days * 0.5 : days;
}

/** Rounds to the nearest half day (entitlements are granted in 0.5 steps). */
export const roundToHalf = (n: number): number => Math.round(n * 2) / 2;
export const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * Entitlement earned up to `throughMonth` of `year` for someone hired on `hire`.
 * - upfront: the whole year's entitlement, pro-rated by months remaining from the hire month (rounded to 0.5)
 * - monthly: one twelfth per month worked so far, accumulated (so rounding never drifts)
 */
export function entitledToDate(annualDays: number, method: 'upfront' | 'monthly', hire: Date, year: number, throughMonth: number): number {
  const hireYear = hire.getUTCFullYear();
  if (hireYear > year) return 0;
  const startMonth = hireYear === year ? hire.getUTCMonth() + 1 : 1;
  if (method === 'upfront') return roundToHalf((annualDays * (12 - startMonth + 1)) / 12);
  const months = Math.max(0, throughMonth - startMonth + 1);
  return round2((annualDays * Math.min(months, 12)) / 12);
}
