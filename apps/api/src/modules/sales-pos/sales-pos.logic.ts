import { Prisma } from '../../generated/prisma/client';

export type DecimalInput = Prisma.Decimal | string | number;

export const ZERO = new Prisma.Decimal(0);
export const HUNDRED = new Prisma.Decimal(100);

export function D(value: DecimalInput): Prisma.Decimal {
  return value instanceof Prisma.Decimal ? value : new Prisma.Decimal(value);
}

export function round4(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
}

export function fmtMoney(value: DecimalInput): string {
  return round4(D(value)).toFixed(4);
}

export function fmtQty(value: DecimalInput): string {
  return round4(D(value)).toFixed(4);
}

export function fmtRate(value: DecimalInput): string {
  return D(value).toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP).toFixed(6);
}

// ------------------------------------------------------------------ Line & document totals

export interface LineCalcInput {
  qty: DecimalInput;
  unitPrice: DecimalInput;
  discountPercent?: DecimalInput;
  taxRate?: DecimalInput;
}

export interface LineCalcResult {
  qty: Prisma.Decimal;
  unitPrice: Prisma.Decimal;
  discountPercent: Prisma.Decimal;
  taxRate: Prisma.Decimal;
  gross: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  netBeforeTax: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
  lineTotal: Prisma.Decimal;
}

export interface DocumentTotalsResult {
  lines: LineCalcResult[];
  subtotal: Prisma.Decimal;
  lineDiscountAmount: Prisma.Decimal;
  cartDiscountAmount: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
  totalAmount: Prisma.Decimal;
  effectiveDiscountPercent: Prisma.Decimal;
}

/**
 * Pure Decimal line calculation:
 *   gross = round4(qty * unitPrice)
 *   discountAmount = round4(gross * discountPercent / 100)
 *   netBeforeTax = gross - discountAmount
 *   taxAmount = round4(netBeforeTax * taxRate / 100)
 *   lineTotal = netBeforeTax + taxAmount
 */
export function calculateLine(input: LineCalcInput): LineCalcResult {
  const qty = D(input.qty);
  const unitPrice = D(input.unitPrice);
  const discountPercent = input.discountPercent !== undefined ? D(input.discountPercent) : ZERO;
  const taxRate = input.taxRate !== undefined ? D(input.taxRate) : ZERO;

  if (qty.lte(ZERO)) throw new Error('Quantity must be positive');
  if (unitPrice.lt(ZERO)) throw new Error('Unit price cannot be negative');
  if (discountPercent.lt(ZERO) || discountPercent.gt(HUNDRED)) {
    throw new Error('Discount percent must be between 0 and 100');
  }
  if (taxRate.lt(ZERO) || taxRate.gt(HUNDRED)) {
    throw new Error('Tax rate must be between 0 and 100');
  }

  const gross = round4(qty.mul(unitPrice));
  const discountAmount = round4(gross.mul(discountPercent).div(HUNDRED));
  const netBeforeTax = round4(gross.minus(discountAmount));
  const taxAmount = round4(netBeforeTax.mul(taxRate).div(HUNDRED));
  const lineTotal = round4(netBeforeTax.plus(taxAmount));

  return { qty, unitPrice, discountPercent, taxRate, gross, discountAmount, netBeforeTax, taxAmount, lineTotal };
}

/**
 * Computes document / cart totals from lines plus optional cart-level discount (percent and/or flat amount).
 * Preserves the exact accounting identity: `subtotal - discountAmount + taxAmount === totalAmount`.
 */
export function calculateDocumentTotals(
  rawLines: readonly LineCalcInput[],
  cartDiscount: { percent?: DecimalInput; amount?: DecimalInput } = {},
): DocumentTotalsResult {
  const baseLines = rawLines.map(calculateLine);
  let subtotal = ZERO;
  let lineDiscountAmount = ZERO;
  let netAfterLineDiscount = ZERO;

  for (const l of baseLines) {
    subtotal = subtotal.plus(l.gross);
    lineDiscountAmount = lineDiscountAmount.plus(l.discountAmount);
    netAfterLineDiscount = netAfterLineDiscount.plus(l.netBeforeTax);
  }
  subtotal = round4(subtotal);
  lineDiscountAmount = round4(lineDiscountAmount);
  netAfterLineDiscount = round4(netAfterLineDiscount);

  const cartPct = cartDiscount.percent !== undefined ? D(cartDiscount.percent) : ZERO;
  const cartFlat = cartDiscount.amount !== undefined ? D(cartDiscount.amount) : ZERO;
  if (cartPct.lt(ZERO) || cartPct.gt(HUNDRED)) {
    throw new Error('Cart discount percent must be between 0 and 100');
  }
  if (cartFlat.lt(ZERO)) {
    throw new Error('Cart discount amount cannot be negative');
  }

  const cartFromPct = round4(netAfterLineDiscount.mul(cartPct).div(HUNDRED));
  const cartDiscountAmount = round4(cartFromPct.plus(cartFlat));
  if (cartDiscountAmount.gt(netAfterLineDiscount)) {
    throw new Error('Cart discount cannot exceed net subtotal after line discounts');
  }

  let finalLines: LineCalcResult[];
  if (cartDiscountAmount.gt(ZERO) && netAfterLineDiscount.gt(ZERO)) {
    let allocated = ZERO;
    finalLines = baseLines.map((l, idx) => {
      const share =
        idx === baseLines.length - 1
          ? round4(cartDiscountAmount.minus(allocated))
          : round4(l.netBeforeTax.mul(cartDiscountAmount).div(netAfterLineDiscount));
      allocated = allocated.plus(share);
      const taxableBase = round4(l.netBeforeTax.minus(share));
      const taxAmount = round4(taxableBase.mul(l.taxRate).div(HUNDRED));
      const lineTotal = round4(taxableBase.plus(taxAmount));
      return {
        ...l,
        discountAmount: round4(l.discountAmount.plus(share)),
        netBeforeTax: taxableBase,
        taxAmount,
        lineTotal,
      };
    });
  } else {
    finalLines = baseLines;
  }

  const discountAmount = round4(lineDiscountAmount.plus(cartDiscountAmount));
  let taxAmount = ZERO;
  for (const l of finalLines) {
    taxAmount = taxAmount.plus(l.taxAmount);
  }
  taxAmount = round4(taxAmount);

  const totalAmount = round4(subtotal.minus(discountAmount).plus(taxAmount));
  const effectiveDiscountPercent = subtotal.gt(ZERO)
    ? discountAmount.div(subtotal).mul(HUNDRED).toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP)
    : ZERO;

  return {
    lines: finalLines,
    subtotal,
    lineDiscountAmount,
    cartDiscountAmount,
    discountAmount,
    taxAmount,
    totalAmount,
    effectiveDiscountPercent,
  };
}

// ------------------------------------------------------------------ Cashier discount cap

export interface DiscountCapCheckInput {
  maxCashierDiscountPercent: DecimalInput;
  lineDiscountPercents: readonly DecimalInput[];
  effectiveDiscountPercent: DecimalInput;
  hasOverridePermission: boolean;
}

export interface DiscountCapCheckResult {
  allowed: boolean;
  maxAllowedPercent: Prisma.Decimal;
  highestDiscountPercent: Prisma.Decimal;
}

/**
 * Verifies that neither any individual line discount nor the overall effective cart discount
 * exceeds `pos.maxCashierDiscountPercent`, unless the user holds `pos.discounts.override`.
 */
export function checkCashierDiscountCap(input: DiscountCapCheckInput): DiscountCapCheckResult {
  const maxAllowedPercent = D(input.maxCashierDiscountPercent).toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP);
  let highestDiscountPercent = D(input.effectiveDiscountPercent).toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP);
  for (const raw of input.lineDiscountPercents) {
    const pct = D(raw).toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP);
    if (pct.gt(highestDiscountPercent)) highestDiscountPercent = pct;
  }
  const allowed = input.hasOverridePermission || highestDiscountPercent.lte(maxAllowedPercent);
  return { allowed, maxAllowedPercent, highestDiscountPercent };
}

// ------------------------------------------------------------------ Payments & change

export interface PaymentSummaryResult {
  paidTotal: Prisma.Decimal;
  cashPaid: Prisma.Decimal;
  nonCashPaid: Prisma.Decimal;
  changeDue: Prisma.Decimal;
  netCashInDrawer: Prisma.Decimal;
  sufficient: boolean;
}

/**
 * Evaluates split payments against `totalAmount`.
 * `netCashInDrawer` equals cash tendered minus change returned to the customer, so shift cash reconciliation is exact.
 */
export function calculatePaymentSummary(
  totalAmount: DecimalInput,
  payments: readonly { method: string; amount: DecimalInput }[],
): PaymentSummaryResult {
  const total = round4(D(totalAmount));
  let cashPaid = ZERO;
  let nonCashPaid = ZERO;
  for (const p of payments) {
    const amt = round4(D(p.amount));
    if (p.method === 'cash') cashPaid = cashPaid.plus(amt);
    else nonCashPaid = nonCashPaid.plus(amt);
  }
  cashPaid = round4(cashPaid);
  nonCashPaid = round4(nonCashPaid);
  const paidTotal = round4(cashPaid.plus(nonCashPaid));
  const sufficient = paidTotal.gte(total);
  const changeDue = sufficient ? round4(paidTotal.minus(total)) : ZERO;
  const remainingAfterNonCash = Prisma.Decimal.max(ZERO, total.minus(nonCashPaid));
  const netCashInDrawer = round4(Prisma.Decimal.min(cashPaid, remainingAfterNonCash));
  return { paidTotal, cashPaid, nonCashPaid, changeDue, netCashInDrawer, sufficient };
}

// ------------------------------------------------------------------ Shift cash & variance

export interface ShiftCashInput {
  openingFloat: DecimalInput;
  cashSales: DecimalInput;
  cashIn: DecimalInput;
  cashOut: DecimalInput;
  cashRefunds: DecimalInput;
  actualCash?: DecimalInput | null;
}

export interface ShiftCashResult {
  expectedCash: Prisma.Decimal;
  actualCash: Prisma.Decimal | null;
  variance: Prisma.Decimal | null;
}

/**
 * Computes expected drawer cash (`openingFloat + cashSales + cashIn - cashOut - cashRefunds`)
 * and variance (`actualCash - expectedCash`, negative = shortage, positive = overage).
 */
export function calculateShiftCash(input: ShiftCashInput): ShiftCashResult {
  const expectedCash = round4(
    D(input.openingFloat)
      .plus(D(input.cashSales))
      .plus(D(input.cashIn))
      .minus(D(input.cashOut))
      .minus(D(input.cashRefunds)),
  );
  if (input.actualCash === undefined || input.actualCash === null) {
    return { expectedCash, actualCash: null, variance: null };
  }
  const actualCash = round4(D(input.actualCash));
  const variance = round4(actualCash.minus(expectedCash));
  return { expectedCash, actualCash, variance };
}

// ------------------------------------------------------------------ Loyalty & Commission

/** Computes loyalty points earned on a POS sale: `round4(totalAmount * loyaltyPointsPerUnit)`. */
export function calculateLoyaltyPoints(totalAmount: DecimalInput, loyaltyPointsPerUnit: DecimalInput): Prisma.Decimal {
  const total = D(totalAmount);
  const rate = D(loyaltyPointsPerUnit);
  if (total.lte(ZERO) || rate.lte(ZERO)) return ZERO;
  return round4(total.mul(rate));
}

/** Computes sales rep commission: `round4(subtotal * commissionRate / 100)`. */
export function calculateCommission(subtotal: DecimalInput, commissionRate: DecimalInput): Prisma.Decimal {
  const base = D(subtotal);
  const rate = D(commissionRate);
  if (base.lte(ZERO) || rate.lte(ZERO)) return ZERO;
  return round4(base.mul(rate).div(HUNDRED));
}

// ------------------------------------------------------------------ Customer Receivable Balances

export interface CustomerBalanceCustomerInput {
  id: string;
  customerCode: string;
  name: string;
  phone: string | null;
  status: string;
  currency: string | null;
  creditLimit: DecimalInput;
}

export interface CustomerBalanceInvoiceInput {
  id: string;
  customerId: string;
  currency: string;
  totalAmount: DecimalInput;
  paidAmount: DecimalInput;
  status: string;
}

export interface CustomerBalancePaymentInput {
  customerId: string;
  salesInvoiceId: string;
  amount: DecimalInput;
  currency: string;
  method?: string | null;
  chequeStatus?: string | null;
}

export interface CustomerBalanceCreditNoteInput {
  customerId: string;
  invoiceId: string;
  totalAmount: DecimalInput;
}

export interface CustomerBalanceRowResult {
  customerId: string;
  customerCode: string;
  name: string;
  phone: string | null;
  status: string;
  currency: string;
  creditLimit: string;
  invoiceCount: number;
  openInvoiceCount: number;
  totalInvoiced: string;
  creditNoteCount: number;
  totalCreditNotes: string;
  totalPaid: string;
  returnedChequeCount: number;
  returnedChequeAmount: string;
  openInvoicesBalance: string;
  overpaidAmount: string;
  netBalance: string;
}

export interface CustomerBalanceCurrencyTotalResult {
  currency: string;
  customerCount: number;
  customersWithBalance: number;
  invoiceCount: number;
  openInvoiceCount: number;
  totalInvoiced: string;
  creditNoteCount: number;
  totalCreditNotes: string;
  totalPaid: string;
  returnedChequeCount: number;
  returnedChequeAmount: string;
  openInvoicesBalance: string;
  overpaidAmount: string;
  netBalance: string;
}

/**
 * Computes per-customer receivable balances and currency-grouped totals.
 *
 * Uses both `sales_invoices.paidAmount` and posted `sales_payments` (taking the
 * higher per invoice so stale `paidAmount` values never hide posted receipts,
 * plus any posted payments whose invoice is outside the invoice set).
 * Deducts `sales_credit_notes` (sales returns) and adds back any posted cheque
 * marked `bounced` (returned cheque), matching `buildCustomerStatement`:
 *   netBalance = totalInvoiced - totalCreditNotes - totalPaid + returnedChequeAmount
 *   openInvoicesBalance (receivable balance) = max(0, netBalance)
 *   overpaidAmount = max(0, -netBalance)
 */
export function computeCustomerBalances(
  customers: readonly CustomerBalanceCustomerInput[],
  invoices: readonly CustomerBalanceInvoiceInput[],
  payments: readonly CustomerBalancePaymentInput[],
  defaultCurrency = 'LKR',
  creditNotes: readonly CustomerBalanceCreditNoteInput[] = [],
): { customers: CustomerBalanceRowResult[]; totalsByCurrency: CustomerBalanceCurrencyTotalResult[] } {
  const postedPaymentsByInvoice = new Map<string, Prisma.Decimal>();
  const bouncedChequesByInvoice = new Map<string, Prisma.Decimal>();
  const bouncedChequesByCustomer = new Map<string, { count: number; amount: Prisma.Decimal; currency: string }>();

  for (const p of payments) {
    const amt = D(p.amount);
    if (amt.lte(ZERO)) continue;
    const prev = postedPaymentsByInvoice.get(p.salesInvoiceId);
    postedPaymentsByInvoice.set(p.salesInvoiceId, prev ? prev.add(amt) : amt);

    if (p.method === 'cheque' && p.chequeStatus === 'bounced') {
      const prevInv = bouncedChequesByInvoice.get(p.salesInvoiceId);
      bouncedChequesByInvoice.set(p.salesInvoiceId, prevInv ? prevInv.add(amt) : amt);

      const prevCust = bouncedChequesByCustomer.get(p.customerId);
      if (prevCust) {
        prevCust.count += 1;
        prevCust.amount = prevCust.amount.add(amt);
      } else {
        bouncedChequesByCustomer.set(p.customerId, { count: 1, amount: amt, currency: p.currency });
      }
    }
  }

  const creditNotesByInvoice = new Map<string, Prisma.Decimal>();
  const creditNotesByCustomer = new Map<string, { count: number; amount: Prisma.Decimal }>();
  for (const cn of creditNotes) {
    const amt = D(cn.totalAmount);
    if (amt.lte(ZERO)) continue;
    const prevInv = creditNotesByInvoice.get(cn.invoiceId);
    creditNotesByInvoice.set(cn.invoiceId, prevInv ? prevInv.add(amt) : amt);

    const prevCust = creditNotesByCustomer.get(cn.customerId);
    if (prevCust) {
      prevCust.count += 1;
      prevCust.amount = prevCust.amount.add(amt);
    } else {
      creditNotesByCustomer.set(cn.customerId, { count: 1, amount: amt });
    }
  }

  const aggByCustomer = new Map<
    string,
    {
      invoiceCount: number;
      openInvoiceCount: number;
      totalInvoiced: Prisma.Decimal;
      totalPaid: Prisma.Decimal;
      currency: string | null;
    }
  >();

  const seenInvoiceIds = new Set<string>();
  for (const inv of invoices) {
    seenInvoiceIds.add(inv.id);
    const total = D(inv.totalAmount);
    const recordedPaid = D(inv.paidAmount);
    const postedPaid = postedPaymentsByInvoice.get(inv.id) ?? ZERO;
    const effectivePaid = postedPaid.gt(recordedPaid) ? postedPaid : recordedPaid;
    const invCreditNotes = creditNotesByInvoice.get(inv.id) ?? ZERO;
    const invBounced = bouncedChequesByInvoice.get(inv.id) ?? ZERO;
    const remaining = total.sub(invCreditNotes).sub(effectivePaid).add(invBounced);
    const isOpen = (inv.status === 'issued' || inv.status === 'partially_paid' || invBounced.gt(ZERO)) && remaining.gt(ZERO);

    const cur = aggByCustomer.get(inv.customerId);
    if (cur) {
      cur.invoiceCount += 1;
      if (isOpen) cur.openInvoiceCount += 1;
      cur.totalInvoiced = cur.totalInvoiced.add(total);
      cur.totalPaid = cur.totalPaid.add(effectivePaid);
    } else {
      aggByCustomer.set(inv.customerId, {
        invoiceCount: 1,
        openInvoiceCount: isOpen ? 1 : 0,
        totalInvoiced: total,
        totalPaid: effectivePaid,
        currency: inv.currency,
      });
    }
  }

  for (const p of payments) {
    if (seenInvoiceIds.has(p.salesInvoiceId)) continue;
    const amt = D(p.amount);
    if (amt.lte(ZERO)) continue;
    const cur = aggByCustomer.get(p.customerId);
    if (cur) {
      cur.totalPaid = cur.totalPaid.add(amt);
    } else {
      aggByCustomer.set(p.customerId, {
        invoiceCount: 0,
        openInvoiceCount: 0,
        totalInvoiced: ZERO,
        totalPaid: amt,
        currency: p.currency,
      });
    }
  }

  const rows: CustomerBalanceRowResult[] = customers.map((c) => {
    const agg = aggByCustomer.get(c.id);
    const cnAgg = creditNotesByCustomer.get(c.id);
    const bounced = bouncedChequesByCustomer.get(c.id);
    const currency = c.currency || agg?.currency || bounced?.currency || defaultCurrency;
    const totalInvoiced = round4(agg?.totalInvoiced ?? ZERO);
    const totalCreditNotes = round4(cnAgg?.amount ?? ZERO);
    const totalPaid = round4(agg?.totalPaid ?? ZERO);
    const returnedChequeAmount = round4(bounced?.amount ?? ZERO);
    const netBalance = round4(totalInvoiced.sub(totalCreditNotes).sub(totalPaid).add(returnedChequeAmount));
    const openInvoicesBalance = netBalance.gt(ZERO) ? netBalance : ZERO;
    const overpaidAmount = netBalance.lt(ZERO) ? netBalance.abs() : ZERO;

    return {
      customerId: c.id,
      customerCode: c.customerCode,
      name: c.name,
      phone: c.phone,
      status: c.status,
      currency,
      creditLimit: fmtMoney(c.creditLimit),
      invoiceCount: agg?.invoiceCount ?? 0,
      openInvoiceCount: agg?.openInvoiceCount ?? 0,
      totalInvoiced: fmtMoney(totalInvoiced),
      creditNoteCount: cnAgg?.count ?? 0,
      totalCreditNotes: fmtMoney(totalCreditNotes),
      totalPaid: fmtMoney(totalPaid),
      returnedChequeCount: bounced?.count ?? 0,
      returnedChequeAmount: fmtMoney(returnedChequeAmount),
      openInvoicesBalance: fmtMoney(openInvoicesBalance),
      overpaidAmount: fmtMoney(overpaidAmount),
      netBalance: fmtMoney(netBalance),
    };
  });

  rows.sort((a, b) => {
    const diff = Number(b.openInvoicesBalance) - Number(a.openInvoicesBalance);
    if (Math.abs(diff) > 0.0001) return diff;
    return a.name.localeCompare(b.name);
  });

  const totalsMap = new Map<
    string,
    {
      customerCount: number;
      customersWithBalance: number;
      invoiceCount: number;
      openInvoiceCount: number;
      totalInvoiced: Prisma.Decimal;
      creditNoteCount: number;
      totalCreditNotes: Prisma.Decimal;
      totalPaid: Prisma.Decimal;
      returnedChequeCount: number;
      returnedChequeAmount: Prisma.Decimal;
      openInvoicesBalance: Prisma.Decimal;
      overpaidAmount: Prisma.Decimal;
      netBalance: Prisma.Decimal;
    }
  >();

  for (const r of rows) {
    const invAmt = D(r.totalInvoiced);
    const cnAmt = D(r.totalCreditNotes);
    const paidAmt = D(r.totalPaid);
    const retChqAmt = D(r.returnedChequeAmount);
    const openBal = D(r.openInvoicesBalance);
    const overAmt = D(r.overpaidAmount);
    const netAmt = D(r.netBalance);
    const hasBal = openBal.gt(ZERO) || overAmt.gt(ZERO);

    const cur = totalsMap.get(r.currency);
    if (cur) {
      cur.customerCount += 1;
      if (hasBal) cur.customersWithBalance += 1;
      cur.invoiceCount += r.invoiceCount;
      cur.openInvoiceCount += r.openInvoiceCount;
      cur.totalInvoiced = cur.totalInvoiced.add(invAmt);
      cur.creditNoteCount += r.creditNoteCount;
      cur.totalCreditNotes = cur.totalCreditNotes.add(cnAmt);
      cur.totalPaid = cur.totalPaid.add(paidAmt);
      cur.returnedChequeCount += r.returnedChequeCount;
      cur.returnedChequeAmount = cur.returnedChequeAmount.add(retChqAmt);
      cur.openInvoicesBalance = cur.openInvoicesBalance.add(openBal);
      cur.overpaidAmount = cur.overpaidAmount.add(overAmt);
      cur.netBalance = cur.netBalance.add(netAmt);
    } else {
      totalsMap.set(r.currency, {
        customerCount: 1,
        customersWithBalance: hasBal ? 1 : 0,
        invoiceCount: r.invoiceCount,
        openInvoiceCount: r.openInvoiceCount,
        totalInvoiced: invAmt,
        creditNoteCount: r.creditNoteCount,
        totalCreditNotes: cnAmt,
        totalPaid: paidAmt,
        returnedChequeCount: r.returnedChequeCount,
        returnedChequeAmount: retChqAmt,
        openInvoicesBalance: openBal,
        overpaidAmount: overAmt,
        netBalance: netAmt,
      });
    }
  }

  const totalsByCurrency: CustomerBalanceCurrencyTotalResult[] = [...totalsMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, agg]) => ({
      currency,
      customerCount: agg.customerCount,
      customersWithBalance: agg.customersWithBalance,
      invoiceCount: agg.invoiceCount,
      openInvoiceCount: agg.openInvoiceCount,
      totalInvoiced: fmtMoney(agg.totalInvoiced),
      creditNoteCount: agg.creditNoteCount,
      totalCreditNotes: fmtMoney(agg.totalCreditNotes),
      totalPaid: fmtMoney(agg.totalPaid),
      returnedChequeCount: agg.returnedChequeCount,
      returnedChequeAmount: fmtMoney(agg.returnedChequeAmount),
      openInvoicesBalance: fmtMoney(agg.openInvoicesBalance),
      overpaidAmount: fmtMoney(agg.overpaidAmount),
      netBalance: fmtMoney(agg.netBalance),
    }));

  return { customers: rows, totalsByCurrency };
}

// ------------------------------------------------------------------ Customer Statement

export interface StatementCustomerInput {
  id: string;
  customerCode: string;
  name: string;
  phone: string | null;
  email: string | null;
  status: string;
  currency: string | null;
  creditLimit: DecimalInput;
}

export interface StatementInvoiceInput {
  id: string;
  invoiceNo: string;
  orderNo: string | null;
  invoiceDate: string; // YYYY-MM-DD
  currency: string;
  totalAmount: DecimalInput;
  paidAmount: DecimalInput;
  status: string;
  salesRepName: string | null;
  totalQty: DecimalInput;
  createdAt: string;
}

export interface StatementCreditNoteInput {
  id: string;
  creditNo: string;
  invoiceId: string;
  invoiceNo: string;
  creditDate: string; // YYYY-MM-DD
  reason: string;
  totalAmount: DecimalInput;
  totalQty: DecimalInput;
  createdAt: string;
}

export interface StatementPaymentInput {
  id: string;
  paymentNo: string;
  salesInvoiceId: string;
  invoiceNo: string;
  paymentDate: string; // YYYY-MM-DD
  amount: DecimalInput;
  currency: string;
  method: string;
  reference: string | null;
  bankName: string | null;
  bankBranch: string | null;
  chequeNo: string | null;
  chequeDate: string | null; // YYYY-MM-DD
  chequeStatus: string | null;
  notes: string | null;
  status: string; // posted | voided
  createdAt: string;
}

export type CustomerStatementEntryType = 'invoice' | 'credit_note' | 'payment' | 'returned_cheque';

export interface CustomerStatementEntry {
  id: string;
  type: CustomerStatementEntryType;
  date: string;
  particulars: string;
  note: string | null;
  qty: string | null;
  rcptNo: string | null;
  debit: string;
  credit: string;
  balance: string;
  invoiceNo: string | null;
}

export interface CustomerStatementOrderRow {
  invoiceId: string;
  date: string;
  orderNo: string | null;
  invoiceNo: string;
  salesRepName: string | null;
  status: string;
  total: string;
  creditNotes: string;
  paid: string;
  balance: string;
}

export interface CustomerStatementChequeRow {
  paymentId: string;
  date: string;
  paymentNo: string;
  invoiceNo: string;
  chequeNo: string | null;
  bankName: string | null;
  bankBranch: string | null;
  chequeDate: string | null;
  amount: string;
  status: string;
}

export interface CustomerStatementReturnChequeRow {
  paymentId: string;
  date: string;
  refNo: string;
  invoiceNo: string;
  customerName: string;
  chequeNo: string | null;
  bankName: string | null;
  bankBranch: string | null;
  amount: string;
  status: string;
}

export interface CustomerStatementResult {
  customer: {
    id: string;
    customerCode: string;
    name: string;
    phone: string | null;
    email: string | null;
    status: string;
    currency: string;
    creditLimit: string;
  };
  period: {
    from: string | null;
    to: string | null;
  };
  openingBalance: string;
  totalDebit: string;
  totalCredit: string;
  closingBalance: string;
  entries: CustomerStatementEntry[];
  orders: CustomerStatementOrderRow[];
  ordersTotalBalance: string;
  cheques: CustomerStatementChequeRow[];
  chequesTotalAmount: string;
  returnedCheques: CustomerStatementReturnChequeRow[];
  returnedChequesTotalAmount: string;
}

function formatPaymentMethodLabel(method: string): string {
  switch (method) {
    case 'cash':
      return 'Cash';
    case 'cheque':
      return 'Cheque';
    case 'bank_transfer':
      return 'Bank Transfer';
    case 'card':
      return 'Card';
    default:
      return 'Payment';
  }
}

/**
 * Builds a chronological Customer Statement with B/F opening balance, running
 * Debit/Credit/Balance ledger (invoices, sales returns/credit notes, payments,
 * and bounced cheque reversals), C/F closing balance, Order Details, Cheque
 * Details, and Return Cheque Details.
 */
export function buildCustomerStatement(
  customer: StatementCustomerInput,
  invoices: readonly StatementInvoiceInput[],
  creditNotes: readonly StatementCreditNoteInput[],
  payments: readonly StatementPaymentInput[],
  options: { from?: string | null; to?: string | null; defaultCurrency?: string } = {},
): CustomerStatementResult {
  const from = options.from?.trim() || null;
  const to = options.to?.trim() || null;
  const currency =
    customer.currency ||
    invoices[0]?.currency ||
    payments[0]?.currency ||
    options.defaultCurrency ||
    'LKR';

  interface RawLedgerEvent {
    id: string;
    type: CustomerStatementEntryType;
    sortOrder: number;
    date: string;
    createdAt: string;
    particulars: string;
    note: string | null;
    qty: Prisma.Decimal | null;
    rcptNo: string | null;
    debit: Prisma.Decimal;
    credit: Prisma.Decimal;
    invoiceNo: string | null;
  }

  const events: RawLedgerEvent[] = [];

  const postedAllByInvoice = new Map<string, Prisma.Decimal>();
  for (const p of payments) {
    if (p.status !== 'posted') continue;
    const amt = round4(D(p.amount));
    if (amt.lte(ZERO)) continue;
    const prev = postedAllByInvoice.get(p.salesInvoiceId);
    postedAllByInvoice.set(p.salesInvoiceId, prev ? prev.plus(amt) : amt);
  }

  for (const inv of invoices) {
    const amt = round4(D(inv.totalAmount));
    const qty = round4(D(inv.totalQty));
    events.push({
      id: `inv:${inv.id}`,
      type: 'invoice',
      sortOrder: 0,
      date: inv.invoiceDate,
      createdAt: inv.createdAt,
      particulars: `${inv.invoiceNo} Credit Invoice`,
      note: inv.orderNo ? `Order ${inv.orderNo}` : null,
      qty: qty.gt(ZERO) ? qty : null,
      rcptNo: null,
      debit: amt,
      credit: ZERO,
      invoiceNo: inv.invoiceNo,
    });

    // If an invoice has paidAmount recorded directly without matching sales_payments rows
    // (e.g. legacy/imported paid invoices), include the difference so Statement Closing Balance
    // reconciles exactly with Customer Receivable Balances.
    const recordedPaid = round4(D(inv.paidAmount));
    const postedPaid = round4(postedAllByInvoice.get(inv.id) ?? ZERO);
    if (recordedPaid.gt(postedPaid)) {
      const unlinkedPaid = round4(recordedPaid.minus(postedPaid));
      events.push({
        id: `unlinked-pay:${inv.id}`,
        type: 'payment',
        sortOrder: 2,
        date: inv.invoiceDate,
        createdAt: inv.createdAt,
        particulars: `${inv.invoiceNo} Recorded Payment`,
        note: 'Prior / direct invoice payment',
        qty: null,
        rcptNo: null,
        debit: ZERO,
        credit: unlinkedPaid,
        invoiceNo: inv.invoiceNo,
      });
    }
  }

  for (const cn of creditNotes) {
    const amt = round4(D(cn.totalAmount));
    const qty = round4(D(cn.totalQty));
    events.push({
      id: `cn:${cn.id}`,
      type: 'credit_note',
      sortOrder: 1,
      date: cn.creditDate,
      createdAt: cn.createdAt,
      particulars: `${cn.creditNo} Sales Return (${cn.invoiceNo})`,
      note: cn.reason || null,
      qty: qty.gt(ZERO) ? qty.neg() : null,
      rcptNo: null,
      debit: ZERO,
      credit: amt,
      invoiceNo: cn.invoiceNo,
    });
  }

  for (const p of payments) {
    if (p.status !== 'posted') continue;
    const amt = round4(D(p.amount));
    if (amt.lte(ZERO)) continue;

    const methodLabel = formatPaymentMethodLabel(p.method);
    const noteParts: string[] = [];
    if (p.method === 'cheque' && p.chequeNo) noteParts.push(`Chq #${p.chequeNo}`);
    if (p.bankName) noteParts.push(p.bankBranch ? `${p.bankName} (${p.bankBranch})` : p.bankName);
    if (p.reference) noteParts.push(p.reference);
    if (p.notes) noteParts.push(p.notes);

    events.push({
      id: `pay:${p.id}`,
      type: 'payment',
      sortOrder: 2,
      date: p.paymentDate,
      createdAt: p.createdAt,
      particulars: `${p.invoiceNo} ${methodLabel} Payment`,
      note: noteParts.length > 0 ? noteParts.join(' · ') : null,
      qty: null,
      rcptNo: p.paymentNo,
      debit: ZERO,
      credit: amt,
      invoiceNo: p.invoiceNo,
    });

    if (p.method === 'cheque' && p.chequeStatus === 'bounced') {
      const returnDate = p.chequeDate && p.chequeDate >= p.paymentDate ? p.chequeDate : p.paymentDate;
      const chqLabel = p.chequeNo ? `Rtn-${p.chequeNo}` : `Rtn-${p.paymentNo}`;
      events.push({
        id: `rtn:${p.id}`,
        type: 'returned_cheque',
        sortOrder: 3,
        date: returnDate,
        createdAt: p.createdAt,
        particulars: `${chqLabel} Returned Cheque (${p.invoiceNo})`,
        note: p.bankName ? (p.bankBranch ? `${p.bankName} / ${p.bankBranch}` : p.bankName) : p.notes,
        qty: null,
        rcptNo: p.paymentNo,
        debit: amt,
        credit: ZERO,
        invoiceNo: p.invoiceNo,
      });
    }
  }

  events.sort((a, b) => {
    const dateCmp = a.date.localeCompare(b.date);
    if (dateCmp !== 0) return dateCmp;
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    const createdCmp = a.createdAt.localeCompare(b.createdAt);
    if (createdCmp !== 0) return createdCmp;
    return a.id.localeCompare(b.id);
  });

  let openingBalance = ZERO;
  const periodEvents: RawLedgerEvent[] = [];

  for (const ev of events) {
    if (from && ev.date < from) {
      openingBalance = openingBalance.plus(ev.debit).minus(ev.credit);
    } else if (!to || ev.date <= to) {
      periodEvents.push(ev);
    }
  }

  openingBalance = round4(openingBalance);
  let running = openingBalance;
  let totalDebit = ZERO;
  let totalCredit = ZERO;

  const entries: CustomerStatementEntry[] = periodEvents.map((ev) => {
    running = round4(running.plus(ev.debit).minus(ev.credit));
    totalDebit = round4(totalDebit.plus(ev.debit));
    totalCredit = round4(totalCredit.plus(ev.credit));
    return {
      id: ev.id,
      type: ev.type,
      date: ev.date,
      particulars: ev.particulars,
      note: ev.note,
      qty: ev.qty !== null ? fmtQty(ev.qty) : null,
      rcptNo: ev.rcptNo,
      debit: fmtMoney(ev.debit),
      credit: fmtMoney(ev.credit),
      balance: fmtMoney(running),
      invoiceNo: ev.invoiceNo,
    };
  });

  const closingBalance = round4(running);

  // Order Details (invoices in range)
  const paidByInvoice = new Map<string, { sum: Prisma.Decimal; count: number }>();
  const bouncedByInvoice = new Map<string, Prisma.Decimal>();
  for (const p of payments) {
    if (p.status !== 'posted') continue;
    if (to && p.paymentDate > to) continue;
    const amt = round4(D(p.amount));
    if (amt.lte(ZERO)) continue;
    if (p.method === 'cheque' && p.chequeStatus === 'bounced') {
      const prevB = bouncedByInvoice.get(p.salesInvoiceId);
      bouncedByInvoice.set(p.salesInvoiceId, prevB ? prevB.plus(amt) : amt);
      continue;
    }
    const cur = paidByInvoice.get(p.salesInvoiceId);
    if (cur) {
      cur.sum = cur.sum.plus(amt);
      cur.count += 1;
    } else {
      paidByInvoice.set(p.salesInvoiceId, { sum: amt, count: 1 });
    }
  }

  const creditByInvoice = new Map<string, Prisma.Decimal>();
  for (const cn of creditNotes) {
    if (to && cn.creditDate > to) continue;
    const amt = round4(D(cn.totalAmount));
    const prev = creditByInvoice.get(cn.invoiceId);
    creditByInvoice.set(cn.invoiceId, prev ? prev.plus(amt) : amt);
  }

  const inRange = (date: string) => (!from || date >= from) && (!to || date <= to);

  let ordersTotalBalance = ZERO;
  const orders: CustomerStatementOrderRow[] = [...invoices]
    .filter((inv) => inRange(inv.invoiceDate))
    .sort((a, b) => a.invoiceDate.localeCompare(b.invoiceDate) || a.invoiceNo.localeCompare(b.invoiceNo))
    .map((inv) => {
      const total = round4(D(inv.totalAmount));
      const cnAmt = round4(creditByInvoice.get(inv.id) ?? ZERO);
      const postedInfo = paidByInvoice.get(inv.id);
      const bouncedAmt = round4(bouncedByInvoice.get(inv.id) ?? ZERO);
      const recordedNetPaid = round4(Prisma.Decimal.max(ZERO, D(inv.paidAmount).minus(bouncedAmt)));
      const paid = postedInfo
        ? round4(!to && recordedNetPaid.gt(postedInfo.sum) ? recordedNetPaid : postedInfo.sum)
        : !to
          ? recordedNetPaid
          : ZERO;
      const balance = round4(total.minus(cnAmt).minus(paid));
      ordersTotalBalance = round4(ordersTotalBalance.plus(balance));
      return {
        invoiceId: inv.id,
        date: inv.invoiceDate,
        orderNo: inv.orderNo,
        invoiceNo: inv.invoiceNo,
        salesRepName: inv.salesRepName,
        status: inv.status,
        total: fmtMoney(total),
        creditNotes: fmtMoney(cnAmt),
        paid: fmtMoney(paid),
        balance: fmtMoney(balance),
      };
    });

  // Cheque Details (posted cheque payments in range)
  let chequesTotalAmount = ZERO;
  const cheques: CustomerStatementChequeRow[] = [...payments]
    .filter((p) => p.status === 'posted' && p.method === 'cheque' && inRange(p.paymentDate))
    .sort((a, b) => a.paymentDate.localeCompare(b.paymentDate) || a.paymentNo.localeCompare(b.paymentNo))
    .map((p) => {
      const amt = round4(D(p.amount));
      chequesTotalAmount = round4(chequesTotalAmount.plus(amt));
      return {
        paymentId: p.id,
        date: p.paymentDate,
        paymentNo: p.paymentNo,
        invoiceNo: p.invoiceNo,
        chequeNo: p.chequeNo,
        bankName: p.bankName,
        bankBranch: p.bankBranch,
        chequeDate: p.chequeDate,
        amount: fmtMoney(amt),
        status: p.chequeStatus ?? 'pending',
      };
    });

  // Return Cheque Details (bounced cheques in range)
  let returnedChequesTotalAmount = ZERO;
  const returnedCheques: CustomerStatementReturnChequeRow[] = [...payments]
    .filter((p) => p.method === 'cheque' && p.chequeStatus === 'bounced')
    .filter((p) => {
      const returnDate = p.chequeDate && p.chequeDate >= p.paymentDate ? p.chequeDate : p.paymentDate;
      return inRange(returnDate);
    })
    .sort((a, b) => (a.chequeDate ?? a.paymentDate).localeCompare(b.chequeDate ?? b.paymentDate) || a.paymentNo.localeCompare(b.paymentNo))
    .map((p) => {
      const amt = round4(D(p.amount));
      returnedChequesTotalAmount = round4(returnedChequesTotalAmount.plus(amt));
      const returnDate = p.chequeDate && p.chequeDate >= p.paymentDate ? p.chequeDate : p.paymentDate;
      return {
        paymentId: p.id,
        date: returnDate,
        refNo: p.paymentNo,
        invoiceNo: p.invoiceNo,
        customerName: customer.name,
        chequeNo: p.chequeNo,
        bankName: p.bankName,
        bankBranch: p.bankBranch,
        amount: fmtMoney(amt),
        status: p.chequeStatus ?? 'bounced',
      };
    });

  return {
    customer: {
      id: customer.id,
      customerCode: customer.customerCode,
      name: customer.name,
      phone: customer.phone,
      email: customer.email,
      status: customer.status,
      currency,
      creditLimit: fmtMoney(customer.creditLimit),
    },
    period: { from, to },
    openingBalance: fmtMoney(openingBalance),
    totalDebit: fmtMoney(totalDebit),
    totalCredit: fmtMoney(totalCredit),
    closingBalance: fmtMoney(closingBalance),
    entries,
    orders,
    ordersTotalBalance: fmtMoney(ordersTotalBalance),
    cheques,
    chequesTotalAmount: fmtMoney(chequesTotalAmount),
    returnedCheques,
    returnedChequesTotalAmount: fmtMoney(returnedChequesTotalAmount),
  };
}
