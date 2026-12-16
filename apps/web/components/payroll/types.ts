export type ComponentKind = 'earning' | 'deduction' | 'employer_contribution';
export type ComponentCalcType = 'fixed' | 'percent_of_basic';
export type StatutoryRuleType = 'percentage_employee' | 'percentage_employer' | 'progressive_tax';
export type StatutoryBaseType = 'gross' | 'basic' | 'statutory_base' | 'taxable';
export type PayrollRunStatus = 'draft' | 'pending_approval' | 'approved' | 'paid' | 'cancelled';
export type PayType = 'monthly' | 'daily';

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

export interface SalaryComponent {
  id: string;
  code: string;
  name: string;
  kind: ComponentKind;
  calcType: ComponentCalcType;
  defaultValue: string;
  isTaxable: boolean;
  isStatutoryBase: boolean;
  isActive: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface SalaryStructureLine {
  id: string;
  componentId: string;
  component: {
    id: string;
    code: string;
    name: string;
    kind: ComponentKind;
    calcType: ComponentCalcType;
    isTaxable: boolean;
    isStatutoryBase: boolean;
  };
  amount: string;
}

export interface SalaryStructure {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
  version: number;
  lines: SalaryStructureLine[];
  createdAt: string;
  updatedAt: string;
}

export interface EmployeeSalary {
  id: string;
  employeeId: string;
  employee?: {
    id: string;
    employeeNo: string;
    fullName: string;
    branchId: string;
  };
  structureId: string;
  structure: { id: string; code: string; name: string };
  basicSalary: string;
  currency: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  overrides: { componentId: string; amount: string }[];
  payType?: PayType;
  leaveSalaryRate?: string | null;
  epfNo?: string | null;
  epfEnabled?: boolean;
  epfDailyRate?: string | null;
  epfAllowance?: string;
  reason: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface TaxBracket {
  min: string;
  max: string | null;
  ratePercent: string;
}

export interface StatutoryRule {
  id: string;
  code: string;
  name: string;
  ruleType: StatutoryRuleType;
  ratePercent: string | null;
  brackets: TaxBracket[];
  baseType: StatutoryBaseType;
  effectiveFrom: string;
  effectiveTo: string | null;
  isDemoSeed: boolean;
  isActive: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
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

export interface Payslip {
  id: string;
  runId: string;
  run?: {
    id: string;
    runNo: string;
    year: number;
    month: number;
    payDate: string;
    currency: string;
    status: PayrollRunStatus;
  };
  payslipNo: string;
  employeeId: string;
  employee?: {
    id: string;
    employeeNo: string;
    fullName: string;
    branchId: string;
  };
  workingDays: number;
  unpaidLeaveDays: string;
  overtimeMinutes: number;
  basicSalary: string;
  overtimePay: string;
  bonusPay: string;
  unpaidLeaveDeduction: string;
  grossPay: string;
  totalDeductions: string;
  netPay: string;
  employerContrib: string;
  lines: PayslipLine[];
  sheet?: PayrollSheetData | null;
  createdAt: string;
}

export interface PayrollRun {
  id: string;
  runNo: string;
  branchId: string | null;
  year: number;
  month: number;
  payDate: string;
  currency: string;
  status: PayrollRunStatus;
  postingStatus: string;
  postedJournalId: string | null;
  workflowInstanceId: string | null;
  totalGross: string;
  totalDeductions: string;
  totalNet: string;
  totalEmployerContrib: string;
  itemCount?: number;
  approvedAt: string | null;
  approvedBy: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface PayrollRunDetail extends PayrollRun {
  items: Payslip[];
}

export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

export function monthName(m: number): string {
  return MONTHS[m - 1] ?? String(m);
}

export function formatMoney(amount: string | number | null | undefined, currency?: string): string {
  if (amount === null || amount === undefined || amount === '') return '-';
  const num = Number(amount);
  const formatted = Number.isFinite(num)
    ? num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : String(amount);
  return currency ? `${currency} ${formatted}` : formatted;
}
