import { Prisma } from '../../generated/prisma/client';

type DecimalInput = string | number | Prisma.Decimal;

/** Pure CRM rules (no database), unit tested in crm.logic.spec.ts. */

export const SCORING_FIELDS = ['source', 'industry', 'jobTitle', 'companyName', 'email', 'phone', 'city', 'country', 'estimatedValue', 'status'] as const;
export const SCORING_OPERATORS = ['eq', 'neq', 'contains', 'in', 'gt', 'gte', 'lt', 'lte', 'is_set', 'is_empty'] as const;
export type ScoringField = (typeof SCORING_FIELDS)[number];
export type ScoringOperator = (typeof SCORING_OPERATORS)[number];
export const MAX_SCORE = 1000;

export type LeadFacts = Partial<Record<ScoringField, string | null | undefined>>;
export interface ScoringRuleLike {
  id: string;
  name: string;
  field: string;
  operator: string;
  value: string | null;
  points: number;
}
export interface ScoreResult {
  score: number;
  matched: { ruleId: string; name: string; points: number }[];
}

// ---------------------------------------------------------------- normalisation

export const normalizeEmail = (v: string | null | undefined): string | null => {
  const s = v?.trim().toLowerCase();
  return s ? s : null;
};

/**
 * Phone numbers are compared by their last nine digits, so "+94 77 123 4567", "0771234567" and "077-123-4567" match
 * without encoding any country's numbering plan. Numbers with fewer than seven digits are too short to compare.
 */
export const phoneKey = (v: string | null | undefined): string | null => {
  const digits = (v ?? '').replace(/\D/g, '');
  return digits.length >= 7 ? digits.slice(-9) : null;
};

const squash = (s: string | null | undefined): string =>
  (s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** "first last|company": the key used for name+company duplicate detection. Empty company is allowed. */
export const nameKey = (first: string, last: string, company?: string | null): string => `${squash(`${first} ${last}`)}|${squash(company)}`;

// -------------------------------------------------------------------- scoring

const isSet = (v: string | null | undefined): v is string => v !== null && v !== undefined && v.trim() !== '';

function asDecimal(v: string | null | undefined): Prisma.Decimal | null {
  if (!isSet(v)) return null;
  try {
    const d = new Prisma.Decimal(v.trim());
    return d.isFinite() ? d : null;
  } catch {
    return null;
  }
}

/** Evaluates one rule against the lead's facts. Unknown fields/operators never match (the database also forbids them). */
export function ruleMatches(rule: Pick<ScoringRuleLike, 'field' | 'operator' | 'value'>, facts: LeadFacts): boolean {
  if (!(SCORING_FIELDS as readonly string[]).includes(rule.field)) return false;
  const actual = facts[rule.field as ScoringField];
  const expected = rule.value;
  switch (rule.operator) {
    case 'is_set': return isSet(actual);
    case 'is_empty': return !isSet(actual);
    case 'eq': return isSet(actual) && isSet(expected) && actual.trim().toLowerCase() === expected.trim().toLowerCase();
    case 'neq': return isSet(expected) && (!isSet(actual) || actual.trim().toLowerCase() !== expected.trim().toLowerCase());
    case 'contains': return isSet(actual) && isSet(expected) && actual.toLowerCase().includes(expected.trim().toLowerCase());
    case 'in': {
      if (!isSet(actual) || !isSet(expected)) return false;
      const a = actual.trim().toLowerCase();
      return expected.split(',').some((x) => x.trim().toLowerCase() === a);
    }
    case 'gt': case 'gte': case 'lt': case 'lte': {
      const a = asDecimal(actual);
      const e = asDecimal(expected);
      if (!a || !e) return false;
      if (rule.operator === 'gt') return a.gt(e);
      if (rule.operator === 'gte') return a.gte(e);
      if (rule.operator === 'lt') return a.lt(e);
      return a.lte(e);
    }
    default: return false;
  }
}

/** Sum of the points of every matching rule, kept within 0..MAX_SCORE. Deterministic and order independent. */
export function scoreLead(rules: readonly ScoringRuleLike[], facts: LeadFacts): ScoreResult {
  const matched = rules.filter((r) => ruleMatches(r, facts)).map((r) => ({ ruleId: r.id, name: r.name, points: r.points }));
  const raw = matched.reduce((sum, m) => sum + m.points, 0);
  return { score: Math.max(0, Math.min(MAX_SCORE, raw)), matched };
}

// ------------------------------------------------------------------------ SLA

export const PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export type Priority = (typeof PRIORITIES)[number];

/** SLA due time = creation time + the company's configured hours for the priority (calendar hours). */
export function slaDueAt(createdAt: Date, hours: Record<Priority, number>, priority: Priority): Date {
  return new Date(createdAt.getTime() + hours[priority] * 3_600_000);
}

// -------------------------------------------------------------------- forecast

/** value x probability% as an exact decimal (probability is a percentage 0..100). */
export const weighted = (value: DecimalInput, probabilityPercent: DecimalInput): Prisma.Decimal =>
  new Prisma.Decimal(value).mul(new Prisma.Decimal(probabilityPercent)).div(100);

export const money = (d: DecimalInput): string => new Prisma.Decimal(d).toFixed(2);
export const dec = (v: string | number): Prisma.Decimal => new Prisma.Decimal(v);

/** Strict YYYY-MM-DD parse that rejects impossible dates such as 2026-02-30. */
export function parseIsoDate(s: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : d;
}
