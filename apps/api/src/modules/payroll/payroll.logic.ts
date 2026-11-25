import { Prisma } from '../../generated/prisma/client';

export const ZERO = new Prisma.Decimal(0);
export const HUNDRED = new Prisma.Decimal(100);
export const DEFAULT_HOURS_PER_DAY = 8;

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const DECIMAL_MONEY_RE = /^\d{1,15}(\.\d{1,4})?$/;
export const DECIMAL_RATE_RE = /^\d{1,3}(\.\d{1,6})?$/;
export const CURRENCY_RE = /^[A-Z]{3}$/;
export const CODE_RE = /^[A-Z0-9][A-Z0-9_-]{1,39}$/;

export type ComponentKind = 'earning' | 'deduction' | 'employer_contribution';
export type ComponentCalcType = 'fixed' | 'percent_of_basic';
export type StatutoryRuleType = 'percentage_employee' | 'percentage_employer' | 'progressive_tax';
export type StatutoryBaseType = 'gross' | 'basic' | 'statutory_base' | 'taxable';

export interface StructureComponentInput {
  componentId: string;
  code: string;
  name: string;
  kind: ComponentKind;
  calcType: ComponentCalcType;
  amount: Prisma.Decimal;
  isTaxable: boolean;
  isStatutoryBase: boolean;
}

export interface ComponentOverrideInput {
  componentId: string;
  amount: Prisma.Decimal;
}

export interface TaxBracket {
  min: Prisma.Decimal;
  max: Prisma.Decimal | null;
  ratePercent: Prisma.Decimal;
}

export interface StatutoryRuleInput {
  code: string;
  name: string;
  ruleType: StatutoryRuleType;
  ratePercent: Prisma.Decimal | null;
  brackets: readonly TaxBracket[];
  baseType: StatutoryBaseType;
}

export interface PayslipLine {
  code: string;
  name: string;
  kind: ComponentKind;
  category: 'basic' | 'component' | 'overtime' | 'bonus' | 'attendance' | 'statutory';
  amount: string;
  base?: string;
  ratePercent?: string;
  isTaxable?: boolean;
  isStatutoryBase?: boolean;
}

export interface PayslipInput {
  basicSalary: Prisma.Decimal;
  components: readonly StructureComponentInput[];
  overrides?: readonly ComponentOverrideInput[];
  workingDaysPerMonth: number;
  hoursPerDay?: number;
  overtimeMinutes: number;
  overtimeRateMultiplier: Prisma.Decimal;
  unpaidLeaveDays: Prisma.Decimal;
  bonusPay?: Prisma.Decimal;
  statutoryRules: readonly StatutoryRuleInput[];
}

export interface PayslipCalculation {
  basicSalary: Prisma.Decimal;
  overtimePay: Prisma.Decimal;
  bonusPay: Prisma.Decimal;
  unpaidLeaveDeduction: Prisma.Decimal;
  grossPay: Prisma.Decimal;
  totalDeductions: Prisma.Decimal;
  netPay: Prisma.Decimal;
  employerContrib: Prisma.Decimal;
  lines: PayslipLine[];
}

// ------------------------------------------------------------------ decimal helpers

export function dec(v: Prisma.Decimal | string | number): Prisma.Decimal {
  return v instanceof Prisma.Decimal ? v : new Prisma.Decimal(v);
}

export function round2(v: Prisma.Decimal): Prisma.Decimal {
  return v.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export function money(v: Prisma.Decimal | string | number): string {
  return round2(dec(v)).toFixed(2);
}

export function rateStr(v: Prisma.Decimal | string | number): string {
  return dec(v).toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP).toFixed(6);
}

// ------------------------------------------------------------------ calendar helpers

export function parseIsoDate(s: string): Date | null {
  if (!DATE_RE.test(s)) return null;
  const parts = s.split('-').map(Number);
  const y = parts[0];
  const m = parts[1];
  const d = parts[2];
  if (!y || !m || !d) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt;
}

export function isRealDate(s: string): boolean {
  return parseIsoDate(s) !== null;
}

export function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDaysIso(iso: string, days: number): string {
  const dt = parseIsoDate(iso);
  if (!dt) throw new Error(`Invalid ISO date: ${iso}`);
  return toIsoDate(new Date(dt.getTime() + days * 86_400_000));
}

export function monthRangeIso(year: number, month: number): { from: string; to: string } {
  const mm = String(month).padStart(2, '0');
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from: `${year}-${mm}-01`, to: `${year}-${mm}-${String(lastDay).padStart(2, '0')}` };
}

/** True when two inclusive effective date ranges (null = open-ended) share at least one calendar day. */
export function rangesOverlap(
  aFrom: string,
  aTo: string | null,
  bFrom: string,
  bTo: string | null,
): boolean {
  const aEnd = aTo ?? '9999-12-31';
  const bEnd = bTo ?? '9999-12-31';
  return aFrom <= bEnd && bFrom <= aEnd;
}

// ------------------------------------------------------------------ component & pay math

/** Resolves a single salary component value (fixed amount or percentage of basic salary). */
export function resolveComponentAmount(
  basicSalary: Prisma.Decimal,
  calcType: ComponentCalcType,
  amount: Prisma.Decimal,
): Prisma.Decimal {
  if (amount.lte(ZERO)) return ZERO;
  if (calcType === 'percent_of_basic') {
    return round2(basicSalary.mul(amount).div(HUNDRED));
  }
  return round2(amount);
}

/**
 * Overtime pay from attendance overtime minutes:
 *   hourlyRate = basicSalary / (workingDaysPerMonth * hoursPerDay)
 *   overtimePay = hourlyRate * (overtimeMinutes / 60) * overtimeRateMultiplier
 */
export function calculateOvertimePay(
  basicSalary: Prisma.Decimal,
  overtimeMinutes: number,
  workingDaysPerMonth: number,
  overtimeRateMultiplier: Prisma.Decimal,
  hoursPerDay = DEFAULT_HOURS_PER_DAY,
): Prisma.Decimal {
  if (overtimeMinutes <= 0 || basicSalary.lte(ZERO) || workingDaysPerMonth <= 0 || hoursPerDay <= 0) {
    return ZERO;
  }
  const totalMonthMinutes = new Prisma.Decimal(workingDaysPerMonth).mul(hoursPerDay).mul(60);
  return round2(
    basicSalary
      .mul(new Prisma.Decimal(overtimeMinutes))
      .mul(overtimeRateMultiplier)
      .div(totalMonthMinutes),
  );
}

/**
 * Unpaid leave deduction:
 *   dailyRate = basicSalary / workingDaysPerMonth
 *   deduction = min(basicSalary, round2(dailyRate * unpaidLeaveDays))
 */
export function calculateUnpaidLeaveDeduction(
  basicSalary: Prisma.Decimal,
  unpaidLeaveDays: Prisma.Decimal,
  workingDaysPerMonth: number,
): Prisma.Decimal {
  if (unpaidLeaveDays.lte(ZERO) || basicSalary.lte(ZERO) || workingDaysPerMonth <= 0) {
    return ZERO;
  }
  const raw = round2(basicSalary.mul(unpaidLeaveDays).div(new Prisma.Decimal(workingDaysPerMonth)));
  return raw.gt(basicSalary) ? round2(basicSalary) : raw;
}

// ------------------------------------------------------------------ statutory rule engine (zero hardcoded rates)

/**
 * Validates progressive tax brackets:
 * - At least one bracket
 * - min >= 0, ratePercent in [0, 100]
 * - If max is not null, max > min
 * - Strictly ascending and contiguous: each subsequent bracket starts exactly where the previous ended (min === prev.max)
 * - Only the last bracket may have max === null
 * Returns null if valid, or a descriptive validation message.
 */
export function validateTaxBrackets(brackets: readonly TaxBracket[]): string | null {
  if (brackets.length === 0) {
    return 'Progressive tax rule must define at least one bracket';
  }
  for (let i = 0; i < brackets.length; i++) {
    const b = brackets[i]!;
    if (b.min.isNegative()) {
      return `Bracket ${i + 1}: min cannot be negative`;
    }
    if (b.ratePercent.isNegative() || b.ratePercent.gt(HUNDRED)) {
      return `Bracket ${i + 1}: ratePercent must be between 0 and 100`;
    }
    if (b.max !== null) {
      if (b.max.lte(b.min)) {
        return `Bracket ${i + 1}: max must be greater than min`;
      }
    } else if (i !== brackets.length - 1) {
      return `Bracket ${i + 1}: only the last bracket may have an unbounded (null) max`;
    }
    if (i > 0) {
      const prev = brackets[i - 1]!;
      if (prev.max === null) {
        return `Bracket ${i + 1}: cannot follow an unbounded bracket`;
      }
      if (!b.min.eq(prev.max)) {
        return `Bracket ${i + 1}: min (${b.min.toFixed()}) must equal previous bracket max (${prev.max.toFixed()}) with no gaps or overlaps`;
      }
    }
  }
  return null;
}

/** Evaluates marginal progressive tax brackets on a non-negative taxable base. */
export function calculateProgressiveTax(
  base: Prisma.Decimal,
  brackets: readonly TaxBracket[],
): Prisma.Decimal {
  if (base.lte(ZERO) || brackets.length === 0) return ZERO;
  const sorted = [...brackets].sort((a, b) => a.min.comparedTo(b.min));
  let total = ZERO;
  for (const b of sorted) {
    if (base.lte(b.min)) break;
    const upper = b.max === null ? base : Prisma.Decimal.min(base, b.max);
    const slice = upper.minus(b.min);
    if (slice.gt(ZERO) && b.ratePercent.gt(ZERO)) {
      total = total.plus(slice.mul(b.ratePercent).div(HUNDRED));
    }
  }
  return round2(total);
}

/** Evaluates a single data-driven statutory rule against the computed pay bases. */
export function evaluateStatutoryRule(
  rule: StatutoryRuleInput,
  bases: Record<StatutoryBaseType, Prisma.Decimal>,
): Prisma.Decimal {
  const base = bases[rule.baseType];
  if (base.lte(ZERO)) return ZERO;
  if (rule.ruleType === 'progressive_tax') {
    return calculateProgressiveTax(base, rule.brackets);
  }
  if (!rule.ratePercent || rule.ratePercent.lte(ZERO)) return ZERO;
  return round2(base.mul(rule.ratePercent).div(HUNDRED));
}

// ------------------------------------------------------------------ full payslip calculation

/**
 * Computes a complete employee payslip from salary structure, overrides, attendance overtime,
 * unpaid leave, bonuses, and active effective-dated statutory rules.
 * Preserves the accounting identity: grossPay = totalDeductions + netPay.
 */
export function computePayslip(input: PayslipInput): PayslipCalculation {
  const basic = round2(input.basicSalary);
  const bonus = round2(input.bonusPay ?? ZERO);
  const hoursPerDay = input.hoursPerDay ?? DEFAULT_HOURS_PER_DAY;
  const overtimePay = calculateOvertimePay(
    basic,
    input.overtimeMinutes,
    input.workingDaysPerMonth,
    input.overtimeRateMultiplier,
    hoursPerDay,
  );
  const unpaidLeaveDeduction = calculateUnpaidLeaveDeduction(
    basic,
    input.unpaidLeaveDays,
    input.workingDaysPerMonth,
  );

  const overrideMap = new Map<string, Prisma.Decimal>();
  for (const ov of input.overrides ?? []) {
    overrideMap.set(ov.componentId, ov.amount);
  }

  const lines: PayslipLine[] = [
    {
      code: 'BASIC',
      name: 'Basic Salary',
      kind: 'earning',
      category: 'basic',
      amount: basic.toFixed(2),
      isTaxable: true,
      isStatutoryBase: true,
    },
  ];

  let earningComponents = ZERO;
  let taxableComponentEarnings = ZERO;
  let statutoryBaseComponentEarnings = ZERO;
  let deductionComponents = ZERO;
  let employerComponents = ZERO;

  const sortedComponents = [...input.components].sort((a, b) => a.code.localeCompare(b.code));
  for (const comp of sortedComponents) {
    const configuredAmt = overrideMap.get(comp.componentId) ?? comp.amount;
    const resolved = resolveComponentAmount(basic, comp.calcType, configuredAmt);
    if (resolved.lte(ZERO)) continue;

    lines.push({
      code: comp.code,
      name: comp.name,
      kind: comp.kind,
      category: 'component',
      amount: resolved.toFixed(2),
      isTaxable: comp.isTaxable,
      isStatutoryBase: comp.isStatutoryBase,
    });

    if (comp.kind === 'earning') {
      earningComponents = earningComponents.plus(resolved);
      if (comp.isTaxable) taxableComponentEarnings = taxableComponentEarnings.plus(resolved);
      if (comp.isStatutoryBase) statutoryBaseComponentEarnings = statutoryBaseComponentEarnings.plus(resolved);
    } else if (comp.kind === 'deduction') {
      deductionComponents = deductionComponents.plus(resolved);
    } else if (comp.kind === 'employer_contribution') {
      employerComponents = employerComponents.plus(resolved);
    }
  }

  if (overtimePay.gt(ZERO)) {
    lines.push({
      code: 'OVERTIME',
      name: 'Overtime Pay',
      kind: 'earning',
      category: 'overtime',
      amount: overtimePay.toFixed(2),
      isTaxable: true,
      isStatutoryBase: false,
    });
  }

  if (bonus.gt(ZERO)) {
    lines.push({
      code: 'BONUS',
      name: 'Bonus',
      kind: 'earning',
      category: 'bonus',
      amount: bonus.toFixed(2),
      isTaxable: true,
      isStatutoryBase: false,
    });
  }

  const grossPay = round2(basic.plus(earningComponents).plus(overtimePay).plus(bonus));

  if (unpaidLeaveDeduction.gt(ZERO)) {
    lines.push({
      code: 'UNPAID_LEAVE',
      name: 'Unpaid Leave Deduction',
      kind: 'deduction',
      category: 'attendance',
      amount: unpaidLeaveDeduction.toFixed(2),
    });
  }

  // Pay bases after unpaid leave adjustment (floored at 0)
  const effectiveBasic = Prisma.Decimal.max(ZERO, basic.minus(unpaidLeaveDeduction));
  const bases: Record<StatutoryBaseType, Prisma.Decimal> = {
    basic: effectiveBasic,
    statutory_base: Prisma.Decimal.max(ZERO, effectiveBasic.plus(statutoryBaseComponentEarnings)),
    gross: Prisma.Decimal.max(ZERO, grossPay.minus(unpaidLeaveDeduction)),
    taxable: Prisma.Decimal.max(ZERO, effectiveBasic.plus(taxableComponentEarnings).plus(overtimePay).plus(bonus)),
  };

  let statutoryEmployeeDeductions = ZERO;
  let statutoryEmployerContribs = ZERO;

  const sortedRules = [...input.statutoryRules].sort((a, b) => a.code.localeCompare(b.code));
  for (const rule of sortedRules) {
    const amount = evaluateStatutoryRule(rule, bases);
    if (amount.lte(ZERO)) continue;

    if (rule.ruleType === 'percentage_employer') {
      statutoryEmployerContribs = statutoryEmployerContribs.plus(amount);
      lines.push({
        code: rule.code,
        name: rule.name,
        kind: 'employer_contribution',
        category: 'statutory',
        amount: amount.toFixed(2),
        base: bases[rule.baseType].toFixed(2),
        ratePercent: rule.ratePercent ? rateStr(rule.ratePercent) : undefined,
      });
    } else {
      statutoryEmployeeDeductions = statutoryEmployeeDeductions.plus(amount);
      lines.push({
        code: rule.code,
        name: rule.name,
        kind: 'deduction',
        category: 'statutory',
        amount: amount.toFixed(2),
        base: bases[rule.baseType].toFixed(2),
        ratePercent: rule.ratePercent ? rateStr(rule.ratePercent) : undefined,
      });
    }
  }

  const totalDeductions = round2(unpaidLeaveDeduction.plus(deductionComponents).plus(statutoryEmployeeDeductions));
  const netPay = round2(grossPay.minus(totalDeductions));
  const employerContrib = round2(employerComponents.plus(statutoryEmployerContribs));

  return {
    basicSalary: basic,
    overtimePay,
    bonusPay: bonus,
    unpaidLeaveDeduction,
    grossPay,
    totalDeductions,
    netPay,
    employerContrib,
    lines,
  };
}
