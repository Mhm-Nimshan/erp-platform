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

/** Formats a decimal/numeric monetary amount with thousands separators and exactly 2 decimal places ("7387961.5" -> "7,387,961.50"). */
export function formatMoney(value: string | number | null | undefined, currency?: string): string {
  if (value === null || value === undefined || value === '') return '-';
  let str = String(value).trim();
  if (typeof value === 'number' && Number.isFinite(value) && /[eE]/.test(str)) {
    str = value.toFixed(4);
  }
  const normalized = str.replace(/,/g, '');
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(normalized);
  if (!match) return currency ? `${currency} ${str}` : str;
  const [, sign, rawInt = '0', rawFrac = ''] = match;
  const intPart = rawInt.replace(/^0+(?=\d)/, '');
  const d1 = rawFrac[0] ?? '0';
  const d2 = rawFrac[1] ?? '0';
  const d3 = rawFrac[2] ?? '0';
  let scaled = BigInt(intPart) * 100n + BigInt(`${d1}${d2}`);
  if (d3 >= '5') {
    scaled += 1n;
  }
  const formatted =
    scaled === 0n
      ? '0.00'
      : `${sign}${(scaled / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${(scaled % 100n).toString().padStart(2, '0')}`;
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
