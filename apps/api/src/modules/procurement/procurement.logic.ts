import { Prisma } from '../../generated/prisma/client';
import type { MatchStatus } from './procurement.shared';

export type DecimalInput = string | number | Prisma.Decimal;

/** Pure Procurement domain calculations (no database), unit tested in procurement.logic.spec.ts. */

export const D = (v: DecimalInput): Prisma.Decimal =>
  v instanceof Prisma.Decimal ? v : new Prisma.Decimal(v);

export const ZERO = new Prisma.Decimal(0);
export const HUNDRED = new Prisma.Decimal(100);

export const fmtQty = (v: DecimalInput): string => D(v).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP).toFixed(4);
export const fmtMoney = (v: DecimalInput): string => D(v).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP).toFixed(4);
export const fmtRate = (v: DecimalInput): string => D(v).toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP).toFixed(6);
export const fmtPercent = (v: DecimalInput): string => D(v).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2);

// ------------------------------------------------------------------ Line & document totals

export interface LineCalcInput {
  qty: DecimalInput;
  unitCost: DecimalInput;
  /** Tax rate expressed as a percentage, e.g. 18 for 18%. Defaults to 0. */
  taxRate?: DecimalInput;
}

export interface LineCalcResult {
  qty: Prisma.Decimal;
  unitCost: Prisma.Decimal;
  taxRate: Prisma.Decimal;
  subtotal: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
  lineTotal: Prisma.Decimal;
}

export interface DocumentTotalsResult {
  subtotal: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
  totalAmount: Prisma.Decimal;
  lines: LineCalcResult[];
}

/**
 * Computes line subtotal, tax amount, and line total with exact Prisma.Decimal arithmetic (4dp, half-up).
 */
export function computeLineAmounts(input: LineCalcInput): LineCalcResult {
  const qty = D(input.qty);
  const unitCost = D(input.unitCost);
  const taxRate = input.taxRate !== undefined ? D(input.taxRate) : ZERO;

  if (qty.lte(0)) throw new Error('Line quantity must be positive');
  if (unitCost.lt(0)) throw new Error('Line unit cost cannot be negative');
  if (taxRate.lt(0) || taxRate.gt(HUNDRED)) throw new Error('Tax rate must be between 0 and 100');

  const subtotal = qty.mul(unitCost).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
  const taxAmount = subtotal.mul(taxRate).div(HUNDRED).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
  const lineTotal = subtotal.plus(taxAmount).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);

  return {
    qty: qty.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP),
    unitCost: unitCost.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP),
    taxRate: taxRate.toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP),
    subtotal,
    taxAmount,
    lineTotal,
  };
}

/**
 * Computes line amounts and aggregate document subtotal, taxAmount, and totalAmount.
 */
export function computeDocumentTotals(inputs: readonly LineCalcInput[]): DocumentTotalsResult {
  let subtotal = ZERO;
  let taxAmount = ZERO;
  let totalAmount = ZERO;
  const lines: LineCalcResult[] = [];

  for (const input of inputs) {
    const calc = computeLineAmounts(input);
    lines.push(calc);
    subtotal = subtotal.plus(calc.subtotal);
    taxAmount = taxAmount.plus(calc.taxAmount);
    totalAmount = totalAmount.plus(calc.lineTotal);
  }

  return {
    subtotal: subtotal.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP),
    taxAmount: taxAmount.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP),
    totalAmount: totalAmount.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP),
    lines,
  };
}

/** Computes total estimated value for purchase requisition lines (qty * estimatedUnitCost). */
export function computeRequisitionTotal(
  lines: readonly { qty: DecimalInput; estimatedUnitCost?: DecimalInput }[],
): Prisma.Decimal {
  let total = ZERO;
  for (const l of lines) {
    const qty = D(l.qty);
    const cost = l.estimatedUnitCost !== undefined ? D(l.estimatedUnitCost) : ZERO;
    if (qty.lte(0)) throw new Error('Requisition quantity must be positive');
    if (cost.lt(0)) throw new Error('Estimated unit cost cannot be negative');
    total = total.plus(qty.mul(cost).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP));
  }
  return total.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
}

// ------------------------------------------------------------------ Quotation comparison & ranking

export interface QuotationRankInput {
  id: string;
  supplierId: string;
  supplierName?: string;
  quoteRef?: string | null;
  currency: string;
  totalAmount: DecimalInput;
  leadTimeDays: number | null;
  validUntil?: string | null;
  isSelected?: boolean;
}

export interface RankedQuotation {
  rank: number;
  id: string;
  supplierId: string;
  supplierName?: string;
  quoteRef?: string | null;
  currency: string;
  totalAmount: string;
  leadTimeDays: number | null;
  validUntil?: string | null;
  isSelected: boolean;
  isLowestTotal: boolean;
  isFastestDelivery: boolean;
  varianceFromLowestAmount: string;
  varianceFromLowestPercent: string;
}

export interface QuotationComparisonResult {
  count: number;
  lowestTotalQuotationId: string | null;
  fastestDeliveryQuotationId: string | null;
  ranked: RankedQuotation[];
}

/**
 * Ranks supplier quotations by lowest total amount ascending, breaking ties by shortest lead time ascending
 * (null lead time sorts last) and finally by quotation id ascending.
 */
export function rankQuotations(quotations: readonly QuotationRankInput[]): QuotationComparisonResult {
  if (quotations.length === 0) {
    return { count: 0, lowestTotalQuotationId: null, fastestDeliveryQuotationId: null, ranked: [] };
  }

  const sorted = [...quotations].sort((a, b) => {
    const amtCmp = D(a.totalAmount).comparedTo(D(b.totalAmount));
    if (amtCmp !== 0) return amtCmp;
    const leadA = a.leadTimeDays ?? Number.MAX_SAFE_INTEGER;
    const leadB = b.leadTimeDays ?? Number.MAX_SAFE_INTEGER;
    if (leadA !== leadB) return leadA - leadB;
    return a.id.localeCompare(b.id);
  });

  const lowestAmt = D(sorted[0]!.totalAmount);
  const withLead = sorted.filter((q) => q.leadTimeDays !== null);
  let fastestLead: number | null = null;
  let fastestId: string | null = null;
  if (withLead.length > 0) {
    const byLead = [...withLead].sort((a, b) => {
      const leadDiff = (a.leadTimeDays ?? Number.MAX_SAFE_INTEGER) - (b.leadTimeDays ?? Number.MAX_SAFE_INTEGER);
      if (leadDiff !== 0) return leadDiff;
      const amtCmp = D(a.totalAmount).comparedTo(D(b.totalAmount));
      if (amtCmp !== 0) return amtCmp;
      return a.id.localeCompare(b.id);
    });
    fastestLead = byLead[0]!.leadTimeDays;
    fastestId = byLead[0]!.id;
  }

  const ranked: RankedQuotation[] = sorted.map((q, idx) => {
    const amt = D(q.totalAmount);
    const diff = amt.minus(lowestAmt);
    const pct = lowestAmt.gt(0) ? diff.div(lowestAmt).mul(HUNDRED) : diff.eq(0) ? ZERO : HUNDRED;
    return {
      rank: idx + 1,
      id: q.id,
      supplierId: q.supplierId,
      supplierName: q.supplierName,
      quoteRef: q.quoteRef ?? null,
      currency: q.currency,
      totalAmount: fmtMoney(amt),
      leadTimeDays: q.leadTimeDays,
      validUntil: q.validUntil ?? null,
      isSelected: Boolean(q.isSelected),
      isLowestTotal: amt.eq(lowestAmt),
      isFastestDelivery: fastestLead !== null && q.leadTimeDays === fastestLead,
      varianceFromLowestAmount: fmtMoney(diff),
      varianceFromLowestPercent: fmtPercent(pct),
    };
  });

  return {
    count: ranked.length,
    lowestTotalQuotationId: sorted[0]!.id,
    fastestDeliveryQuotationId: fastestId,
    ranked,
  };
}

// ------------------------------------------------------------------ Three-Way Match Engine

export interface ThreeWayMatchLineInput {
  purchaseOrderLineId: string | null;
  variantId?: string | null;
  description: string;
  invoicedQty: DecimalInput;
  invoicedUnitCost: DecimalInput;
  poOrderedQty: DecimalInput | null;
  poUnitCost: DecimalInput | null;
  /** Quantity received on the linked GRN line, or cumulative PO line received qty if no specific GRN was linked. */
  grnReceivedQty: DecimalInput | null;
  /** Quantity already invoiced on previously approved supplier invoices against the same PO line. */
  previouslyInvoicedQty?: DecimalInput;
}

export interface ThreeWayMatchInput {
  tolerancePercent: DecimalInput;
  lines: readonly ThreeWayMatchLineInput[];
}

export type LineMatchStatus = 'matched' | 'variance_warning' | 'mismatch';

export interface ThreeWayMatchLineDetail {
  purchaseOrderLineId: string | null;
  variantId: string | null;
  description: string;
  status: LineMatchStatus;
  reasons: string[];
  poOrderedQty: string | null;
  grnReceivedQty: string | null;
  previouslyInvoicedQty: string;
  invoicedQty: string;
  qtyVariance: string | null;
  qtyVariancePercent: string | null;
  poUnitCost: string | null;
  invoicedUnitCost: string;
  priceVariance: string | null;
  priceVariancePercent: string | null;
}

export interface ThreeWayMatchResult {
  status: Exclude<MatchStatus, 'not_applicable'>;
  details: {
    tolerancePercent: string;
    summary: {
      totalLines: number;
      matchedLines: number;
      warningLines: number;
      mismatchLines: number;
    };
    lines: ThreeWayMatchLineDetail[];
  };
}

function classifyVariance(variancePct: Prisma.Decimal, tolerancePct: Prisma.Decimal): LineMatchStatus {
  if (variancePct.eq(0)) return 'matched';
  if (variancePct.lte(tolerancePct)) return 'variance_warning';
  return 'mismatch';
}

function worstStatus(a: LineMatchStatus, b: LineMatchStatus): LineMatchStatus {
  if (a === 'mismatch' || b === 'mismatch') return 'mismatch';
  if (a === 'variance_warning' || b === 'variance_warning') return 'variance_warning';
  return 'matched';
}

function calcPercentVariance(actual: Prisma.Decimal, reference: Prisma.Decimal): Prisma.Decimal {
  const diff = actual.minus(reference).abs();
  if (diff.eq(0)) return ZERO;
  if (reference.eq(0)) return HUNDRED;
  return diff.div(reference).mul(HUNDRED).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
}

/**
 * Evaluates 3-way match across PO (ordered qty & unit cost), GRN (received qty), and Supplier Invoice
 * (invoiced qty & unit cost) against the configured percentage tolerance.
 *
 * Rules:
 * - Unmatched invoice line (no PO line reference) -> `mismatch` (UNMATCHED_PO_LINE).
 * - Quantity check against GRN received qty:
 *   - `invoicedQty == grnReceivedQty` -> `matched`.
 *   - `0 < |invoicedQty - grnReceivedQty| / grnReceivedQty * 100 <= tolerance` -> `variance_warning`.
 *   - Exceeds tolerance (or `grnReceivedQty == 0` when `invoicedQty > 0`) -> `mismatch`.
 * - Cumulative quantity check against PO ordered qty:
 *   - If `previouslyInvoicedQty + invoicedQty > poOrderedQty`, checks excess percentage against `poOrderedQty`.
 * - Unit cost check against PO unit cost:
 *   - `invoicedUnitCost == poUnitCost` -> `matched`.
 *   - `0 < |invoicedUnitCost - poUnitCost| / poUnitCost * 100 <= tolerance` -> `variance_warning`.
 *   - Exceeds tolerance -> `mismatch`.
 */
export function evaluateThreeWayMatch(input: ThreeWayMatchInput): ThreeWayMatchResult {
  const tolerance = D(input.tolerancePercent);
  if (tolerance.lt(0)) throw new Error('Tolerance percent cannot be negative');

  const lineDetails: ThreeWayMatchLineDetail[] = [];
  let overall: LineMatchStatus = 'matched';
  let matchedLines = 0;
  let warningLines = 0;
  let mismatchLines = 0;

  for (const line of input.lines) {
    const invQty = D(line.invoicedQty);
    const invCost = D(line.invoicedUnitCost);
    const prevInvoiced = line.previouslyInvoicedQty !== undefined ? D(line.previouslyInvoicedQty) : ZERO;
    const reasons: string[] = [];

    if (!line.purchaseOrderLineId || line.poOrderedQty === null || line.poUnitCost === null) {
      reasons.push('UNMATCHED_PO_LINE');
      overall = 'mismatch';
      mismatchLines++;
      lineDetails.push({
        purchaseOrderLineId: line.purchaseOrderLineId,
        variantId: line.variantId ?? null,
        description: line.description,
        status: 'mismatch',
        reasons,
        poOrderedQty: null,
        grnReceivedQty: line.grnReceivedQty !== null ? fmtQty(line.grnReceivedQty) : null,
        previouslyInvoicedQty: fmtQty(prevInvoiced),
        invoicedQty: fmtQty(invQty),
        qtyVariance: null,
        qtyVariancePercent: null,
        poUnitCost: null,
        invoicedUnitCost: fmtMoney(invCost),
        priceVariance: null,
        priceVariancePercent: null,
      });
      continue;
    }

    const poQty = D(line.poOrderedQty);
    const poCost = D(line.poUnitCost);
    const grnQty = line.grnReceivedQty !== null ? D(line.grnReceivedQty) : ZERO;

    let lineStatus: LineMatchStatus = 'matched';

    // 1. Price variance vs PO unit cost
    const priceDiff = invCost.minus(poCost);
    const pricePct = calcPercentVariance(invCost, poCost);
    const priceStatus = classifyVariance(pricePct, tolerance);
    if (priceStatus === 'variance_warning') reasons.push('PRICE_VARIANCE_WARNING');
    if (priceStatus === 'mismatch') reasons.push('PRICE_MISMATCH');
    lineStatus = worstStatus(lineStatus, priceStatus);

    // 2. Quantity variance vs GRN received qty
    const qtyDiff = invQty.minus(grnQty);
    const qtyPct = calcPercentVariance(invQty, grnQty);
    const qtyStatus = classifyVariance(qtyPct, tolerance);
    if (qtyStatus === 'variance_warning') reasons.push('QTY_VARIANCE_WARNING');
    if (qtyStatus === 'mismatch') reasons.push(grnQty.eq(0) ? 'NOT_RECEIVED' : 'QTY_MISMATCH');
    lineStatus = worstStatus(lineStatus, qtyStatus);

    // 3. Cumulative invoiced qty vs PO ordered qty (flag if over-invoicing PO)
    const cumulativeInvoiced = prevInvoiced.plus(invQty);
    if (cumulativeInvoiced.gt(poQty)) {
      const overPct = calcPercentVariance(cumulativeInvoiced, poQty);
      const overStatus = classifyVariance(overPct, tolerance);
      if (overStatus === 'variance_warning') reasons.push('OVER_PO_QTY_WARNING');
      if (overStatus === 'mismatch') reasons.push('OVER_PO_QTY_MISMATCH');
      lineStatus = worstStatus(lineStatus, overStatus);
    }

    if (lineStatus === 'matched') matchedLines++;
    else if (lineStatus === 'variance_warning') warningLines++;
    else mismatchLines++;

    overall = worstStatus(overall, lineStatus);

    lineDetails.push({
      purchaseOrderLineId: line.purchaseOrderLineId,
      variantId: line.variantId ?? null,
      description: line.description,
      status: lineStatus,
      reasons,
      poOrderedQty: fmtQty(poQty),
      grnReceivedQty: fmtQty(grnQty),
      previouslyInvoicedQty: fmtQty(prevInvoiced),
      invoicedQty: fmtQty(invQty),
      qtyVariance: fmtQty(qtyDiff),
      qtyVariancePercent: fmtPercent(qtyPct),
      poUnitCost: fmtMoney(poCost),
      invoicedUnitCost: fmtMoney(invCost),
      priceVariance: fmtMoney(priceDiff),
      priceVariancePercent: fmtPercent(pricePct),
    });
  }

  return {
    status: overall,
    details: {
      tolerancePercent: fmtPercent(tolerance),
      summary: {
        totalLines: lineDetails.length,
        matchedLines,
        warningLines,
        mismatchLines,
      },
      lines: lineDetails,
    },
  };
}

// ------------------------------------------------------------------ PO receive status derivation

export interface PoLineReceiveState {
  qtyOrdered: DecimalInput;
  qtyReceived: DecimalInput;
}

/**
 * Derives Purchase Order receive status from its lines:
 * - All lines have qtyReceived >= qtyOrdered -> `received`
 * - At least one line has qtyReceived > 0 -> `partially_received`
 * - No lines have received anything -> `approved`
 */
export function derivePoReceiveStatus(
  lines: readonly PoLineReceiveState[],
): 'approved' | 'partially_received' | 'received' {
  if (lines.length === 0) return 'approved';
  let anyReceived = false;
  let allReceived = true;

  for (const line of lines) {
    const ordered = D(line.qtyOrdered);
    const received = D(line.qtyReceived);
    if (received.gt(0)) anyReceived = true;
    if (received.lt(ordered)) allReceived = false;
  }

  if (allReceived) return 'received';
  if (anyReceived) return 'partially_received';
  return 'approved';
}

/** Returns remaining receivable quantity on a PO line (clamped at 0). */
export function computeRemainingReceivable(
  qtyOrdered: DecimalInput,
  qtyReceived: DecimalInput,
): Prisma.Decimal {
  const diff = D(qtyOrdered).minus(D(qtyReceived));
  return diff.gt(0) ? diff.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP) : ZERO;
}

// ------------------------------------------------------------------ Supplier balances summary

export interface SupplierBalanceSupplierInput {
  id: string;
  supplierNo: string;
  name: string;
  currency: string;
  status: string;
  openingBalance: DecimalInput;
  openingBalanceDate: string | null;
}

export interface SupplierBalanceInvoiceInput {
  supplierId: string;
  currency: string;
  totalAmount: DecimalInput;
  paidAmount: DecimalInput;
}

export interface SupplierBalanceRow {
  supplierId: string;
  supplierNo: string;
  name: string;
  currency: string;
  status: string;
  openingBalance: string;
  openingBalanceDate: string | null;
  openInvoiceCount: number;
  openInvoicesBalance: string;
  totalBalance: string;
}

export interface SupplierBalanceCurrencyTotal {
  currency: string;
  supplierCount: number;
  openInvoiceCount: number;
  openingBalance: string;
  openInvoicesBalance: string;
  totalBalance: string;
}

export interface SupplierBalancesSummary {
  suppliers: SupplierBalanceRow[];
  totalsByCurrency: SupplierBalanceCurrencyTotal[];
}

/**
 * Computes each supplier's opening balance, outstanding open invoice balance,
 * total payable balance (openingBalance + openInvoicesBalance), and grand totals grouped by currency.
 */
export function computeSupplierBalances(
  suppliers: readonly SupplierBalanceSupplierInput[],
  openInvoices: readonly SupplierBalanceInvoiceInput[],
): SupplierBalancesSummary {
  const invAgg = new Map<string, { count: number; balance: Prisma.Decimal }>();
  for (const inv of openInvoices) {
    const raw = D(inv.totalAmount).minus(D(inv.paidAmount));
    const due = raw.gt(ZERO) ? raw : ZERO;
    const prev = invAgg.get(inv.supplierId);
    if (prev) {
      prev.count += 1;
      prev.balance = prev.balance.plus(due);
    } else {
      invAgg.set(inv.supplierId, { count: 1, balance: due });
    }
  }

  const currencyAgg = new Map<
    string,
    {
      supplierCount: number;
      openInvoiceCount: number;
      openingBalance: Prisma.Decimal;
      openInvoicesBalance: Prisma.Decimal;
      totalBalance: Prisma.Decimal;
    }
  >();

  const rows: SupplierBalanceRow[] = suppliers.map((s) => {
    const opening = D(s.openingBalance).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
    const agg = invAgg.get(s.id);
    const openInvoiceCount = agg?.count ?? 0;
    const openInvoicesBalance = (agg?.balance ?? ZERO).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
    const totalBalance = opening.plus(openInvoicesBalance).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);

    const cur = currencyAgg.get(s.currency);
    if (cur) {
      cur.supplierCount += 1;
      cur.openInvoiceCount += openInvoiceCount;
      cur.openingBalance = cur.openingBalance.plus(opening);
      cur.openInvoicesBalance = cur.openInvoicesBalance.plus(openInvoicesBalance);
      cur.totalBalance = cur.totalBalance.plus(totalBalance);
    } else {
      currencyAgg.set(s.currency, {
        supplierCount: 1,
        openInvoiceCount,
        openingBalance: opening,
        openInvoicesBalance,
        totalBalance,
      });
    }

    return {
      supplierId: s.id,
      supplierNo: s.supplierNo,
      name: s.name,
      currency: s.currency,
      status: s.status,
      openingBalance: fmtMoney(opening),
      openingBalanceDate: s.openingBalanceDate,
      openInvoiceCount,
      openInvoicesBalance: fmtMoney(openInvoicesBalance),
      totalBalance: fmtMoney(totalBalance),
    };
  });

  const totalsByCurrency: SupplierBalanceCurrencyTotal[] = [...currencyAgg.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, agg]) => ({
      currency,
      supplierCount: agg.supplierCount,
      openInvoiceCount: agg.openInvoiceCount,
      openingBalance: fmtMoney(agg.openingBalance),
      openInvoicesBalance: fmtMoney(agg.openInvoicesBalance),
      totalBalance: fmtMoney(agg.totalBalance),
    }));

  return { suppliers: rows, totalsByCurrency };
}
