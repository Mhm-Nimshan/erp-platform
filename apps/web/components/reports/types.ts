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
export type ReportFormat = 'csv' | 'json';
export type ReportCadence = 'daily' | 'weekly' | 'monthly';

export interface ReportCatalogItem {
  type: ReportType;
  label: string;
  domain: string;
  description: string;
  usesDateRange?: boolean;
  usesYearMonth?: boolean;
  usesStatus?: boolean;
}

export const REPORT_CATALOG: ReportCatalogItem[] = [
  {
    type: 'hr_headcount',
    label: 'HR Headcount',
    domain: 'HR',
    description: 'Employee roster by department, branch, designation, and employment status.',
    usesStatus: true,
  },
  {
    type: 'attendance_monthly',
    label: 'Attendance Monthly',
    domain: 'HR',
    description: 'Monthly attendance summary including present, late, leave, absent, and overtime minutes.',
    usesDateRange: true,
    usesYearMonth: true,
  },
  {
    type: 'payroll_summary',
    label: 'Payroll Summary',
    domain: 'Payroll',
    description: 'Payroll run totals, gross pay, statutory deductions, and net pay.',
    usesDateRange: true,
    usesYearMonth: true,
    usesStatus: true,
  },
  {
    type: 'crm_pipeline',
    label: 'CRM Pipeline',
    domain: 'CRM',
    description: 'Opportunities by stage, value, probability, and weighted forecast.',
    usesDateRange: true,
    usesStatus: true,
  },
  {
    type: 'inventory_valuation',
    label: 'Inventory Valuation',
    domain: 'Inventory',
    description: 'On-hand quantities, weighted average unit cost, and total stock valuation by warehouse.',
  },
  {
    type: 'sales_summary',
    label: 'Sales Summary',
    domain: 'Sales',
    description: 'Sales invoices, customer revenue, taxes, and payment statuses.',
    usesDateRange: true,
    usesStatus: true,
  },
  {
    type: 'pos_daily',
    label: 'POS Daily Sales',
    domain: 'POS',
    description: 'Daily point-of-sale transactions, totals, discounts, and tender summaries.',
    usesDateRange: true,
  },
  {
    type: 'finance_trial_balance',
    label: 'Finance Trial Balance',
    domain: 'Finance',
    description: 'General ledger debit/credit totals and net balances across accounts.',
    usesDateRange: true,
  },
  {
    type: 'project_costs',
    label: 'Project Costs',
    domain: 'Projects',
    description: 'Project budgets, logged hours, billable amounts, and cost breakdown.',
    usesDateRange: true,
    usesStatus: true,
  },
];

export const REPORT_LABEL: Record<ReportType, string> = Object.fromEntries(
  REPORT_CATALOG.map((r) => [r.type, r.label]),
) as Record<ReportType, string>;

export interface ExecutiveDashboard {
  generatedAt: string;
  currency: string;
  timezone: string;
  range: { from: string; to: string };
  scope: { branchIds: string[] | null; departmentId: string | null };
  hr: {
    activeEmployees: number;
    pendingLeaveRequests: number;
    todayAttendance: {
      date: string;
      total: number;
      present: number;
      late: number;
      halfDay: number;
      onLeave: number;
      absent: number;
      holiday: number;
      weekend: number;
    };
  };
  crm: {
    openLeads: number;
    openOpportunities: number;
    openPipelineValue: string;
    weightedForecast: string;
    openSupportTickets: number;
  };
  inventory: {
    totalProducts: number;
    totalVariants: number;
    totalValuation: string;
    lowStockItems: number;
  };
  procurement: {
    openPurchaseOrders: number;
    openPurchaseOrdersValue: string;
    pendingRequisitions: number;
  };
  salesAndPos: {
    salesInvoicesCount: number;
    salesInvoicesTotal: string;
    posSalesCount: number;
    posSalesTotal: string;
    combinedSalesTotal: string;
  };
  finance: {
    postedJournalsCount: number;
    cashBalance: string;
    arOpenTotal: string;
    apOpenTotal: string;
  };
  projects: {
    activeProjects: number;
    loggedHours: string;
  };
}

export interface TabularReportResult {
  reportType: ReportType;
  generatedAt: string;
  filters: Record<string, unknown>;
  columns: string[];
  rows: Record<string, unknown>[];
  summary: Record<string, unknown>;
}

export interface ScheduledReport {
  id: string;
  name: string;
  reportType: ReportType;
  format: ReportFormat;
  cadence: ReportCadence;
  filters: Record<string, unknown> | null;
  recipients: string[];
  isActive: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  version: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReportExecution {
  id: string;
  scheduledReportId: string | null;
  reportType: ReportType;
  format: ReportFormat;
  filters: Record<string, unknown> | null;
  status: 'running' | 'completed' | 'failed';
  rowCount: number;
  errorMessage: string | null;
  executedBy: string | null;
  executedAt: string;
}

export function formatCurrency(value: string | number | null | undefined, currency?: string): string {
  if (value === null || value === undefined || value === '') return '-';
  const s = String(value).trim();
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return currency ? `${currency} ${s}` : s;
  const [, sign, whole = '0', rawFrac = ''] = m;
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = rawFrac ? rawFrac.slice(0, 2).padEnd(2, '0') : '00';
  return currency ? `${currency} ${sign}${grouped}.${frac}` : `${sign}${grouped}.${frac}`;
}
