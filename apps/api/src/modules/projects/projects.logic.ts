import { Prisma } from '../../generated/prisma/client';

export type DecimalInput = string | number | Prisma.Decimal;

export const PROJECT_STATUSES = ['planning', 'active', 'on_hold', 'completed', 'cancelled'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const MEMBER_ROLES = ['lead', 'member'] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

export const MILESTONE_STATUSES = ['pending', 'achieved'] as const;
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];

export const TASK_STATUSES = ['todo', 'in_progress', 'blocked', 'in_review', 'done', 'cancelled'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const BUDGET_CATEGORIES = ['labour', 'materials', 'travel', 'subcontract', 'other'] as const;
export type BudgetCategory = (typeof BUDGET_CATEGORIES)[number];

export const EXPENSE_CATEGORIES = ['materials', 'travel', 'subcontract', 'other'] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const TIMESHEET_STATUSES = ['draft', 'submitted', 'approved', 'rejected', 'cancelled'] as const;
export type TimesheetStatus = (typeof TIMESHEET_STATUSES)[number];

export const PROJECT_TRANSITIONS: Record<ProjectStatus, readonly ProjectStatus[]> = {
  planning: ['active', 'on_hold', 'cancelled'],
  active: ['on_hold', 'completed', 'cancelled'],
  on_hold: ['active', 'cancelled'],
  completed: [],
  cancelled: [],
};

export const MAX_DAILY_HOURS = new Prisma.Decimal(24);
export const MAX_TIMESHEET_SPAN_DAYS = 30;

// ------------------------------------------------------------------ dates

/** Strict YYYY-MM-DD parse that rejects impossible calendar dates like 2026-02-30. */
export function parseIsoDate(s: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : d;
}

export function toIsoDate(d: Date | string | null | undefined): string | null {
  if (!d) return null;
  return typeof d === 'string' ? d.slice(0, 10) : d.toISOString().slice(0, 10);
}

export function addDaysIso(iso: string, days: number): string {
  const d = parseIsoDate(iso);
  if (!d) throw new Error(`Invalid ISO date: ${iso}`);
  return new Date(d.getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

export function diffDays(start: Date, end: Date): number {
  return Math.round((end.getTime() - start.getTime()) / 86_400_000);
}

/**
 * Returns the 7-day timesheet week containing `anchorDate` (YYYY-MM-DD).
 * Default `weekStartDay` is 1 (Monday -> Sunday); 0 gives Sunday -> Saturday.
 */
export function timesheetWeekBounds(
  anchorDate: string,
  weekStartDay = 1,
): { periodStart: string; periodEnd: string } {
  const d = parseIsoDate(anchorDate);
  if (!d) throw new Error(`Invalid ISO date: ${anchorDate}`);
  const dow = d.getUTCDay(); // 0 = Sun .. 6 = Sat
  const normalizedStart = ((weekStartDay % 7) + 7) % 7;
  const delta = (dow - normalizedStart + 7) % 7;
  const periodStart = addDaysIso(anchorDate, -delta);
  const periodEnd = addDaysIso(periodStart, 6);
  return { periodStart, periodEnd };
}

// --------------------------------------------------------- project lifecycle

export function canTransitionProjectStatus(from: ProjectStatus, to: ProjectStatus): boolean {
  return PROJECT_TRANSITIONS[from].includes(to);
}

// -------------------------------------------------------- task DAG & progress

export interface DependencyEdge {
  taskId: string;
  dependsOnTaskId: string;
}

/**
 * Checks whether adding the edge `taskId -> dependsOnTaskId` ("taskId depends on dependsOnTaskId")
 * introduces a cycle in the project's task dependency graph.
 *
 * A cycle exists iff `taskId === dependsOnTaskId` or `taskId` is already reachable from `dependsOnTaskId`
 * by following existing `u -> v` (u depends on v) edges.
 */
export function wouldCreateCycle(
  edges: readonly DependencyEdge[],
  taskId: string,
  dependsOnTaskId: string,
): boolean {
  if (taskId === dependsOnTaskId) return true;

  const adj = new Map<string, string[]>();
  for (const e of edges) {
    const list = adj.get(e.taskId);
    if (list) list.push(e.dependsOnTaskId);
    else adj.set(e.taskId, [e.dependsOnTaskId]);
  }

  const visited = new Set<string>();
  const stack: string[] = [dependsOnTaskId];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (cur === taskId) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);
    const next = adj.get(cur);
    if (next) {
      for (const n of next) {
        if (!visited.has(n)) stack.push(n);
      }
    }
  }
  return false;
}

export interface ProjectProgress {
  totalTasks: number;
  activeTasks: number;
  doneTasks: number;
  cancelledTasks: number;
  progressPct: string;
}

/**
 * Computes project completion percentage from task statuses.
 * Cancelled tasks are excluded from the denominator; if no active tasks exist, progress is 0.00%.
 */
export function calculateProjectProgress(statuses: readonly string[]): ProjectProgress {
  let doneTasks = 0;
  let cancelledTasks = 0;
  for (const s of statuses) {
    if (s === 'done') doneTasks++;
    else if (s === 'cancelled') cancelledTasks++;
  }
  const totalTasks = statuses.length;
  const activeTasks = totalTasks - cancelledTasks;
  const pct =
    activeTasks === 0
      ? new Prisma.Decimal(0)
      : new Prisma.Decimal(doneTasks).mul(100).div(activeTasks).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  return {
    totalTasks,
    activeTasks,
    doneTasks,
    cancelledTasks,
    progressPct: pct.toFixed(2),
  };
}

// --------------------------------------------------------------- timesheets

export interface TimeEntryHoursInput {
  workDate: string;
  hours: DecimalInput;
}

export interface TimesheetHoursSummary {
  totalHours: Prisma.Decimal;
  byDate: Map<string, Prisma.Decimal>;
  exceededDates: string[];
}

/**
 * Sums time entry hours with exact Decimal arithmetic and flags any date whose combined hours exceed 24.
 */
export function sumTimesheetHours(entries: readonly TimeEntryHoursInput[]): TimesheetHoursSummary {
  let totalHours = new Prisma.Decimal(0);
  const byDate = new Map<string, Prisma.Decimal>();

  for (const entry of entries) {
    const h = new Prisma.Decimal(entry.hours);
    totalHours = totalHours.plus(h);
    const prev = byDate.get(entry.workDate) ?? new Prisma.Decimal(0);
    byDate.set(entry.workDate, prev.plus(h));
  }

  const exceededDates: string[] = [];
  for (const [date, sum] of byDate.entries()) {
    if (sum.gt(MAX_DAILY_HOURS)) exceededDates.push(date);
  }
  exceededDates.sort();

  return {
    totalHours: totalHours.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP),
    byDate,
    exceededDates,
  };
}

// ------------------------------------------------------------------ costing

export interface EffectiveRateRow {
  effectiveFrom: Date | string;
  hourlyRate: DecimalInput;
}

/**
 * Resolves the effective hourly cost rate for an employee on a project for a given work date:
 * 1. Project-member override (`memberCostRate`) if present.
 * 2. Latest employee general rate (`ProjectCostRate`) whose `effectiveFrom <= workDate`.
 * 3. Zero (`0.0000`) when no rate is configured.
 */
export function resolveEffectiveCostRate(
  memberCostRate: DecimalInput | null | undefined,
  rates: readonly EffectiveRateRow[],
  workDate: Date | string,
): Prisma.Decimal {
  if (memberCostRate !== null && memberCostRate !== undefined) {
    return new Prisma.Decimal(memberCostRate).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
  }

  const targetIso = toIsoDate(workDate);
  if (!targetIso) return new Prisma.Decimal(0);

  let bestDate: string | null = null;
  let bestRate: Prisma.Decimal | null = null;
  for (const r of rates) {
    const effIso = toIsoDate(r.effectiveFrom);
    if (!effIso || effIso > targetIso) continue;
    if (bestDate === null || effIso > bestDate) {
      bestDate = effIso;
      bestRate = new Prisma.Decimal(r.hourlyRate);
    }
  }

  return (bestRate ?? new Prisma.Decimal(0)).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
}

/** Exact hours * hourlyRate rounded half-up to 4 decimal places (NUMERIC(19,4)). */
export function calculateLineCost(hours: DecimalInput, hourlyRate: DecimalInput): Prisma.Decimal {
  return new Prisma.Decimal(hours)
    .mul(new Prisma.Decimal(hourlyRate))
    .toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
}

export interface BudgetLineInput {
  category: string;
  amount: DecimalInput;
}

export interface CostEntryInput {
  category: string;
  amount: DecimalInput;
  hours: DecimalInput;
}

export interface CategoryCostVariance {
  category: BudgetCategory;
  budget: string;
  actual: string;
  variance: string;
  burnPct: string | null;
}

export interface ProjectCostVarianceReport {
  byCategory: CategoryCostVariance[];
  budgetTotal: string;
  actualTotal: string;
  labourCost: string;
  expenseCost: string;
  variance: string;
  burnPct: string | null;
  loggedHours: string;
}

function burnPercentage(actual: Prisma.Decimal, budget: Prisma.Decimal): string | null {
  if (budget.lte(0)) return null;
  return actual.mul(100).div(budget).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2);
}

/**
 * Aggregates budget lines against append-only cost ledger entries (both postings and reversals).
 * Variance is `budget - actual` (positive = under budget, negative = over budget).
 */
export function calculateBudgetVariance(
  budgetLines: readonly BudgetLineInput[],
  costEntries: readonly CostEntryInput[],
): ProjectCostVarianceReport {
  const budgetMap = new Map<BudgetCategory, Prisma.Decimal>();
  const actualMap = new Map<BudgetCategory, Prisma.Decimal>();
  for (const c of BUDGET_CATEGORIES) {
    budgetMap.set(c, new Prisma.Decimal(0));
    actualMap.set(c, new Prisma.Decimal(0));
  }

  for (const b of budgetLines) {
    if ((BUDGET_CATEGORIES as readonly string[]).includes(b.category)) {
      const cat = b.category as BudgetCategory;
      budgetMap.set(cat, budgetMap.get(cat)!.plus(new Prisma.Decimal(b.amount)));
    }
  }

  let loggedHours = new Prisma.Decimal(0);
  for (const e of costEntries) {
    if ((BUDGET_CATEGORIES as readonly string[]).includes(e.category)) {
      const cat = e.category as BudgetCategory;
      actualMap.set(cat, actualMap.get(cat)!.plus(new Prisma.Decimal(e.amount)));
    }
    if (e.category === 'labour') {
      loggedHours = loggedHours.plus(new Prisma.Decimal(e.hours));
    }
  }

  let budgetTotal = new Prisma.Decimal(0);
  let actualTotal = new Prisma.Decimal(0);
  let expenseCost = new Prisma.Decimal(0);

  const byCategory: CategoryCostVariance[] = BUDGET_CATEGORIES.map((category) => {
    const budget = budgetMap.get(category)!;
    const actual = actualMap.get(category)!;
    const variance = budget.minus(actual);
    budgetTotal = budgetTotal.plus(budget);
    actualTotal = actualTotal.plus(actual);
    if (category !== 'labour') expenseCost = expenseCost.plus(actual);
    return {
      category,
      budget: budget.toFixed(2),
      actual: actual.toFixed(2),
      variance: variance.toFixed(2),
      burnPct: burnPercentage(actual, budget),
    };
  });

  const labourCost = actualMap.get('labour')!;
  const variance = budgetTotal.minus(actualTotal);

  return {
    byCategory,
    budgetTotal: budgetTotal.toFixed(2),
    actualTotal: actualTotal.toFixed(2),
    labourCost: labourCost.toFixed(2),
    expenseCost: expenseCost.toFixed(2),
    variance: variance.toFixed(2),
    burnPct: burnPercentage(actualTotal, budgetTotal),
    loggedHours: loggedHours.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2),
  };
}
