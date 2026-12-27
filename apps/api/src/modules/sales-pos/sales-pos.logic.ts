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
  totalPaid: string;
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
  totalPaid: string;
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
 * Deducts `totalPaid` from `totalInvoiced` at the customer level so overpayments
 * on one invoice offset open balances on other invoices for the same customer:
 *   netBalance = totalInvoiced - totalPaid
 *   openInvoicesBalance (receivable balance) = max(0, netBalance)
 *   overpaidAmount = max(0, -netBalance)
 */
export function computeCustomerBalances(
  customers: readonly CustomerBalanceCustomerInput[],
  invoices: readonly CustomerBalanceInvoiceInput[],
  payments: readonly CustomerBalancePaymentInput[],
  defaultCurrency = 'LKR',
): { customers: CustomerBalanceRowResult[]; totalsByCurrency: CustomerBalanceCurrencyTotalResult[] } {
  const postedPaymentsByInvoice = new Map<string, Prisma.Decimal>();
  for (const p of payments) {
    const amt = D(p.amount);
    if (amt.lte(ZERO)) continue;
    const prev = postedPaymentsByInvoice.get(p.salesInvoiceId);
    postedPaymentsByInvoice.set(p.salesInvoiceId, prev ? prev.add(amt) : amt);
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
    const remaining = total.sub(effectivePaid);
    const isOpen = (inv.status === 'issued' || inv.status === 'partially_paid') && remaining.gt(ZERO);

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
    const currency = c.currency || agg?.currency || defaultCurrency;
    const totalInvoiced = round4(agg?.totalInvoiced ?? ZERO);
    const totalPaid = round4(agg?.totalPaid ?? ZERO);
    const netBalance = round4(totalInvoiced.sub(totalPaid));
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
      totalPaid: fmtMoney(totalPaid),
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
      totalPaid: Prisma.Decimal;
      openInvoicesBalance: Prisma.Decimal;
      overpaidAmount: Prisma.Decimal;
      netBalance: Prisma.Decimal;
    }
  >();

  for (const r of rows) {
    const invAmt = D(r.totalInvoiced);
    const paidAmt = D(r.totalPaid);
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
      cur.totalPaid = cur.totalPaid.add(paidAmt);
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
        totalPaid: paidAmt,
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
      totalPaid: fmtMoney(agg.totalPaid),
      openInvoicesBalance: fmtMoney(agg.openInvoicesBalance),
      overpaidAmount: fmtMoney(agg.overpaidAmount),
      netBalance: fmtMoney(agg.netBalance),
    }));

  return { customers: rows, totalsByCurrency };
}
