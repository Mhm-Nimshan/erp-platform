import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** Decimal strings are displayed, never computed with floats. Trailing zeros are trimmed ("12.50" -> "12.5"). */
export function formatDecimal(v: string | null | undefined): string {
  if (v === null || v === undefined || v === '') return '-';
  if (!/^-?\d+(\.\d+)?$/.test(v)) return v;
  return v.includes('.') ? v.replace(/0+$/, '').replace(/\.$/, '') : v;
}

/** Formats a decimal/numeric monetary amount with thousands separators and at least 2 decimal places ("3218162.25" -> "3,218,162.25"). */
export function formatMoney(value: string | number | null | undefined, currency?: string): string {
  if (value === null || value === undefined || value === '') return '-';
  const str = String(value).trim();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(str);
  if (!match) return currency ? `${currency} ${str}` : str;
  const [, sign, intPart = '0', rawFrac = ''] = match;
  const trimmedFrac = rawFrac.replace(/0+$/, '');
  const frac = trimmedFrac.length <= 2 ? rawFrac.slice(0, 2).padEnd(2, '0') : trimmedFrac.slice(0, 4);
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const formatted = `${sign}${grouped}.${frac}`;
  return currency ? `${currency} ${formatted}` : formatted;
}

export function formatDate(v: string | null | undefined): string {
  if (!v) return '-';
  const d = v.length === 10 ? new Date(`${v}T00:00:00`) : new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTime(v: string | null | undefined): string {
  if (!v) return '-';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function todayIso(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function humanize(s: string): string {
  const t = s.replace(/[_.]/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
