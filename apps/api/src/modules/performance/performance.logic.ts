import { Prisma } from '../../generated/prisma/client';

/** Pure rules of the performance module (no I/O), unit-tested in performance.logic.spec.ts. */

const D = (n: number | string | Prisma.Decimal) => new Prisma.Decimal(n);
const ROUND_HALF_UP = Prisma.Decimal.ROUND_HALF_UP;

// ------------------------------------------------------------------ appraisal state machine

export const APPRAISAL_STATUSES = ['draft', 'self_submitted', 'manager_submitted', 'calibrated', 'finalized', 'acknowledged'] as const;
export type AppraisalStatus = (typeof APPRAISAL_STATUSES)[number];

/** The only legal path: each state has exactly one successor. */
const NEXT: Record<AppraisalStatus, AppraisalStatus | null> = {
  draft: 'self_submitted',
  self_submitted: 'manager_submitted',
  manager_submitted: 'calibrated',
  calibrated: 'finalized',
  finalized: 'acknowledged',
  acknowledged: null,
};

export const nextStatus = (s: AppraisalStatus): AppraisalStatus | null => NEXT[s];
export const canTransition = (from: AppraisalStatus, to: AppraisalStatus): boolean => NEXT[from] === to;

// ------------------------------------------------------------------ scoring (Decimal arithmetic only)

export interface ScoredItem {
  rating: number;
  /** Weight in percent; items with zero weight do not count. */
  weight: Prisma.Decimal | number | string;
}

/** Weighted arithmetic mean of ratings; null when nothing carries weight. Not rounded. */
export function weightedMean(items: readonly ScoredItem[]): Prisma.Decimal | null {
  let total = D(0);
  let sum = D(0);
  for (const i of items) {
    const w = D(i.weight);
    if (w.lte(0)) continue;
    total = total.plus(w);
    sum = sum.plus(w.times(i.rating));
  }
  return total.gt(0) ? sum.div(total) : null;
}

/**
 * Overall score = goalsShare% x weighted mean of the goal ratings + (100 - goalsShare)% x weighted mean of the
 * competency ratings. A group with no weighted items hands its share to the other group; no items at all gives null.
 * Rounded to two decimals, half up.
 */
export function overallScore(goals: readonly ScoredItem[], competencies: readonly ScoredItem[], goalsShare: Prisma.Decimal | number | string): Prisma.Decimal | null {
  const g = weightedMean(goals);
  const c = weightedMean(competencies);
  if (g === null && c === null) return null;
  if (c === null) return g!.toDecimalPlaces(2, ROUND_HALF_UP);
  if (g === null) return c.toDecimalPlaces(2, ROUND_HALF_UP);
  const share = D(goalsShare).div(100);
  return g.times(share).plus(c.times(D(1).minus(share))).toDecimalPlaces(2, ROUND_HALF_UP);
}

export interface ScaleLevel {
  value: number;
  label: string;
}

/** Maps a score to the nearest scale level (half up), clamped to the scale. */
export function nearestLevel<T extends ScaleLevel>(score: Prisma.Decimal | number | string, levels: readonly T[]): T {
  if (levels.length === 0) throw new Error('empty rating scale');
  const sorted = [...levels].sort((a, b) => a.value - b.value);
  const v = D(score).toDecimalPlaces(0, ROUND_HALF_UP).toNumber();
  return sorted.find((l) => l.value === v) ?? (v < sorted[0]!.value ? sorted[0]! : sorted[sorted.length - 1]!);
}

/** A scale is the values 1..N (3 <= N <= 10) with unique, non-empty labels. Returns an error message or null. */
export function scaleProblem(levels: readonly ScaleLevel[]): string | null {
  if (levels.length < 3 || levels.length > 10) return 'a rating scale needs between 3 and 10 levels';
  const values = levels.map((l) => l.value).sort((a, b) => a - b);
  if (!values.every((v, i) => v === i + 1)) return 'level values must be 1..N without gaps or duplicates';
  const labels = levels.map((l) => l.label.trim().toLowerCase());
  if (labels.some((l) => l.length === 0) || new Set(labels).size !== labels.length) return 'level labels must be unique and not empty';
  return null;
}

export const DEFAULT_RATING_SCALE: readonly ScaleLevel[] = [
  { value: 1, label: 'Unsatisfactory' },
  { value: 2, label: 'Needs improvement' },
  { value: 3, label: 'Meets expectations' },
  { value: 4, label: 'Exceeds expectations' },
  { value: 5, label: 'Outstanding' },
];

// ------------------------------------------------------------------ weights

/** Would adding `add` to the existing weights stay within 100? (exact decimal arithmetic) */
export function weightsFit(existing: readonly (Prisma.Decimal | number | string)[], add: Prisma.Decimal | number | string): boolean {
  return existing.reduce<Prisma.Decimal>((a, w) => a.plus(w), D(0)).plus(add).lte(100);
}

// ------------------------------------------------------------------ who may see what on an appraisal

export interface Relation {
  /** The appraisal is about the viewer. Wins over every other relation: nobody sees more of their own review than an employee. */
  isOwn: boolean;
  isManager: boolean;
  /** performance.view within branch scope. */
  isHr: boolean;
}

export interface Visibility {
  self: boolean;
  manager: boolean;
  /** Calibrated score, calibration note, final score/rating and summary. */
  outcome: boolean;
}

const rank = (s: AppraisalStatus) => APPRAISAL_STATUSES.indexOf(s);

/**
 * - The employee sees their own self assessment always, and the manager side (ratings, comment, score, calibration,
 *   outcome) only once the appraisal is finalised.
 * - The manager sees a self assessment once it is submitted, and their own manager side always.
 * - HR sees the self assessment once submitted and the manager side once the manager has submitted it.
 */
export function visibility(status: AppraisalStatus, rel: Relation): Visibility {
  const r = rank(status);
  if (rel.isOwn) {
    const done = r >= rank('finalized');
    return { self: true, manager: done, outcome: done };
  }
  if (rel.isManager) return { self: r >= rank('self_submitted'), manager: true, outcome: r >= rank('manager_submitted') };
  if (rel.isHr) return { self: r >= rank('self_submitted'), manager: r >= rank('manager_submitted'), outcome: r >= rank('manager_submitted') };
  return { self: false, manager: false, outcome: false };
}

// ------------------------------------------------------------------ anonymous feedback

/** Deterministic shuffle key so the order of anonymous responses reveals nothing about who wrote them (or when). */
export function anonymousOrderKey(text: string, salt: string): string {
  let h = 2166136261;
  const s = `${salt}|${text}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
