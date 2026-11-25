import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';

export type Tx = Prisma.TransactionClient;

export const DECIMAL_MONEY_RE = /^\d{1,15}(\.\d{1,4})?$/;
export const SIGNED_MONEY_RE = /^-?\d{1,15}(\.\d{1,4})?$/;
export const DECIMAL_RATE_RE = /^\d{1,3}(\.\d{1,6})?$/;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const CURRENCY_RE = /^[A-Z]{3}$/;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const invalid = (field: string, message: string) =>
  new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Validation failed', details: [{ field, message }] });

/** Strictly parses YYYY-MM-DD into a UTC midnight Date, rejecting impossible dates like 2026-02-30. */
export function parseIsoDate(s: string): Date | null {
  if (!DATE_RE.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  if (!y || !m || !d) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt;
}

export function parseDate(s: string, field: string): Date {
  const d = parseIsoDate(s);
  if (!d) throw invalid(field, 'must be a valid calendar date (YYYY-MM-DD)');
  return d;
}

export function isoDate(d: Date | null | undefined): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

export function money(v: Prisma.Decimal | string | number, places = 4): string {
  const d = v instanceof Prisma.Decimal ? v : new Prisma.Decimal(v);
  return d.toDecimalPlaces(places, Prisma.Decimal.ROUND_HALF_UP).toFixed(places);
}

export function rateStr(v: Prisma.Decimal | string | number): string {
  const d = v instanceof Prisma.Decimal ? v : new Prisma.Decimal(v);
  return d.toFixed(6);
}

export function dec(v: Prisma.Decimal | string | number): Prisma.Decimal {
  return v instanceof Prisma.Decimal ? v : new Prisma.Decimal(v);
}

export const ZERO = new Prisma.Decimal(0);

export async function companyToday(tx: Tx, companyId: string): Promise<string> {
  const c = await tx.company.findUniqueOrThrow({ where: { id: companyId }, select: { timezone: true } });
  return new Intl.DateTimeFormat('en-CA', { timeZone: c.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** Extracts a nested value by dot-path (e.g. "totals.net") from an arbitrary JSON object. */
export function getByPath(obj: Record<string, unknown>, path: string): unknown {
  const parts = path.split('.');
  let cur: unknown = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object' || Array.isArray(cur)) return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

/** Replaces `{path}` tokens in a template string with payload values. */
export function renderTemplate(template: string, payload: Record<string, unknown>): string {
  return template.replace(/\{([a-zA-Z0-9_.]+)\}/g, (_, key: string) => {
    const val = getByPath(payload, key);
    return val === undefined || val === null ? '' : String(val);
  });
}
