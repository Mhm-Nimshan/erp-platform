/**
 * Pure reporting & analytics logic: CSV serialization with RFC 4180 quoting and spreadsheet formula
 * injection neutralisation, cadence next-run computation, calendar date/range validation, and exact
 * decimal formatting. Zero database or clock side-effects so every rule is exhaustively unit-testable.
 */
import { Prisma } from '../../generated/prisma/client';

export const REPORT_TYPES = [
  'hr_headcount',
  'attendance_monthly',
  'payroll_summary',
  'crm_pipeline',
  'inventory_valuation',
  'sales_summary',
  'pos_daily',
  'finance_trial_balance',
  'project_costs',
] as const;

export type ReportType = (typeof REPORT_TYPES)[number];

export const REPORT_FORMATS = ['csv', 'json'] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];

export const REPORT_CADENCES = ['daily', 'weekly', 'monthly'] as const;
export type ReportCadence = (typeof REPORT_CADENCES)[number];

export const MAX_REPORT_RANGE_DAYS = 366;
export const ZERO = new Prisma.Decimal(0);
const DAY_MS = 86_400_000;

export function isReportType(value: string): value is ReportType {
  return (REPORT_TYPES as readonly string[]).includes(value);
}

// --------------------------------------------------------------------------- calendar & time zones

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function zonedFormatter(timeZone: string): Intl.DateTimeFormat {
  let f = fmtCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    fmtCache.set(timeZone, f);
  }
  return f;
}

export const toUtcDate = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
export const toIsoDate = (d: Date): string => d.toISOString().slice(0, 10);

export function addUtcDays(iso: string, days: number): string {
  return toIsoDate(new Date(toUtcDate(iso).getTime() + days * DAY_MS));
}

export function isRealDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = toUtcDate(s);
  return !Number.isNaN(d.getTime()) && toIsoDate(d) === s;
}

/** Local YYYY-MM-DD calendar date of `at` in an IANA time zone. */
export function localIsoDate(at: Date, timeZone: string): string {
  const parts: Record<string, string> = {};
  for (const part of zonedFormatter(timeZone).formatToParts(at)) {
    parts[part.type] = part.value;
  }
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function zoneOffsetMs(at: Date, timeZone: string): number {
  const parts: Record<string, string> = {};
  for (const part of zonedFormatter(timeZone).formatToParts(at)) {
    parts[part.type] = part.value;
  }
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** Instant corresponding to `YYYY-MM-DD 00:00:00` in the given IANA time zone. */
export function zonedDayStart(iso: string, timeZone: string): Date {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const wall = Date.UTC(y, m - 1, d, 0, 0, 0);
  let guess = wall - zoneOffsetMs(new Date(wall), timeZone);
  guess = wall - zoneOffsetMs(new Date(guess), timeZone);
  return new Date(guess);
}

/** Exclusive end instant for `iso` (`nextDay 00:00:00` in the given IANA time zone). */
export function zonedDayEndExclusive(iso: string, timeZone: string): Date {
  return zonedDayStart(addUtcDays(iso, 1), timeZone);
}

export function monthBounds(year: number, month: number): { from: string; to: string } {
  const mm = String(month).padStart(2, '0');
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    from: `${year}-${mm}-01`,
    to: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
}

export type DateRangeValidation =
  | { ok: true; from?: string; to?: string; days?: number }
  | {
      ok: false;
      code: 'INVALID_DATE' | 'INVALID_RANGE' | 'RANGE_TOO_LARGE';
      status: 400 | 422;
      field?: 'from' | 'to';
      message: string;
    };

/**
 * Validates optional `from`/`to` YYYY-MM-DD date bounds:
 * - Real calendar dates (rejects e.g. 2026-02-30)
 * - `from <= to`
 * - Inclusive span <= `maxDays` (default 366 days)
 */
export function validateDateRange(
  from?: string,
  to?: string,
  maxDays = MAX_REPORT_RANGE_DAYS,
): DateRangeValidation {
  if (from !== undefined && !isRealDate(from)) {
    return {
      ok: false,
      code: 'INVALID_DATE',
      status: 400,
      field: 'from',
      message: 'from is not a real calendar date',
    };
  }
  if (to !== undefined && !isRealDate(to)) {
    return {
      ok: false,
      code: 'INVALID_DATE',
      status: 400,
      field: 'to',
      message: 'to is not a real calendar date',
    };
  }
  if (from !== undefined && to !== undefined) {
    if (to < from) {
      return {
        ok: false,
        code: 'INVALID_RANGE',
        status: 422,
        message: 'End date (to) cannot be before start date (from)',
      };
    }
    const days = Math.floor((toUtcDate(to).getTime() - toUtcDate(from).getTime()) / DAY_MS) + 1;
    if (days > maxDays) {
      return {
        ok: false,
        code: 'RANGE_TOO_LARGE',
        status: 422,
        message: `Date range cannot exceed ${maxDays} days`,
      };
    }
    return { ok: true, from, to, days };
  }
  return { ok: true, from, to };
}

/** Resolves an optional date range into concrete `[from, to]` bounds defaulting to month-to-date. */
export function resolveDefaultRange(
  todayIso: string,
  from?: string,
  to?: string,
): { from: string; to: string } {
  if (from && to) return { from, to };
  if (from && !to) return { from, to: from > todayIso ? from : todayIso };
  if (!from && to) return { from: `${to.slice(0, 7)}-01`, to };
  return { from: `${todayIso.slice(0, 7)}-01`, to: todayIso };
}

// --------------------------------------------------------------------------- CSV (RFC 4180 + formula neutralisation)

const FORMULA_TRIGGER_RE = /^[=+\-@\t\r]/;
const NEEDS_QUOTING_RE = /[",\n\r]/;

/**
 * Formats a single CSV cell per RFC 4180 and neutralises spreadsheet formula injection (CSV/DDE)
 * by prefixing any cell starting with `=`, `+`, `-`, `@`, `\t`, or `\r` with a single quote `'`.
 */
export function csvCell(value: unknown): string {
  let s: string;
  if (value === null || value === undefined) {
    s = '';
  } else if (value instanceof Date) {
    s = value.toISOString();
  } else {
    s = String(value);
  }
  if (FORMULA_TRIGGER_RE.test(s)) {
    s = `'${s}`;
  }
  return NEEDS_QUOTING_RE.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function csvRow(cells: readonly unknown[]): string {
  return cells.map(csvCell).join(',');
}

/**
 * Serializes tabular data to RFC 4180 CSV with CRLF line endings and formula neutralisation on
 * both header and data cells.
 */
export function serializeCsv(
  columns: readonly string[],
  rows: readonly Record<string, unknown>[],
): string {
  const lines: string[] = [csvRow(columns)];
  for (const row of rows) {
    lines.push(csvRow(columns.map((col) => row[col])));
  }
  return `${lines.join('\r\n')}\r\n`;
}

// --------------------------------------------------------------------------- schedule cadence

/**
 * Computes the next scheduled execution instant from `from` (UTC) for `daily`, `weekly`, or `monthly`
 * cadences. Monthly cadence clamps month-end days (e.g. Jan 31 -> Feb 28 / Feb 29 in leap years).
 */
export function computeNextRunAt(cadence: ReportCadence, from: Date = new Date()): Date {
  const y = from.getUTCFullYear();
  const m = from.getUTCMonth();
  const d = from.getUTCDate();
  const hh = from.getUTCHours();
  const mm = from.getUTCMinutes();
  const ss = from.getUTCSeconds();
  const ms = from.getUTCMilliseconds();

  if (cadence === 'daily') {
    return new Date(Date.UTC(y, m, d + 1, hh, mm, ss, ms));
  }
  if (cadence === 'weekly') {
    return new Date(Date.UTC(y, m, d + 7, hh, mm, ss, ms));
  }
  // monthly: target month with clamped day-of-month
  const targetYear = y + Math.floor((m + 1) / 12);
  const targetMonth = (m + 1) % 12;
  const maxDayInTarget = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, maxDayInTarget);
  return new Date(Date.UTC(targetYear, targetMonth, clampedDay, hh, mm, ss, ms));
}

// --------------------------------------------------------------------------- decimal & filename helpers

export function decStr(
  value: Prisma.Decimal | number | string | null | undefined,
  scale = 2,
): string {
  if (value === null || value === undefined) return ZERO.toFixed(scale);
  return new Prisma.Decimal(value).toFixed(scale);
}

export function sumDecimals(values: Iterable<Prisma.Decimal | null | undefined>): Prisma.Decimal {
  let acc = ZERO;
  for (const v of values) {
    if (v !== null && v !== undefined) acc = acc.add(v);
  }
  return acc;
}

export function safeReportFilename(
  reportType: ReportType,
  format: ReportFormat,
  dateIso: string,
): string {
  return `${reportType}_${dateIso}.${format}`;
}
