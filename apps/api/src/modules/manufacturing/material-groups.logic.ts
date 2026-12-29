import { Prisma } from '../../generated/prisma/client';

const ZERO = new Prisma.Decimal(0);
const HUNDRED = new Prisma.Decimal(100);

export type Dec = Prisma.Decimal;
export type DecInput = Prisma.Decimal | string | number;

export const D = (v: DecInput): Dec => (v instanceof Prisma.Decimal ? v : new Prisma.Decimal(v));
export const r4 = (d: Dec): Dec => d.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
export const r2 = (d: Dec): Dec => d.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

export interface FifoLayerInput {
  id: string;
  lotNo: string;
  unitCost: DecInput;
  qtyRemaining: DecInput;
  receivedAt: Date;
}

export interface FifoConsumptionItem {
  layerId: string;
  lotNo: string;
  qtyConsumed: Dec;
  unitCost: Dec;
  lineCost: Dec;
  qtyRemainingAfter: Dec;
  depleted: boolean;
}

export interface FifoConsumptionResult {
  allocations: FifoConsumptionItem[];
  totalConsumedQty: Dec;
  totalCost: Dec;
  weightedUnitCost: Dec;
  shortfallQty: Dec;
}

/**
 * Pure deterministic FIFO consumption across ordered cost layers (oldest receivedAt first).
 * Never mutates inputs; caller persists layer updates inside a row-locked DB transaction.
 */
export function computeFifoConsumption(layers: readonly FifoLayerInput[], requestedQty: DecInput): FifoConsumptionResult {
  const req = D(requestedQty);
  if (req.lte(ZERO)) {
    return {
      allocations: [],
      totalConsumedQty: ZERO,
      totalCost: ZERO,
      weightedUnitCost: ZERO,
      shortfallQty: ZERO,
    };
  }

  const ordered = [...layers].sort((a, b) => {
    const dt = a.receivedAt.getTime() - b.receivedAt.getTime();
    return dt !== 0 ? dt : a.id.localeCompare(b.id);
  });

  let remaining = req;
  let totalCost = ZERO;
  let totalConsumed = ZERO;
  const allocations: FifoConsumptionItem[] = [];

  for (const layer of ordered) {
    if (remaining.lte(ZERO)) break;
    const avail = D(layer.qtyRemaining);
    if (avail.lte(ZERO)) continue;
    const take = remaining.lt(avail) ? remaining : avail;
    const cost = D(layer.unitCost);
    const lineCost = r4(take.mul(cost));
    const after = r4(avail.sub(take));

    allocations.push({
      layerId: layer.id,
      lotNo: layer.lotNo,
      qtyConsumed: r4(take),
      unitCost: r4(cost),
      lineCost,
      qtyRemainingAfter: after,
      depleted: after.lte(ZERO),
    });

    totalConsumed = r4(totalConsumed.add(take));
    totalCost = r4(totalCost.add(lineCost));
    remaining = r4(remaining.sub(take));
  }

  const weightedUnitCost = totalConsumed.gt(ZERO) ? r4(totalCost.div(totalConsumed)) : ZERO;

  return {
    allocations,
    totalConsumedQty: totalConsumed,
    totalCost,
    weightedUnitCost,
    shortfallQty: remaining.gt(ZERO) ? remaining : ZERO,
  };
}

export interface MemberStockInput {
  variantId: string;
  conversionFactor: DecInput;
  qtyOnHand: DecInput;
  qtyReserved: DecInput;
  avgCost: DecInput;
}

export interface ConsolidatedStockTotals {
  consolidatedOnHand: Dec;
  consolidatedReserved: Dec;
  consolidatedAvailable: Dec;
  totalValuation: Dec;
  weightedUnitCost: Dec;
}

/**
 * Consolidates stock across multiple supplier-specific ProductVariants belonging to one MaterialGroup.
 * Each member's quantity is converted to the group's base unit using its conversionFactor.
 */
export function computeConsolidatedStock(members: readonly MemberStockInput[]): ConsolidatedStockTotals {
  let onHand = ZERO;
  let reserved = ZERO;
  let totalVal = ZERO;

  for (const m of members) {
    const factor = D(m.conversionFactor);
    const qty = D(m.qtyOnHand);
    const res = D(m.qtyReserved);
    const cost = D(m.avgCost);

    onHand = r4(onHand.add(qty.mul(factor)));
    reserved = r4(reserved.add(res.mul(factor)));
    totalVal = r4(totalVal.add(qty.mul(cost)));
  }

  const available = r4(onHand.sub(reserved));
  const weightedUnitCost = onHand.gt(ZERO) ? r4(totalVal.div(onHand)) : ZERO;

  return {
    consolidatedOnHand: onHand,
    consolidatedReserved: reserved,
    consolidatedAvailable: available.lt(ZERO) ? ZERO : available,
    totalValuation: totalVal,
    weightedUnitCost,
  };
}

export interface ConversionCostResult {
  totalInputCost: Dec;
  totalOutputQty: Dec;
  totalWastageQty: Dec;
  outputUnitCost: Dec;
  totalOutputCost: Dec;
  totalWastageCost: Dec;
  actualWastagePct: Dec;
}

/**
 * Allocates physical conversion input cost across output & wastage quantities.
 * Wastage absorbs its proportional input cost (or 0 if wastageQty is 0), and usable outputs absorb the remainder.
 */
export function computeConversionCosting(
  totalInputCost: DecInput,
  totalOutputQty: DecInput,
  totalWastageQty: DecInput,
): ConversionCostResult {
  const inCost = r4(D(totalInputCost));
  const outQty = r4(D(totalOutputQty));
  const wasteQty = r4(D(totalWastageQty));
  const denom = outQty.add(wasteQty);

  const actualWastagePct = denom.gt(ZERO) ? r4(wasteQty.mul(HUNDRED).div(denom)) : ZERO;
  const totalWastageCost = denom.gt(ZERO) && wasteQty.gt(ZERO) ? r4(inCost.mul(wasteQty).div(denom)) : ZERO;
  const totalOutputCost = r4(inCost.sub(totalWastageCost));
  const outputUnitCost = outQty.gt(ZERO) ? r4(totalOutputCost.div(outQty)) : ZERO;

  return {
    totalInputCost: inCost,
    totalOutputQty: outQty,
    totalWastageQty: wasteQty,
    outputUnitCost,
    totalOutputCost,
    totalWastageCost,
    actualWastagePct,
  };
}
