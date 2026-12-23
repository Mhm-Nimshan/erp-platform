export type AccountType = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';
export type NormalBalance = 'debit' | 'credit';
export type CashFlowSection = 'operating' | 'investing' | 'financing';

export interface AccountCategory {
  id: string;
  code: string;
  name: string;
  cashFlowSection: CashFlowSection | null;
  createdAt: string;
}

export interface GlAccount {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  categoryId: string | null;
  category: { id: string; code: string; name: string; cashFlowSection: CashFlowSection | null } | null;
  parentId: string | null;
  isPostable: boolean;
  normalBalance: NormalBalance;
  isCash: boolean;
  isActive: boolean;
  description: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface FiscalPeriod {
  id: string;
  fiscalYearId: string;
  number: number;
  name: string;
  startDate: string;
  endDate: string;
  status: 'open' | 'closed';
  closedAt: string | null;
  closedBy: string | null;
  version: number;
}

export interface FiscalYear {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  createdBy: string | null;
  createdAt: string;
  periods: FiscalPeriod[];
}

export interface JournalLineView {
  id: string;
  lineNo: number;
  accountId: string;
  accountCode: string;
  accountName: string;
  debit: string;
  credit: string;
  memo: string | null;
  branchId: string | null;
  departmentId: string | null;
}

export interface JournalEntry {
  id: string;
  entryNo: string | null;
  entryDate: string;
  periodId: string;
  periodName: string;
  status: 'draft' | 'posted' | 'reversed';
  sourceType: string | null;
  sourceId: string | null;
  reversesId: string | null;
  reversedById: string | null;
  description: string;
  totalDebit: string;
  totalCredit: string;
  postedAt: string | null;
  postedBy: string | null;
  createdBy: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  lines: JournalLineView[];
}

export interface PostingRuleLine {
  side: 'debit' | 'credit';
  accountId?: string;
  accountCode?: string;
  accountField?: string;
  amountField: string;
  memo?: string;
  optional?: boolean;
  branchField?: string;
  departmentField?: string;
}

export interface PostingRuleMapping {
  dateField?: string;
  sourceIdField?: string;
  description?: string;
  lines: PostingRuleLine[];
}

export interface PostingRule {
  id: string;
  eventType: string;
  version: number;
  name: string;
  mapping: PostingRuleMapping;
  isActive: boolean;
  createdBy: string | null;
  createdAt: string;
  deactivatedAt: string | null;
}

export interface PostingFailure {
  id: string;
  eventId: string;
  eventType: string;
  payload: Record<string, unknown>;
  errorCode: string;
  errorMessage: string;
  status: 'open' | 'resolved';
  attempts: number;
  lastAttemptAt: string;
  resolvedAt: string | null;
  journalEntryId: string | null;
  createdAt: string;
}

export interface SubledgerDoc {
  id: string;
  ledger: 'ar' | 'ap';
  kind: 'invoice' | 'credit_note' | 'bill' | 'debit_note';
  docNo: string;
  partyId: string;
  partyName: string;
  docDate: string;
  dueDate: string;
  amount: string;
  allocated: string;
  openAmount: string;
  status: 'open' | 'partial' | 'settled' | 'void';
  reference: string | null;
  description: string | null;
  sourceType: string | null;
  sourceId: string | null;
  journalEntryId: string;
  voidedAt: string | null;
  version: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FinPayment {
  id: string;
  direction: 'receipt' | 'payment';
  paymentNo: string;
  partyId: string;
  partyName: string;
  paymentDate: string;
  amount: string;
  allocated: string;
  unallocated: string;
  method: string;
  reference: string | null;
  bankAccountId: string | null;
  bankName: string | null;
  bankBranch: string | null;
  chequeNo: string | null;
  chequeDate: string | null;
  chequeStatus: 'pending' | 'deposited' | 'cleared' | 'bounced' | 'cancelled' | null;
  cashAccountId: string;
  status: 'posted' | 'void';
  sourceType: string | null;
  sourceId: string | null;
  journalEntryId: string;
  voidedAt: string | null;
  version: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FinAllocation {
  id: string;
  paymentId: string | null;
  fromDocId: string | null;
  toDocId: string;
  amount: string;
  allocatedAt: string;
  allocatedBy: string | null;
}

export interface TaxCode {
  id: string;
  code: string;
  name: string;
  rate: string;
  isInclusive: boolean;
  effectiveFrom: string;
  effectiveTo: string | null;
  inputAccountId: string | null;
  outputAccountId: string | null;
  isActive: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface TaxCalculationResult {
  taxCodeId: string;
  code: string;
  name: string;
  effectiveDate: string;
  rate: string;
  isInclusive: boolean;
  net: string;
  tax: string;
  gross: string;
  inputAccountId: string | null;
  outputAccountId: string | null;
}

export type BankAccountType = 'current' | 'savings' | 'fixed_deposit' | 'call_deposit' | 'pfc' | 'bfc' | 'money_market' | 'other';

export interface BankAccount {
  id: string;
  glAccountId: string;
  glAccountCode: string;
  glAccountName: string;
  name: string;
  bankName: string;
  bankCode: string | null;
  branchName: string | null;
  branchCode: string | null;
  swiftCode: string | null;
  accountHolderName: string | null;
  accountType: BankAccountType;
  iban: string | null;
  accountNumberLast4: string;
  accountNumberMasked: string;
  accountNumber?: string;
  currency: string;
  openingBalance: string;
  openingBalanceDate: string | null;
  overdraftLimit: string;
  isDefault: boolean;
  address: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  relationshipManager: string | null;
  notes: string | null;
  bookBalance: string;
  availableBalance: string;
  pendingInCheques: string;
  pendingOutCheques: string;
  isActive: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface StatementLine {
  id: string;
  bankAccountId: string;
  lineDate: string;
  description: string;
  amount: string;
  reference: string | null;
  matchedJournalLineId: string | null;
  matchedAt: string | null;
  matchedBy: string | null;
  reconciliationId: string | null;
  createdAt: string;
}

export interface BankReconciliation {
  id: string;
  bankAccountId: string;
  statementDate: string;
  statementBalance: string;
  bookBalance: string | null;
  status: 'draft' | 'completed';
  completedAt: string | null;
  completedBy: string | null;
  createdBy: string | null;
  createdAt: string;
  reconciledGlBalance?: string;
  unmatchedGlTotal?: string;
  difference?: string;
  matchedLineCount?: number;
  liveBookBalance?: string;
  lines?: StatementLine[];
}

export interface TrialBalanceRow {
  accountId: string;
  code: string;
  name: string;
  type: AccountType;
  normalBalance: NormalBalance;
  debitTotal: string;
  creditTotal: string;
  debitBalance: string;
  creditBalance: string;
  netBalance: string;
}

export interface TrialBalanceResponse {
  from?: string;
  to?: string;
  asOf?: string;
  rows: TrialBalanceRow[];
  totalDebit: string;
  totalCredit: string;
  totalDebitBalance: string;
  totalCreditBalance: string;
  isBalanced: boolean;
}

export interface GeneralLedgerLine {
  journalEntryId: string;
  entryNo: string | null;
  entryDate: string;
  entryStatus: string;
  description: string;
  lineNo: number;
  memo: string | null;
  debit: string;
  credit: string;
  runningBalance: string;
}

export interface GeneralLedgerResponse {
  account: {
    id: string;
    code: string;
    name: string;
    type: AccountType;
    normalBalance: NormalBalance;
  };
  from: string;
  to: string;
  openingBalance: string;
  periodDebit: string;
  periodCredit: string;
  closingBalance: string;
  lines: GeneralLedgerLine[];
}

export interface StatementLineItem {
  accountId: string;
  code: string;
  name: string;
  amount: string;
}

export interface ProfitAndLossResponse {
  from: string;
  to: string;
  revenue: StatementLineItem[];
  expenses: StatementLineItem[];
  totalRevenue: string;
  totalExpenses: string;
  netIncome: string;
}

export interface BalanceSheetResponse {
  asOf: string;
  assets: StatementLineItem[];
  liabilities: StatementLineItem[];
  equity: StatementLineItem[];
  totalAssets: string;
  totalLiabilities: string;
  totalEquity: string;
  currentEarnings: string;
  totalLiabilitiesAndEquity: string;
  isBalanced: boolean;
}

export interface CashFlowResponse {
  from: string;
  to: string;
  openingCash: string;
  operating: string;
  investing: string;
  financing: string;
  netCashChange: string;
  closingCash: string;
  isReconciled: boolean;
}

export interface AgeingBucketDef {
  key: string;
  label: string;
  minDays: number | null;
  maxDays: number | null;
}

export interface AgeingDocumentDetail {
  id: string;
  source: 'finance_subledger' | 'procurement_invoice' | 'sales_invoice';
  docNo: string;
  reference: string | null;
  kind: 'invoice' | 'credit_note' | 'bill' | 'debit_note';
  invoiceDate: string;
  dueDate: string;
  currency: string;
  amount: string;
  paidAmount: string;
  openAmount: string;
  overdueDays: number;
  bucket: string;
  status: string;
}

export interface AgeingPartyRow {
  partyId: string;
  partyName: string;
  current: string;
  '1-30': string;
  '31-60': string;
  '61-90': string;
  '90+': string;
  buckets: Record<string, string>;
  overdueTotal: string;
  maxOverdueDays: number;
  docCount: number;
  total: string;
  documents: AgeingDocumentDetail[];
}

export interface AgeingResponse {
  ledger: 'ar' | 'ap';
  source: 'all' | 'subledger' | 'operational';
  asOf: string;
  dateBasis: 'due_date' | 'invoice_date';
  bucketDefs: AgeingBucketDef[];
  summary: {
    partyCount: number;
    docCount: number;
    totalOpen: string;
    currentTotal: string;
    overdueTotal: string;
    overduePercent: string;
  };
  parties: AgeingPartyRow[];
  totals: {
    current: string;
    '1-30': string;
    '31-60': string;
    '61-90': string;
    '90+': string;
    buckets: Record<string, string>;
    overdueTotal: string;
    total: string;
  };
}

export const ACCOUNT_TYPES: AccountType[] = ['asset', 'liability', 'equity', 'revenue', 'expense'];
export const CASH_FLOW_SECTIONS: CashFlowSection[] = ['operating', 'investing', 'financing'];
export const FINANCE_EVENT_TYPES = [
  'payroll.approved',
  'invoice.issued',
  'payment.received',
  'pos.sale.completed',
  'grn.posted',
  'supplier_invoice.approved',
  'branch_transfer.dispatched',
  'branch_transfer.received',
] as const;

/** Formats a decimal string for accounting display (with thousands separators and 2..4 decimals). */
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

/** Exact integer-scaled (10^4) parser for safe client-side journal debit/credit summation without float drift. */
export function parseScaled4(raw: string): bigint | null {
  const s = raw.trim();
  if (!s) return 0n;
  const m = /^(\d{1,15})(?:\.(\d{1,4}))?$/.exec(s);
  if (!m) return null;
  const whole = BigInt(m[1] ?? '0');
  const frac = BigInt((m[2] ?? '').padEnd(4, '0'));
  return whole * 10000n + frac;
}

export function formatScaled4(units: bigint): string {
  const neg = units < 0n;
  const abs = neg ? -units : units;
  const whole = abs / 10000n;
  const frac = String(abs % 10000n).padStart(4, '0');
  return formatMoney(`${neg ? '-' : ''}${whole}.${frac}`);
}

export function firstOfMonthIso(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${d.getFullYear()}-${m}-01`;
}

export function firstOfYearIso(): string {
  return `${new Date().getFullYear()}-01-01`;
}
