import { Prisma } from '../../generated/prisma/client';

export type DecimalInput = string | number | Prisma.Decimal;

/** Pure Inventory & Warehouse domain calculations (no database), unit tested in inventory.logic.spec.ts. */

export const D = (v: DecimalInput): Prisma.Decimal => new Prisma.Decimal(v);
export const ZERO = new Prisma.Decimal(0);

export const fmtQty = (v: DecimalInput, decimals = 4): string => new Prisma.Decimal(v).toFixed(decimals);
export const fmtCost = (v: DecimalInput): string => new Prisma.Decimal(v).toFixed(4);
export const fmtMoney = (v: DecimalInput): string => new Prisma.Decimal(v).toFixed(2);

/**
 * Weighted-average unit cost on receipt:
 *   newAvg = (oldQty * oldAvg + inQty * inUnitCost) / (oldQty + inQty)
 *
 * Edge cases:
 * - If oldQty <= 0 (empty or previously negative stock), the incoming batch establishes the new average cost.
 * - Rounded to 4 decimal places (NUMERIC(19,4)) with half-up rounding.
 */
export function weightedAverageCost(
  oldQtyInput: DecimalInput,
  oldAvgCostInput: DecimalInput,
  inQtyInput: DecimalInput,
  inUnitCostInput: DecimalInput,
): Prisma.Decimal {
  const oldQty = D(oldQtyInput);
  const oldAvg = D(oldAvgCostInput);
  const inQty = D(inQtyInput);
  const inCost = D(inUnitCostInput);

  if (inQty.lte(0)) {
    throw new Error('Incoming quantity must be positive');
  }
  if (inCost.lt(0)) {
    throw new Error('Incoming unit cost cannot be negative');
  }
  if (oldQty.lte(0)) {
    return inCost.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
  }
  const totalQty = oldQty.plus(inQty);
  const totalValue = oldQty.mul(oldAvg).plus(inQty.mul(inCost));
  return totalValue.div(totalQty).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
}

/**
 * Validates that a quantity does not have more fractional digits than the unit allows (0..4).
 * Uses exact Decimal comparison so trailing zeros (e.g. "2.0000" for decimals=0) are accepted.
 */
export function validateUnitDecimals(qtyInput: DecimalInput, decimals: number): boolean {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 4) return false;
  const qty = D(qtyInput);
  if (!qty.isFinite()) return false;
  return qty.eq(qty.toDecimalPlaces(decimals, Prisma.Decimal.ROUND_HALF_UP));
}

/** Rounds a quantity to the unit's allowed decimal precision (half-up). */
export function roundToUnitDecimals(qtyInput: DecimalInput, decimals: number): Prisma.Decimal {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 4) {
    throw new Error('Unit decimals must be an integer between 0 and 4');
  }
  return D(qtyInput).toDecimalPlaces(decimals, Prisma.Decimal.ROUND_HALF_UP);
}

/**
 * Converts a quantity from `fromUnit` to `toUnit` using `1 fromUnit = factor * toUnit`.
 * If `targetDecimals` is provided, rounds to that precision; otherwise rounds to 4 decimal places.
 */
export function convertUnitQty(
  qtyInput: DecimalInput,
  factorInput: DecimalInput,
  targetDecimals = 4,
): Prisma.Decimal {
  const factor = D(factorInput);
  if (factor.lte(0)) throw new Error('Conversion factor must be positive');
  return D(qtyInput).mul(factor).toDecimalPlaces(targetDecimals, Prisma.Decimal.ROUND_HALF_UP);
}

/**
 * Inverse unit conversion: given `1 fromUnit = factor * toUnit`, converts a `toUnit` quantity back to `fromUnit`.
 */
export function convertUnitQtyInverse(
  qtyInput: DecimalInput,
  factorInput: DecimalInput,
  targetDecimals = 4,
): Prisma.Decimal {
  const factor = D(factorInput);
  if (factor.lte(0)) throw new Error('Conversion factor must be positive');
  return D(qtyInput).div(factor).toDecimalPlaces(targetDecimals, Prisma.Decimal.ROUND_HALF_UP);
}

/** Composes two sequential unit conversion factors (A -> B and B -> C => A -> C), rounded to 6 decimal places. */
export function composeConversionFactor(factorAB: DecimalInput, factorBC: DecimalInput): Prisma.Decimal {
  const ab = D(factorAB);
  const bc = D(factorBC);
  if (ab.lte(0) || bc.lte(0)) throw new Error('Conversion factors must be positive');
  return ab.mul(bc).toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP);
}

// ------------------------------------------------------------------ FEFO / batch helpers

export interface BatchLot {
  batchCode: string;
  qtyAvailable: DecimalInput;
  /** ISO YYYY-MM-DD expiry date, or null if non-perishable. */
  expiryDate: string | null;
}

export type BatchStatus = 'valid' | 'expired' | 'no_expiry';

/** Checks whether a batch is expired relative to `asOfIso` (YYYY-MM-DD). Expiry on `asOfIso` is still usable. */
export function validateBatchExpiry(expiryDate: string | null, asOfIso: string): BatchStatus {
  if (!expiryDate) return 'no_expiry';
  return expiryDate < asOfIso ? 'expired' : 'valid';
}

/**
 * Orders usable (non-expired, qty > 0) batches by First-Expired, First-Out (FEFO).
 * Non-expiring batches sort after expiring ones; ties break by batchCode ascending.
 */
export function sortBatchesFefo<T extends BatchLot>(batches: readonly T[], asOfIso: string): T[] {
  return batches
    .filter((b) => D(b.qtyAvailable).gt(0) && validateBatchExpiry(b.expiryDate, asOfIso) !== 'expired')
    .sort((a, b) => {
      if (a.expiryDate && b.expiryDate) {
        const cmp = a.expiryDate.localeCompare(b.expiryDate);
        if (cmp !== 0) return cmp;
      } else if (a.expiryDate && !b.expiryDate) {
        return -1;
      } else if (!a.expiryDate && b.expiryDate) {
        return 1;
      }
      return a.batchCode.localeCompare(b.batchCode);
    });
}

// ------------------------------------------------------------------ Reorder threshold helpers

/** True when stock on hand is at or below the configured reorder level. */
export function isLowStock(qtyOnHand: DecimalInput, reorderLevel: DecimalInput): boolean {
  return D(qtyOnHand).lte(D(reorderLevel));
}

/** True when a stock movement reduced on-hand quantity to or below the reorder level. */
export function shouldTriggerLowStockAlert(
  oldQtyOnHand: DecimalInput,
  newQtyOnHand: DecimalInput,
  reorderLevel: DecimalInput,
): boolean {
  const prev = D(oldQtyOnHand);
  const next = D(newQtyOnHand);
  return next.lt(prev) && next.lte(D(reorderLevel));
}

// ------------------------------------------------------------------ Category tree cycle detection

/**
 * Checks whether setting `proposedParentId` as the parent of `categoryId` introduces a cycle
 * (including self-parenting). `parentById` maps every category id to its current parentId (or null).
 */
export function hasCategoryCycle(
  categoryId: string,
  proposedParentId: string | null,
  parentById: ReadonlyMap<string, string | null>,
): boolean {
  if (!proposedParentId) return false;
  if (proposedParentId === categoryId) return true;
  const visited = new Set<string>([categoryId]);
  let cursor: string | null | undefined = proposedParentId;
  while (cursor) {
    if (visited.has(cursor)) return true;
    visited.add(cursor);
    cursor = parentById.get(cursor) ?? null;
  }
  return false;
}

// ------------------------------------------------------------------ Valuation & reconciliation

/** Stock line valuation: qtyOnHand * avgCost, rounded to 4 decimal places. */
export function computeStockValue(qtyOnHand: DecimalInput, avgCost: DecimalInput): Prisma.Decimal {
  return D(qtyOnHand).mul(D(avgCost)).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
}

export interface BalanceSnapshot {
  variantId: string;
  warehouseId: string;
  qtyOnHand: DecimalInput;
  qtyReserved: DecimalInput;
}

export interface LedgerAggregate {
  variantId: string;
  warehouseId: string;
  sumQtyChange: DecimalInput;
}

export interface ReservationAggregate {
  variantId: string;
  warehouseId: string;
  sumQtyOpen: DecimalInput;
}

export interface ReconciliationDrift {
  variantId: string;
  warehouseId: string;
  expectedQtyOnHand: string;
  actualQtyOnHand: string;
  qtyDrift: string;
  expectedQtyReserved: string;
  actualQtyReserved: string;
  reservedDrift: string;
}

/**
 * Compares summed ledger quantities and open reservations against stored stock_balances rows.
 * Any non-zero difference in either on-hand or reserved quantity is returned as a drift record.
 */
export function computeReconciliationDrifts(
  ledgerTotals: readonly LedgerAggregate[],
  reservationTotals: readonly ReservationAggregate[],
  balances: readonly BalanceSnapshot[],
): { ok: boolean; checked: number; drifts: ReconciliationDrift[] } {
  const key = (v: string, w: string) => `${v}::${w}`;
  const ledgerMap = new Map<string, Prisma.Decimal>();
  const reservedMap = new Map<string, Prisma.Decimal>();
  const balanceMap = new Map<string, { onHand: Prisma.Decimal; reserved: Prisma.Decimal }>();
  const pairs = new Map<string, { variantId: string; warehouseId: string }>();

  for (const l of ledgerTotals) {
    const k = key(l.variantId, l.warehouseId);
    ledgerMap.set(k, (ledgerMap.get(k) ?? ZERO).plus(D(l.sumQtyChange)));
    pairs.set(k, { variantId: l.variantId, warehouseId: l.warehouseId });
  }
  for (const r of reservationTotals) {
    const k = key(r.variantId, r.warehouseId);
    reservedMap.set(k, (reservedMap.get(k) ?? ZERO).plus(D(r.sumQtyOpen)));
    pairs.set(k, { variantId: r.variantId, warehouseId: r.warehouseId });
  }
  for (const b of balances) {
    const k = key(b.variantId, b.warehouseId);
    balanceMap.set(k, { onHand: D(b.qtyOnHand), reserved: D(b.qtyReserved) });
    pairs.set(k, { variantId: b.variantId, warehouseId: b.warehouseId });
  }

  const drifts: ReconciliationDrift[] = [];
  for (const [k, pair] of pairs.entries()) {
    const expectedOnHand = ledgerMap.get(k) ?? ZERO;
    const expectedReserved = reservedMap.get(k) ?? ZERO;
    const bal = balanceMap.get(k) ?? { onHand: ZERO, reserved: ZERO };
    const qtyDrift = bal.onHand.minus(expectedOnHand);
    const reservedDrift = bal.reserved.minus(expectedReserved);
    if (!qtyDrift.eq(0) || !reservedDrift.eq(0)) {
      drifts.push({
        variantId: pair.variantId,
        warehouseId: pair.warehouseId,
        expectedQtyOnHand: fmtQty(expectedOnHand),
        actualQtyOnHand: fmtQty(bal.onHand),
        qtyDrift: fmtQty(qtyDrift),
        expectedQtyReserved: fmtQty(expectedReserved),
        actualQtyReserved: fmtQty(bal.reserved),
        reservedDrift: fmtQty(reservedDrift),
      });
    }
  }

  return { ok: drifts.length === 0, checked: pairs.size, drifts };
}

export type TransferMarginType = 'percent' | 'fixed';

export interface TransferLinePricing {
  unitMargin: Prisma.Decimal;
  unitTransferPrice: Prisma.Decimal;
  lineCost: Prisma.Decimal;
  lineMargin: Prisma.Decimal;
  lineTransferValue: Prisma.Decimal;
}

/**
 * Prices one stock transfer line at dispatch time.
 * - no margin:  unitTransferPrice = unitCost
 * - `percent`:  unitMargin = unitCost * marginValue / 100
 * - `fixed`:    unitMargin = marginValue (per unit)
 * Line totals are qty * unit values, rounded to 4 dp; lineMargin = lineTransferValue - lineCost.
 */
export function priceTransferLine(
  qtyInput: DecimalInput,
  unitCostInput: DecimalInput,
  includeMargin: boolean,
  marginType: TransferMarginType,
  marginValueInput: DecimalInput,
): TransferLinePricing {
  const qty = D(qtyInput);
  const unitCost = D(unitCostInput).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
  const marginValue = D(marginValueInput);
  if (qty.lte(0)) throw new Error('Transfer quantity must be positive');
  if (unitCost.lt(0)) throw new Error('Unit cost cannot be negative');
  if (marginValue.lt(0)) throw new Error('Margin value cannot be negative');

  const unitMargin = !includeMargin
    ? ZERO
    : marginType === 'percent'
      ? unitCost.mul(marginValue).div(100).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP)
      : marginValue.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
  const unitTransferPrice = unitCost.plus(unitMargin);
  const lineCost = qty.mul(unitCost).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
  const lineTransferValue = qty.mul(unitTransferPrice).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
  return { unitMargin, unitTransferPrice, lineCost, lineMargin: lineTransferValue.minus(lineCost), lineTransferValue };
}

/**
 * Splits transfer value minus cost into a non-negative gain and loss, because posting rules only accept
 * non-negative amounts. A loss can happen on manufacturing transfers when the stock issued at
 * weighted-average cost is dearer than the transfer price.
 */
export function splitTransferMargin(totalCostInput: DecimalInput, totalTransferValueInput: DecimalInput) {
  const diff = D(totalTransferValueInput).minus(D(totalCostInput));
  return { marginGain: diff.gt(0) ? diff : ZERO, marginLoss: diff.lt(0) ? diff.neg() : ZERO };
}

/** Stock moving between warehouses of different branches (a company-wide warehouse, branch null, counts as its own branch). */
export function isInterBranchTransfer(fromBranchId: string | null | undefined, toBranchId: string | null | undefined): boolean {
  return (fromBranchId ?? null) !== (toBranchId ?? null);
}
