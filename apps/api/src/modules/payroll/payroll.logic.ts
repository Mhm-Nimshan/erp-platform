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
export type PayType = 'monthly' | 'daily';

export interface SalaryProfile {
  payType: PayType;
  leaveSalaryRate: string | null;
  epfNo: string | null;
  epfEnabled: boolean;
  epfDailyRate: string | null;
  epfAllowance: string;
}

export const DEFAULT_SALARY_PROFILE: SalaryProfile = {
  payType: 'monthly',
  leaveSalaryRate: null,
  epfNo: null,
  epfEnabled: true,
  epfDailyRate: null,
  epfAllowance: '0.00',
};

export interface PayrollSheetData {
  payType: PayType;
  epfNo: string | null;
  epfEnabled: boolean;
  daySalary: string;
  leaveSalaryRate: string;
  daysWorked: string;
  earnedSalary: string;
  targetBonus: string;
  salaryAdvance1: string;
  salaryAdvance2: string;
  salaryAdvance3: string;
  totalAdvances: string;
  recovery: string;
  overpaid: string;
  approvedLeaveDays: string;
  payableLeaveAmount: string;
  otRate: string;
  otHours: string;
  otAmount: string;
  attendanceBonus: string;
  epfDailyRate: string;
  epfBasicSalary: string;
  epfAllowance: string;
  epfGrossSalary: string;
  employeeEpf: string;
  employerEpf: string;
  totalEpf: string;
  loanOpenBalance: string;
  loanDeduct: string;
  loanCloseBalance: string;
}

export function parseSalaryProfile(raw: Prisma.JsonValue): SalaryProfile {
  if (!Array.isArray(raw)) return { ...DEFAULT_SALARY_PROFILE };
  for (const entry of raw) {
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const rec = entry as Record<string, unknown>;
      if (rec.__type === 'salary_profile') {
        return {
          payType: rec.payType === 'daily' ? 'daily' : 'monthly',
          leaveSalaryRate: typeof rec.leaveSalaryRate === 'string' && rec.leaveSalaryRate ? rec.leaveSalaryRate : null,
          epfNo: typeof rec.epfNo === 'string' && rec.epfNo.trim() ? rec.epfNo.trim() : null,
          epfEnabled: typeof rec.epfEnabled === 'boolean' ? rec.epfEnabled : true,
          epfDailyRate: typeof rec.epfDailyRate === 'string' && rec.epfDailyRate ? rec.epfDailyRate : null,
          epfAllowance: typeof rec.epfAllowance === 'string' && rec.epfAllowance ? rec.epfAllowance : '0.00',
        };
      }
    }
  }
  return { ...DEFAULT_SALARY_PROFILE };
}

export function serializeOverridesWithProfile(
  overrides: readonly { componentId: string; amount: string }[],
  profile: SalaryProfile,
): Prisma.InputJsonValue {
  return [
    ...overrides.map((o) => ({ componentId: o.componentId, amount: o.amount })),
    {
      __type: 'salary_profile',
      payType: profile.payType,
      leaveSalaryRate: profile.leaveSalaryRate,
      epfNo: profile.epfNo,
      epfEnabled: profile.epfEnabled,
      epfDailyRate: profile.epfDailyRate,
      epfAllowance: profile.epfAllowance,
    },
  ] as unknown as Prisma.InputJsonValue;
}

export function parsePayslipLinesAndSheet(raw: Prisma.JsonValue): { lines: PayslipLine[]; sheet: PayrollSheetData | null } {
  if (!Array.isArray(raw)) return { lines: [], sheet: null };
  const lines: PayslipLine[] = [];
  let sheet: PayrollSheetData | null = null;
  for (const entry of raw) {
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const rec = entry as Record<string, unknown>;
      if (rec.__type === 'payroll_sheet' && rec.sheet && typeof rec.sheet === 'object') {
        sheet = rec.sheet as PayrollSheetData;
      } else {
        lines.push(entry as unknown as PayslipLine);
      }
    }
  }
  return { lines, sheet };
}

export function serializePayslipLinesWithSheet(lines: readonly PayslipLine[], sheet: PayrollSheetData): Prisma.InputJsonValue {
  return [...lines, { __type: 'payroll_sheet', sheet }] as unknown as Prisma.InputJsonValue;
}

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
  // Extended factory / daily payroll sheet inputs (all optional, backward-compatible)
  payType?: PayType;
  daysWorked?: Prisma.Decimal;
  approvedPaidLeaveDays?: Prisma.Decimal;
  leaveSalaryRate?: Prisma.Decimal | null;
  targetBonus?: Prisma.Decimal;
  attendanceBonus?: Prisma.Decimal;
  salaryAdvance1?: Prisma.Decimal;
  salaryAdvance2?: Prisma.Decimal;
  salaryAdvance3?: Prisma.Decimal;
  recovery?: Prisma.Decimal;
  overpaid?: Prisma.Decimal;
  loanOpenBalance?: Prisma.Decimal;
  loanDeduct?: Prisma.Decimal;
  epfNo?: string | null;
  epfEnabled?: boolean;
  epfDailyRate?: Prisma.Decimal | null;
  epfAllowance?: Prisma.Decimal;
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
  sheet: PayrollSheetData;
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
  const payType: PayType = input.payType ?? 'monthly';
  const hoursPerDay = input.hoursPerDay ?? DEFAULT_HOURS_PER_DAY;
  const daysWorked = input.daysWorked ?? new Prisma.Decimal(input.workingDaysPerMonth);
  const approvedPaidLeaveDays = input.approvedPaidLeaveDays ?? ZERO;

  const baseRate = round2(input.basicSalary);
  const basic = payType === 'daily' ? round2(baseRate.mul(daysWorked)) : baseRate;

  const effectiveLeaveRate =
    payType === 'daily'
      ? input.leaveSalaryRate && input.leaveSalaryRate.gt(ZERO)
        ? round2(input.leaveSalaryRate)
        : baseRate
      : input.workingDaysPerMonth > 0
        ? round2(baseRate.div(new Prisma.Decimal(input.workingDaysPerMonth)))
        : ZERO;

  const payableLeaveAmount =
    payType === 'daily' && approvedPaidLeaveDays.gt(ZERO)
      ? round2(effectiveLeaveRate.mul(approvedPaidLeaveDays))
      : ZERO;

  const otRate =
    payType === 'daily'
      ? hoursPerDay > 0
        ? baseRate.div(new Prisma.Decimal(hoursPerDay)).mul(input.overtimeRateMultiplier).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP)
        : ZERO
      : input.workingDaysPerMonth > 0 && hoursPerDay > 0
        ? baseRate
            .div(new Prisma.Decimal(input.workingDaysPerMonth))
            .div(new Prisma.Decimal(hoursPerDay))
            .mul(input.overtimeRateMultiplier)
            .toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP)
        : ZERO;

  const otHoursDec = new Prisma.Decimal(input.overtimeMinutes).div(60);
  const overtimePay =
    payType === 'daily'
      ? input.overtimeMinutes > 0 && otRate.gt(ZERO)
        ? round2(otHoursDec.mul(otRate))
        : ZERO
      : calculateOvertimePay(
          baseRate,
          input.overtimeMinutes,
          input.workingDaysPerMonth,
          input.overtimeRateMultiplier,
          hoursPerDay,
        );

  const targetBonus = round2(input.targetBonus ?? ZERO);
  const attendanceBonus = round2(input.attendanceBonus ?? ZERO);
  const directBonus = round2(input.bonusPay ?? ZERO);
  const bonus = round2(directBonus.plus(targetBonus).plus(attendanceBonus));

  const unpaidLeaveDeduction =
    payType === 'daily'
      ? ZERO
      : calculateUnpaidLeaveDeduction(baseRate, input.unpaidLeaveDays, input.workingDaysPerMonth);

  const salaryAdvance1 = round2(input.salaryAdvance1 ?? ZERO);
  const salaryAdvance2 = round2(input.salaryAdvance2 ?? ZERO);
  const salaryAdvance3 = round2(input.salaryAdvance3 ?? ZERO);
  const totalAdvances = round2(salaryAdvance1.plus(salaryAdvance2).plus(salaryAdvance3));
  const recovery = round2(input.recovery ?? ZERO);
  const overpaid = round2(input.overpaid ?? ZERO);
  const loanOpenBalance = round2(input.loanOpenBalance ?? ZERO);
  const loanDeduct = round2(input.loanDeduct ?? ZERO);
  const loanCloseBalance = round2(Prisma.Decimal.max(ZERO, loanOpenBalance.minus(loanDeduct)));

  const overrideMap = new Map<string, Prisma.Decimal>();
  for (const ov of input.overrides ?? []) {
    overrideMap.set(ov.componentId, ov.amount);
  }

  const lines: PayslipLine[] = [
    {
      code: 'BASIC',
      name: payType === 'daily' ? `Earned Basic (${daysWorked.toFixed(2)} days × ${baseRate.toFixed(2)})` : 'Basic Salary',
      kind: 'earning',
      category: 'basic',
      amount: basic.toFixed(2),
      isTaxable: true,
      isStatutoryBase: true,
    },
  ];

  if (payableLeaveAmount.gt(ZERO)) {
    lines.push({
      code: 'PAID_LEAVE',
      name: `Approved Leave Pay (${approvedPaidLeaveDays.toFixed(2)} days × ${effectiveLeaveRate.toFixed(2)})`,
      kind: 'earning',
      category: 'attendance',
      amount: payableLeaveAmount.toFixed(2),
      isTaxable: true,
      isStatutoryBase: false,
    });
  }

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

  if (targetBonus.gt(ZERO)) {
    lines.push({
      code: 'TARGET_BONUS',
      name: 'Target Bonus',
      kind: 'earning',
      category: 'bonus',
      amount: targetBonus.toFixed(2),
      isTaxable: true,
      isStatutoryBase: false,
    });
  }

  if (attendanceBonus.gt(ZERO)) {
    lines.push({
      code: 'ATTENDANCE_BONUS',
      name: 'Attendance Bonus',
      kind: 'earning',
      category: 'bonus',
      amount: attendanceBonus.toFixed(2),
      isTaxable: true,
      isStatutoryBase: false,
    });
  }

  if (directBonus.gt(ZERO)) {
    lines.push({
      code: 'BONUS',
      name: 'Bonus',
      kind: 'earning',
      category: 'bonus',
      amount: directBonus.toFixed(2),
      isTaxable: true,
      isStatutoryBase: false,
    });
  }

  const grossPay = round2(basic.plus(payableLeaveAmount).plus(earningComponents).plus(overtimePay).plus(bonus));

  if (unpaidLeaveDeduction.gt(ZERO)) {
    lines.push({
      code: 'UNPAID_LEAVE',
      name: 'Unpaid Leave Deduction',
      kind: 'deduction',
      category: 'attendance',
      amount: unpaidLeaveDeduction.toFixed(2),
    });
  }

  if (totalAdvances.gt(ZERO)) {
    lines.push({
      code: 'SALARY_ADVANCE',
      name: 'Salary Advances',
      kind: 'deduction',
      category: 'component',
      amount: totalAdvances.toFixed(2),
    });
  }

  if (recovery.gt(ZERO)) {
    lines.push({
      code: 'RECOVERY',
      name: 'Recovery',
      kind: 'deduction',
      category: 'component',
      amount: recovery.toFixed(2),
    });
  }

  if (overpaid.gt(ZERO)) {
    lines.push({
      code: 'OVERPAID',
      name: 'Overpaid Adjustment',
      kind: 'deduction',
      category: 'component',
      amount: overpaid.toFixed(2),
    });
  }

  if (loanDeduct.gt(ZERO)) {
    lines.push({
      code: 'LOAN_DEDUCT',
      name: 'Loan Monthly Deduction',
      kind: 'deduction',
      category: 'component',
      amount: loanDeduct.toFixed(2),
    });
  }

  // Pay bases after unpaid leave adjustment (floored at 0)
  const effectiveBasic = Prisma.Decimal.max(ZERO, basic.minus(unpaidLeaveDeduction));
  const epfEnabled = input.epfEnabled ?? true;
  const epfDailyRate = input.epfDailyRate && input.epfDailyRate.gt(ZERO) ? round2(input.epfDailyRate) : ZERO;
  const epfAllowance = round2(input.epfAllowance ?? ZERO);
  const epfBasicSalary = epfDailyRate.gt(ZERO) ? round2(daysWorked.mul(epfDailyRate)) : effectiveBasic;
  const epfGrossSalary = round2(epfBasicSalary.plus(epfAllowance).plus(epfDailyRate.gt(ZERO) ? ZERO : statutoryBaseComponentEarnings));

  const bases: Record<StatutoryBaseType, Prisma.Decimal> = {
    basic: effectiveBasic,
    statutory_base: Prisma.Decimal.max(ZERO, epfGrossSalary),
    gross: Prisma.Decimal.max(ZERO, grossPay.minus(unpaidLeaveDeduction)),
    taxable: Prisma.Decimal.max(ZERO, effectiveBasic.plus(payableLeaveAmount).plus(taxableComponentEarnings).plus(overtimePay).plus(bonus)),
  };

  let statutoryEmployeeDeductions = ZERO;
  let statutoryEmployerContribs = ZERO;
  let employeeEpf = ZERO;
  let employerEpf = ZERO;

  const sortedRules = [...input.statutoryRules].sort((a, b) => a.code.localeCompare(b.code));
  for (const rule of sortedRules) {
    const isEpfRule = rule.code.toUpperCase().includes('EPF');
    if (isEpfRule && !epfEnabled) continue;

    const amount = evaluateStatutoryRule(rule, bases);
    if (amount.lte(ZERO)) continue;

    if (rule.ruleType === 'percentage_employer') {
      statutoryEmployerContribs = statutoryEmployerContribs.plus(amount);
      if (isEpfRule) employerEpf = employerEpf.plus(amount);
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
      if (isEpfRule) employeeEpf = employeeEpf.plus(amount);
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

  const sheetDeductions = round2(totalAdvances.plus(recovery).plus(overpaid).plus(loanDeduct));
  const totalDeductions = round2(
    unpaidLeaveDeduction.plus(deductionComponents).plus(sheetDeductions).plus(statutoryEmployeeDeductions),
  );
  const netPay = round2(grossPay.minus(totalDeductions));
  const employerContrib = round2(employerComponents.plus(statutoryEmployerContribs));

  const sheet: PayrollSheetData = {
    payType,
    epfNo: input.epfNo ?? null,
    epfEnabled,
    daySalary: baseRate.toFixed(2),
    leaveSalaryRate: effectiveLeaveRate.toFixed(2),
    daysWorked: daysWorked.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2),
    earnedSalary: basic.toFixed(2),
    targetBonus: targetBonus.toFixed(2),
    salaryAdvance1: salaryAdvance1.toFixed(2),
    salaryAdvance2: salaryAdvance2.toFixed(2),
    salaryAdvance3: salaryAdvance3.toFixed(2),
    totalAdvances: totalAdvances.toFixed(2),
    recovery: recovery.toFixed(2),
    overpaid: overpaid.toFixed(2),
    approvedLeaveDays: approvedPaidLeaveDays.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2),
    payableLeaveAmount: payableLeaveAmount.toFixed(2),
    otRate: otRate.toFixed(2),
    otHours: otHoursDec.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2),
    otAmount: overtimePay.toFixed(2),
    attendanceBonus: attendanceBonus.toFixed(2),
    epfDailyRate: epfDailyRate.toFixed(2),
    epfBasicSalary: epfEnabled ? epfBasicSalary.toFixed(2) : '0.00',
    epfAllowance: epfEnabled ? epfAllowance.toFixed(2) : '0.00',
    epfGrossSalary: epfEnabled ? epfGrossSalary.toFixed(2) : '0.00',
    employeeEpf: round2(employeeEpf).toFixed(2),
    employerEpf: round2(employerEpf).toFixed(2),
    totalEpf: round2(employeeEpf.plus(employerEpf)).toFixed(2),
    loanOpenBalance: loanOpenBalance.toFixed(2),
    loanDeduct: loanDeduct.toFixed(2),
    loanCloseBalance: loanCloseBalance.toFixed(2),
  };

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
    sheet,
  };
}
