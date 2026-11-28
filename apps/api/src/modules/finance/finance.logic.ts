import { Prisma } from '../../generated/prisma/client';
import { dec, money, parseIsoDate, ZERO } from './finance.shared';

export type AccountType = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';
export type NormalBalance = 'debit' | 'credit';
export type CashFlowSection = 'operating' | 'investing' | 'financing';
export type AgeingBucket = 'current' | '1-30' | '31-60' | '61-90' | '90+';

const HUNDRED = new Prisma.Decimal(100);
const ONE = new Prisma.Decimal(1);

// ---------------------------------------------------------------------------
// 1. Journal balance & line validation
// ---------------------------------------------------------------------------

export interface JournalLineInput {
  debit: Prisma.Decimal | string;
  credit: Prisma.Decimal | string;
}

export interface JournalBalanceResult {
  lineCount: number;
  totalDebit: Prisma.Decimal;
  totalCredit: Prisma.Decimal;
  difference: Prisma.Decimal;
  isBalanced: boolean;
  allOneSided: boolean;
}

/**
 * Checks double-entry invariants for a set of journal lines:
 * - Every line is non-negative and strictly one-sided (either debit > 0 or credit > 0, never both or zero).
 * - At least 2 lines, totalDebit > 0, and totalDebit === totalCredit.
 */
export function checkJournalBalance(lines: readonly JournalLineInput[]): JournalBalanceResult {
  let totalDebit = ZERO;
  let totalCredit = ZERO;
  let allOneSided = true;

  for (const line of lines) {
    const d = dec(line.debit);
    const c = dec(line.credit);
    if (d.isNegative() || c.isNegative()) {
      allOneSided = false;
    } else if (!((d.gt(ZERO) && c.eq(ZERO)) || (c.gt(ZERO) && d.eq(ZERO)))) {
      allOneSided = false;
    }
    totalDebit = totalDebit.plus(d);
    totalCredit = totalCredit.plus(c);
  }

  const difference = totalDebit.minus(totalCredit);
  const isBalanced = allOneSided && lines.length >= 2 && totalDebit.gt(ZERO) && difference.eq(ZERO);

  return {
    lineCount: lines.length,
    totalDebit,
    totalCredit,
    difference,
    isBalanced,
    allOneSided,
  };
}

// ---------------------------------------------------------------------------
// 2. Tax calculation (configurable rates only, never hardcoded)
// ---------------------------------------------------------------------------

export interface TaxCalculation {
  net: Prisma.Decimal;
  tax: Prisma.Decimal;
  gross: Prisma.Decimal;
  rate: Prisma.Decimal;
  isInclusive: boolean;
}

/**
 * Calculates net, tax, and gross amounts using a configured percentage rate (0..100, NUMERIC(9,6)).
 * - Exclusive: tax = round(amount * rate / 100), gross = net + tax.
 * - Inclusive: net = round(amount / (1 + rate / 100)), tax = gross - net (guarantees net + tax === gross).
 */
export function calculateTaxAmount(
  amountInput: Prisma.Decimal | string,
  ratePercentInput: Prisma.Decimal | string,
  isInclusive: boolean,
  scale = 4,
): TaxCalculation {
  const amount = dec(amountInput);
  const rate = dec(ratePercentInput);
  if (amount.isNegative()) throw new Error('Tax base amount cannot be negative');
  if (rate.isNegative() || rate.gt(HUNDRED)) throw new Error('Tax rate must be between 0 and 100');

  const fraction = rate.div(HUNDRED);
  if (isInclusive) {
    const gross = amount.toDecimalPlaces(scale, Prisma.Decimal.ROUND_HALF_UP);
    const net = gross.div(ONE.plus(fraction)).toDecimalPlaces(scale, Prisma.Decimal.ROUND_HALF_UP);
    const tax = gross.minus(net);
    return { net, tax, gross, rate, isInclusive };
  }
  const net = amount.toDecimalPlaces(scale, Prisma.Decimal.ROUND_HALF_UP);
  const tax = net.mul(fraction).toDecimalPlaces(scale, Prisma.Decimal.ROUND_HALF_UP);
  const gross = net.plus(tax);
  return { net, tax, gross, rate, isInclusive };
}

// ---------------------------------------------------------------------------
// 3. Default normal balance & CoA cycle detection
// ---------------------------------------------------------------------------

export function defaultNormalBalance(type: AccountType): NormalBalance {
  return type === 'asset' || type === 'expense' ? 'debit' : 'credit';
}

/** Returns true if setting `nodeId.parentId = proposedParentId` creates a cycle in the account tree. */
export function wouldCreateCycle(
  parentById: ReadonlyMap<string, string | null>,
  nodeId: string,
  proposedParentId: string | null,
): boolean {
  if (!proposedParentId) return false;
  let cur: string | null | undefined = proposedParentId;
  const visited = new Set<string>();
  while (cur) {
    if (cur === nodeId) return true;
    if (visited.has(cur)) return true;
    visited.add(cur);
    cur = parentById.get(cur) ?? null;
  }
  return false;
}

// ---------------------------------------------------------------------------
// 4. Monthly fiscal period generation
// ---------------------------------------------------------------------------

export interface GeneratedPeriod {
  number: number;
  name: string;
  startDate: Date;
  endDate: Date;
}

/** Splits [startDate, endDate] into contiguous calendar-month periods (capped cleanly at endDate). */
export function generateMonthlyPeriods(startDate: Date, endDate: Date): GeneratedPeriod[] {
  if (endDate <= startDate) throw new Error('endDate must be after startDate');
  const periods: GeneratedPeriod[] = [];
  let cursor = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), startDate.getUTCDate()));
  let num = 1;

  while (cursor <= endDate) {
    const y = cursor.getUTCFullYear();
    const m = cursor.getUTCMonth();
    const monthEnd = new Date(Date.UTC(y, m + 1, 0));
    const pEnd = monthEnd < endDate ? monthEnd : new Date(Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), endDate.getUTCDate()));
    const monthLabel = `${y}-${String(m + 1).padStart(2, '0')}`;
    periods.push({
      number: num,
      name: `P${String(num).padStart(2, '0')} (${monthLabel})`,
      startDate: cursor,
      endDate: pEnd,
    });
    num++;
    cursor = new Date(Date.UTC(pEnd.getUTCFullYear(), pEnd.getUTCMonth(), pEnd.getUTCDate() + 1));
  }
  return periods;
}

// ---------------------------------------------------------------------------
// 5. Financial Statement Aggregations (Trial Balance, P&L, Balance Sheet, Cash Flow)
// ---------------------------------------------------------------------------

export interface AccountSummaryInput {
  accountId: string;
  code: string;
  name: string;
  type: AccountType;
  normalBalance: NormalBalance;
  isCash: boolean;
  cashFlowSection: CashFlowSection | null;
  debit: Prisma.Decimal;
  credit: Prisma.Decimal;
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

export interface TrialBalanceReport {
  rows: TrialBalanceRow[];
  totalDebit: string;
  totalCredit: string;
  totalDebitBalance: string;
  totalCreditBalance: string;
  isBalanced: boolean;
}

export function buildTrialBalance(accounts: readonly AccountSummaryInput[], includeZero = false): TrialBalanceReport {
  let totalDebit = ZERO;
  let totalCredit = ZERO;
  let totalDebitBalance = ZERO;
  let totalCreditBalance = ZERO;
  const rows: TrialBalanceRow[] = [];

  for (const a of accounts) {
    if (!includeZero && a.debit.eq(ZERO) && a.credit.eq(ZERO)) continue;
    const netDr = a.debit.minus(a.credit);
    const drBal = netDr.gt(ZERO) ? netDr : ZERO;
    const crBal = netDr.lt(ZERO) ? netDr.neg() : ZERO;
    const normalNet = a.normalBalance === 'debit' ? netDr : netDr.neg();

    totalDebit = totalDebit.plus(a.debit);
    totalCredit = totalCredit.plus(a.credit);
    totalDebitBalance = totalDebitBalance.plus(drBal);
    totalCreditBalance = totalCreditBalance.plus(crBal);

    rows.push({
      accountId: a.accountId,
      code: a.code,
      name: a.name,
      type: a.type,
      normalBalance: a.normalBalance,
      debitTotal: money(a.debit),
      creditTotal: money(a.credit),
      debitBalance: money(drBal),
      creditBalance: money(crBal),
      netBalance: money(normalNet),
    });
  }

  return {
    rows,
    totalDebit: money(totalDebit),
    totalCredit: money(totalCredit),
    totalDebitBalance: money(totalDebitBalance),
    totalCreditBalance: money(totalCreditBalance),
    isBalanced: totalDebit.eq(totalCredit) && totalDebitBalance.eq(totalCreditBalance),
  };
}

export interface StatementLine {
  accountId: string;
  code: string;
  name: string;
  amount: string;
}

export interface ProfitAndLossReport {
  revenue: StatementLine[];
  expenses: StatementLine[];
  totalRevenue: string;
  totalExpenses: string;
  netIncome: string;
}

export function buildProfitAndLoss(accounts: readonly AccountSummaryInput[]): ProfitAndLossReport {
  const revenue: StatementLine[] = [];
  const expenses: StatementLine[] = [];
  let totalRevenue = ZERO;
  let totalExpenses = ZERO;

  for (const a of accounts) {
    if (a.type === 'revenue') {
      const amt = a.credit.minus(a.debit);
      if (!amt.eq(ZERO)) {
        revenue.push({ accountId: a.accountId, code: a.code, name: a.name, amount: money(amt) });
        totalRevenue = totalRevenue.plus(amt);
      }
    } else if (a.type === 'expense') {
      const amt = a.debit.minus(a.credit);
      if (!amt.eq(ZERO)) {
        expenses.push({ accountId: a.accountId, code: a.code, name: a.name, amount: money(amt) });
        totalExpenses = totalExpenses.plus(amt);
      }
    }
  }

  const netIncome = totalRevenue.minus(totalExpenses);
  return {
    revenue,
    expenses,
    totalRevenue: money(totalRevenue),
    totalExpenses: money(totalExpenses),
    netIncome: money(netIncome),
  };
}

export interface BalanceSheetReport {
  assets: StatementLine[];
  liabilities: StatementLine[];
  equity: StatementLine[];
  totalAssets: string;
  totalLiabilities: string;
  totalEquity: string;
  currentEarnings: string;
  totalLiabilitiesAndEquity: string;
  isBalanced: boolean;
}

export function buildBalanceSheet(accounts: readonly AccountSummaryInput[]): BalanceSheetReport {
  const assets: StatementLine[] = [];
  const liabilities: StatementLine[] = [];
  const equity: StatementLine[] = [];

  let totalAssets = ZERO;
  let totalLiabilities = ZERO;
  let totalEquity = ZERO;
  let totalRevenue = ZERO;
  let totalExpenses = ZERO;

  for (const a of accounts) {
    if (a.type === 'asset') {
      const amt = a.debit.minus(a.credit);
      if (!amt.eq(ZERO)) {
        assets.push({ accountId: a.accountId, code: a.code, name: a.name, amount: money(amt) });
        totalAssets = totalAssets.plus(amt);
      }
    } else if (a.type === 'liability') {
      const amt = a.credit.minus(a.debit);
      if (!amt.eq(ZERO)) {
        liabilities.push({ accountId: a.accountId, code: a.code, name: a.name, amount: money(amt) });
        totalLiabilities = totalLiabilities.plus(amt);
      }
    } else if (a.type === 'equity') {
      const amt = a.credit.minus(a.debit);
      if (!amt.eq(ZERO)) {
        equity.push({ accountId: a.accountId, code: a.code, name: a.name, amount: money(amt) });
        totalEquity = totalEquity.plus(amt);
      }
    } else if (a.type === 'revenue') {
      totalRevenue = totalRevenue.plus(a.credit.minus(a.debit));
    } else if (a.type === 'expense') {
      totalExpenses = totalExpenses.plus(a.debit.minus(a.credit));
    }
  }

  const currentEarnings = totalRevenue.minus(totalExpenses);
  const totalLiabilitiesAndEquity = totalLiabilities.plus(totalEquity).plus(currentEarnings);

  return {
    assets,
    liabilities,
    equity,
    totalAssets: money(totalAssets),
    totalLiabilities: money(totalLiabilities),
    totalEquity: money(totalEquity),
    currentEarnings: money(currentEarnings),
    totalLiabilitiesAndEquity: money(totalLiabilitiesAndEquity),
    isBalanced: totalAssets.eq(totalLiabilitiesAndEquity),
  };
}

export interface CashFlowEntryLine {
  accountId: string;
  code: string;
  name: string;
  type: AccountType;
  isCash: boolean;
  cashFlowSection: CashFlowSection | null;
  debit: Prisma.Decimal;
  credit: Prisma.Decimal;
}

export interface CashFlowEntryInput {
  entryId: string;
  lines: readonly CashFlowEntryLine[];
}

export interface CashFlowReport {
  openingCash: string;
  operating: string;
  investing: string;
  financing: string;
  netCashChange: string;
  closingCash: string;
  isReconciled: boolean;
}

export function resolveCashFlowSection(type: AccountType, explicit: CashFlowSection | null): CashFlowSection {
  if (explicit) return explicit;
  if (type === 'equity') return 'financing';
  return 'operating';
}

/**
 * Direct-method Cash Flow Statement:
 * For each posted entry with a non-zero net cash change, classifies the cash impact using its non-cash counterpart lines
 * (explicit category.cashFlowSection, falling back to financing for equity and operating for all others).
 * Pure cash-to-cash transfers have netCash = 0 and contribute nothing to operating/investing/financing.
 */
export function buildCashFlow(
  openingCash: Prisma.Decimal,
  entries: readonly CashFlowEntryInput[],
): CashFlowReport {
  const totals: Record<CashFlowSection, Prisma.Decimal> = {
    operating: ZERO,
    investing: ZERO,
    financing: ZERO,
  };
  let netCashChange = ZERO;

  for (const entry of entries) {
    let entryCash = ZERO;
    const nonCash: { section: CashFlowSection; effectOnCash: Prisma.Decimal }[] = [];

    for (const line of entry.lines) {
      if (line.isCash) {
        entryCash = entryCash.plus(line.debit).minus(line.credit);
      } else {
        // Counterpart credit means cash inflow (+); counterpart debit means cash outflow (-).
        const effectOnCash = line.credit.minus(line.debit);
        if (!effectOnCash.eq(ZERO)) {
          nonCash.push({
            section: resolveCashFlowSection(line.type, line.cashFlowSection),
            effectOnCash,
          });
        }
      }
    }

    if (entryCash.eq(ZERO)) continue;
    netCashChange = netCashChange.plus(entryCash);

    if (nonCash.length === 0) {
      totals.operating = totals.operating.plus(entryCash);
      continue;
    }

    // Group non-cash effects by section; in standard entries sum(effectOnCash) === entryCash.
    const bySection: Record<CashFlowSection, Prisma.Decimal> = {
      operating: ZERO,
      investing: ZERO,
      financing: ZERO,
    };
    let nonCashSum = ZERO;
    for (const nc of nonCash) {
      bySection[nc.section] = bySection[nc.section].plus(nc.effectOnCash);
      nonCashSum = nonCashSum.plus(nc.effectOnCash);
    }

    if (nonCashSum.eq(entryCash)) {
      totals.operating = totals.operating.plus(bySection.operating);
      totals.investing = totals.investing.plus(bySection.investing);
      totals.financing = totals.financing.plus(bySection.financing);
    } else {
      // Fallback: assign entry cash to dominant non-cash section if mixed
      const dominant = (['operating', 'investing', 'financing'] as const)
        .reduce((best, s) => (bySection[s].abs().gt(bySection[best].abs()) ? s : best), 'operating' as CashFlowSection);
      totals[dominant] = totals[dominant].plus(entryCash);
    }
  }

  const closingCash = openingCash.plus(netCashChange);
  const sectionSum = totals.operating.plus(totals.investing).plus(totals.financing);

  return {
    openingCash: money(openingCash),
    operating: money(totals.operating),
    investing: money(totals.investing),
    financing: money(totals.financing),
    netCashChange: money(netCashChange),
    closingCash: money(closingCash),
    isReconciled: sectionSum.eq(netCashChange),
  };
}

// ---------------------------------------------------------------------------
// 6. AR / AP Ageing
// ---------------------------------------------------------------------------

export type AgeingDateBasis = 'due_date' | 'invoice_date';
export type AgeingSortBy = 'party' | 'total' | 'overdue' | 'max_overdue_days';
export type AgeingDocSource = 'finance_subledger' | 'procurement_invoice' | 'sales_invoice';

export interface AgeingBucketDef {
  key: string;
  label: string;
  minDays: number | null;
  maxDays: number | null;
}

export interface AgeingDocInput {
  id?: string;
  source?: AgeingDocSource;
  docNo?: string;
  reference?: string | null;
  partyId: string;
  partyName: string;
  kind: 'invoice' | 'credit_note' | 'bill' | 'debit_note';
  invoiceDate?: Date;
  dueDate: Date;
  currency?: string;
  status?: string;
  amount: Prisma.Decimal;
  allocated: Prisma.Decimal;
}

export interface AgeingDocumentDetail {
  id: string;
  source: AgeingDocSource;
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

export interface AgeingReportOptions {
  dateBasis?: AgeingDateBasis;
  cutoffs?: readonly number[];
  sortBy?: AgeingSortBy;
}

export interface AgeingReport {
  asOf: string;
  dateBasis: AgeingDateBasis;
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

const MS_PER_DAY = 86_400_000;
const DEFAULT_CUTOFFS = [30, 60, 90] as const;

export function parseAgeingCutoffs(spec?: string): number[] {
  if (!spec || !spec.trim()) return [...DEFAULT_CUTOFFS];
  const nums = spec
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0 && n <= 3650);
  const unique = [...new Set(nums)].sort((a, b) => a - b).slice(0, 8);
  return unique.length > 0 ? unique : [...DEFAULT_CUTOFFS];
}

export function buildAgeingBucketDefs(cutoffs: readonly number[] = DEFAULT_CUTOFFS): AgeingBucketDef[] {
  const sorted = cutoffs.length > 0 ? [...cutoffs].sort((a, b) => a - b) : [...DEFAULT_CUTOFFS];
  const defs: AgeingBucketDef[] = [{ key: 'current', label: 'Current', minDays: null, maxDays: 0 }];
  let prev = 0;
  for (const c of sorted) {
    const start = prev + 1;
    defs.push({ key: `${start}-${c}`, label: `${start}–${c} d`, minDays: start, maxDays: c });
    prev = c;
  }
  defs.push({ key: `${prev}+`, label: `${prev}+ d`, minDays: prev + 1, maxDays: null });
  return defs;
}

export function classifyAgeingBucket(dueDate: Date, asOf: Date): AgeingBucket {
  const dueUtc = Date.UTC(dueDate.getUTCFullYear(), dueDate.getUTCMonth(), dueDate.getUTCDate());
  const asOfUtc = Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate());
  const daysOverdue = Math.floor((asOfUtc - dueUtc) / MS_PER_DAY);
  if (daysOverdue <= 0) return 'current';
  if (daysOverdue <= 30) return '1-30';
  if (daysOverdue <= 60) return '31-60';
  if (daysOverdue <= 90) return '61-90';
  return '90+';
}

export function classifyCustomAgeingBucket(
  refDate: Date,
  asOf: Date,
  cutoffs: readonly number[] = DEFAULT_CUTOFFS,
): { bucket: string; overdueDays: number } {
  const refUtc = Date.UTC(refDate.getUTCFullYear(), refDate.getUTCMonth(), refDate.getUTCDate());
  const asOfUtc = Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate());
  const overdueDays = Math.floor((asOfUtc - refUtc) / MS_PER_DAY);
  if (overdueDays <= 0) return { bucket: 'current', overdueDays };
  let prev = 0;
  for (const c of cutoffs) {
    if (overdueDays <= c) return { bucket: `${prev + 1}-${c}`, overdueDays };
    prev = c;
  }
  return { bucket: `${prev}+`, overdueDays };
}

function isoDateOnly(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function buildAgeingReport(
  docs: readonly AgeingDocInput[],
  asOfIso: string,
  options: AgeingReportOptions = {},
): AgeingReport {
  const asOf = parseIsoDate(asOfIso);
  if (!asOf) throw new Error('Invalid asOf date');

  const dateBasis: AgeingDateBasis = options.dateBasis ?? 'due_date';
  const cutoffs = options.cutoffs && options.cutoffs.length > 0 ? [...options.cutoffs].sort((a, b) => a - b) : [...DEFAULT_CUTOFFS];
  const sortBy: AgeingSortBy = options.sortBy ?? 'party';
  const bucketDefs = buildAgeingBucketDefs(cutoffs);

  const emptyBucketMap = (): Record<string, Prisma.Decimal> => {
    const out: Record<string, Prisma.Decimal> = {};
    for (const def of bucketDefs) out[def.key] = ZERO;
    return out;
  };

  interface PartyAcc {
    partyName: string;
    buckets: Record<string, Prisma.Decimal>;
    overdueTotal: Prisma.Decimal;
    total: Prisma.Decimal;
    maxOverdueDays: number;
    documents: AgeingDocumentDetail[];
  }

  const byParty = new Map<string, PartyAcc>();
  const grand = emptyBucketMap();
  let grandOverdue = ZERO;
  let grandTotal = ZERO;
  let totalDocCount = 0;

  for (const doc of docs) {
    const open = doc.amount.minus(doc.allocated);
    if (open.lte(ZERO)) continue;
    const isCredit = doc.kind === 'credit_note' || doc.kind === 'debit_note';
    const signed = isCredit ? open.neg() : open;
    const refDate = dateBasis === 'invoice_date' && doc.invoiceDate ? doc.invoiceDate : doc.dueDate;
    const { bucket, overdueDays } = classifyCustomAgeingBucket(refDate, asOf, cutoffs);

    let entry = byParty.get(doc.partyId);
    if (!entry) {
      entry = {
        partyName: doc.partyName,
        buckets: emptyBucketMap(),
        overdueTotal: ZERO,
        total: ZERO,
        maxOverdueDays: 0,
        documents: [],
      };
      byParty.set(doc.partyId, entry);
    }

    entry.buckets[bucket] = (entry.buckets[bucket] ?? ZERO).plus(signed);
    entry.total = entry.total.plus(signed);
    if (bucket !== 'current') {
      entry.overdueTotal = entry.overdueTotal.plus(signed);
      if (!isCredit && overdueDays > entry.maxOverdueDays) entry.maxOverdueDays = overdueDays;
    }

    grand[bucket] = (grand[bucket] ?? ZERO).plus(signed);
    grandTotal = grandTotal.plus(signed);
    if (bucket !== 'current') grandOverdue = grandOverdue.plus(signed);

    totalDocCount += 1;
    entry.documents.push({
      id: doc.id ?? `${doc.partyId}-${totalDocCount}`,
      source: doc.source ?? 'finance_subledger',
      docNo: doc.docNo ?? '-',
      reference: doc.reference ?? null,
      kind: doc.kind,
      invoiceDate: isoDateOnly(doc.invoiceDate ?? doc.dueDate),
      dueDate: isoDateOnly(doc.dueDate),
      currency: doc.currency ?? 'LKR',
      amount: money(doc.amount),
      paidAmount: money(doc.allocated),
      openAmount: money(signed),
      overdueDays,
      bucket,
      status: doc.status ?? 'open',
    });
  }

  const formatBuckets = (m: Record<string, Prisma.Decimal>): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const def of bucketDefs) out[def.key] = money(m[def.key] ?? ZERO);
    return out;
  };

  const sortedEntries = [...byParty.entries()].sort((a, b) => {
    if (sortBy === 'total') return b[1].total.cmp(a[1].total) || a[1].partyName.localeCompare(b[1].partyName);
    if (sortBy === 'overdue') return b[1].overdueTotal.cmp(a[1].overdueTotal) || b[1].total.cmp(a[1].total);
    if (sortBy === 'max_overdue_days') return b[1].maxOverdueDays - a[1].maxOverdueDays || b[1].overdueTotal.cmp(a[1].overdueTotal);
    return a[1].partyName.localeCompare(b[1].partyName);
  });

  const parties: AgeingPartyRow[] = sortedEntries.map(([partyId, acc]) => {
    const formatted = formatBuckets(acc.buckets);
    acc.documents.sort((a, b) => b.overdueDays - a.overdueDays || a.dueDate.localeCompare(b.dueDate));
    return {
      partyId,
      partyName: acc.partyName,
      current: formatted.current ?? '0.00',
      '1-30': formatted['1-30'] ?? '0.00',
      '31-60': formatted['31-60'] ?? '0.00',
      '61-90': formatted['61-90'] ?? '0.00',
      '90+': formatted['90+'] ?? '0.00',
      buckets: formatted,
      overdueTotal: money(acc.overdueTotal),
      maxOverdueDays: acc.maxOverdueDays,
      docCount: acc.documents.length,
      total: money(acc.total),
      documents: acc.documents,
    };
  });

  const grandFormatted = formatBuckets(grand);
  const currentTotal = grand.current ?? ZERO;
  const overduePercent = grandTotal.gt(ZERO)
    ? grandOverdue.div(grandTotal).mul(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2)
    : '0.00';

  return {
    asOf: asOfIso,
    dateBasis,
    bucketDefs,
    summary: {
      partyCount: parties.length,
      docCount: totalDocCount,
      totalOpen: money(grandTotal),
      currentTotal: money(currentTotal),
      overdueTotal: money(grandOverdue),
      overduePercent,
    },
    parties,
    totals: {
      current: grandFormatted.current ?? '0.00',
      '1-30': grandFormatted['1-30'] ?? '0.00',
      '31-60': grandFormatted['31-60'] ?? '0.00',
      '61-90': grandFormatted['61-90'] ?? '0.00',
      '90+': grandFormatted['90+'] ?? '0.00',
      buckets: grandFormatted,
      overdueTotal: money(grandOverdue),
      total: money(grandTotal),
    },
  };
}
