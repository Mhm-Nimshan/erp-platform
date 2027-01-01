import { Prisma } from '../../generated/prisma/client';
import { CostBasis, MarginType } from './manufacturing.shared';

export type DecimalInput = string | number | Prisma.Decimal;

/** Pure Manufacturing domain calculations (no database), unit tested in manufacturing.logic.spec.ts. */

export const D = (v: DecimalInput): Prisma.Decimal => new Prisma.Decimal(v);
export const ZERO = new Prisma.Decimal(0);
export const ONE = new Prisma.Decimal(1);
export const HUNDRED = new Prisma.Decimal(100);

export const fmtQty = (v: DecimalInput, decimals = 4): string => new Prisma.Decimal(v).toFixed(decimals);
export const fmtCost = (v: DecimalInput): string => new Prisma.Decimal(v).toFixed(4);
export const fmtMoney = (v: DecimalInput): string => new Prisma.Decimal(v).toFixed(2);
export const fmtPercent = (v: DecimalInput, decimals = 4): string => new Prisma.Decimal(v).toFixed(decimals);

/**
 * Scales a BOM component quantity for a target planned production quantity, including scrap allowance:
 *   scaled = (plannedQty / outputQty) * qtyRequired * (1 + scrapPercent / 100)
 * Rounded to 4 decimal places (half-up).
 */
export function scaleComponentQty(
  qtyRequiredInput: DecimalInput,
  outputQtyInput: DecimalInput,
  plannedQtyInput: DecimalInput,
  scrapPercentInput: DecimalInput = 0,
): Prisma.Decimal {
  const qtyRequired = D(qtyRequiredInput);
  const outputQty = D(outputQtyInput);
  const plannedQty = D(plannedQtyInput);
  const scrapPercent = D(scrapPercentInput);

  if (qtyRequired.lte(0)) throw new Error('Component qtyRequired must be positive');
  if (outputQty.lte(0)) throw new Error('BOM outputQty must be positive');
  if (plannedQty.lte(0)) throw new Error('Planned quantity must be positive');
  if (scrapPercent.lt(0) || scrapPercent.gte(100)) {
    throw new Error('Scrap percent must be >= 0 and < 100');
  }

  const scrapMultiplier = ONE.plus(scrapPercent.div(HUNDRED));
  return plannedQty
    .div(outputQty)
    .mul(qtyRequired)
    .mul(scrapMultiplier)
    .toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
}

export interface AdditionalCostItemInput {
  amount: DecimalInput;
  basis: CostBasis;
}

/**
 * Computes the total cost of a single additional cost item:
 * - `per_unit`: `amount * producedOrPlannedQty`
 * - `per_batch`:
 *     - when `outputQty` is supplied (BOM scaling): `amount * (producedOrPlannedQty / outputQty)`
 *     - when `outputQty` is omitted (WorkOrderCost flat batch cost): `amount`
 * Rounded to 4 decimal places (half-up).
 */
export function computeCostItemTotal(
  amountInput: DecimalInput,
  basis: CostBasis,
  producedOrPlannedQtyInput: DecimalInput,
  outputQtyInput?: DecimalInput | null,
): Prisma.Decimal {
  const amount = D(amountInput);
  const qty = D(producedOrPlannedQtyInput);

  if (amount.lt(0)) throw new Error('Cost amount cannot be negative');
  if (qty.lt(0)) throw new Error('Quantity cannot be negative');

  if (basis === 'per_unit') {
    return amount.mul(qty).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
  }

  // per_batch
  if (outputQtyInput !== undefined && outputQtyInput !== null) {
    const outputQty = D(outputQtyInput);
    if (outputQty.lte(0)) throw new Error('BOM outputQty must be positive');
    return amount.mul(qty).div(outputQty).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
  }

  return amount.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
}

/**
 * Sums additional manufacturing costs (labour, overhead, packaging, utility, machine, other).
 * - For BOM estimates/scaling, pass `outputQty` so `per_batch` items scale by `qty / outputQty`.
 * - For WorkOrderCost items, omit `outputQty` so `per_batch` items are treated as flat batch costs.
 */
export function computeAdditionalCostTotal(
  items: readonly AdditionalCostItemInput[],
  producedOrPlannedQtyInput: DecimalInput,
  outputQtyInput?: DecimalInput | null,
): Prisma.Decimal {
  let total = ZERO;
  for (const item of items) {
    total = total.plus(computeCostItemTotal(item.amount, item.basis, producedOrPlannedQtyInput, outputQtyInput));
  }
  return total.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
}

export interface MarginCalculation {
  unitMargin: Prisma.Decimal;
  unitSellingPrice: Prisma.Decimal;
  /** Profit margin as a % of selling price: unitMargin / unitSellingPrice * 100 (0 when selling price is 0). */
  effectiveMarginPercent: Prisma.Decimal;
  /** Markup as a % of unit cost: unitMargin / unitCost * 100 (0 when unit cost is 0). */
  markupPercent: Prisma.Decimal;
}

/**
 * Computes unit profit margin and suggested selling price on top of unit manufacturing cost:
 * - `percent`: `unitMargin = unitCost * marginValue / 100`
 * - `fixed`:   `unitMargin = marginValue`
 * - `unitSellingPrice = unitCost + unitMargin`
 * - `effectiveMarginPercent = unitSellingPrice > 0 ? (unitMargin / unitSellingPrice * 100) : 0`
 * - `markupPercent = unitCost > 0 ? (unitMargin / unitCost * 100) : 0`
 */
export function computeMargin(
  unitCostInput: DecimalInput,
  marginType: MarginType,
  marginValueInput: DecimalInput,
): MarginCalculation {
  const unitCost = D(unitCostInput).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
  const marginValue = D(marginValueInput);

  if (unitCost.lt(0)) throw new Error('Unit cost cannot be negative');
  if (marginValue.lt(0)) throw new Error('Margin value cannot be negative');

  const unitMargin =
    marginType === 'percent'
      ? unitCost.mul(marginValue).div(HUNDRED).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP)
      : marginValue.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);

  const unitSellingPrice = unitCost.plus(unitMargin).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);

  const effectiveMarginPercent = unitSellingPrice.gt(0)
    ? unitMargin.div(unitSellingPrice).mul(HUNDRED).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP)
    : ZERO;

  const markupPercent = unitCost.gt(0)
    ? unitMargin.div(unitCost).mul(HUNDRED).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP)
    : ZERO;

  return {
    unitMargin,
    unitSellingPrice,
    effectiveMarginPercent,
    markupPercent,
  };
}

export interface TransferValuation {
  unitMargin: Prisma.Decimal;
  unitTransferPrice: Prisma.Decimal;
  totalCost: Prisma.Decimal;
  totalMargin: Prisma.Decimal;
  totalTransferValue: Prisma.Decimal;
}

/**
 * Computes inter-warehouse / inter-branch transfer valuation for manufactured finished goods.
 * When `includeMargin` is false, transfers occur at exact `unitManufacturingCost` with zero margin.
 * When `includeMargin` is true, applies `computeMargin` so receiving branches record stock at transfer price.
 */
export function computeTransferValuation(
  qtyInput: DecimalInput,
  unitManufacturingCostInput: DecimalInput,
  includeMargin: boolean,
  marginType: MarginType = 'percent',
  marginValueInput: DecimalInput = 0,
): TransferValuation {
  const qty = D(qtyInput);
  const unitCost = D(unitManufacturingCostInput).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);

  if (qty.lte(0)) throw new Error('Transfer quantity must be positive');
  if (unitCost.lt(0)) throw new Error('Unit manufacturing cost cannot be negative');

  let unitMargin = ZERO;
  let unitTransferPrice = unitCost;

  if (includeMargin) {
    const m = computeMargin(unitCost, marginType, marginValueInput);
    unitMargin = m.unitMargin;
    unitTransferPrice = m.unitSellingPrice;
  }

  const totalCost = qty.mul(unitCost).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
  const totalTransferValue = qty.mul(unitTransferPrice).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
  const totalMargin = totalTransferValue.minus(totalCost).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);

  return {
    unitMargin,
    unitTransferPrice,
    totalCost,
    totalMargin,
    totalTransferValue,
  };
}

// ============================================================================
// Multi-level BOMs (raw materials -> production-unit items -> final product)
// ============================================================================

export interface BomRecipe {
  outputVariantId: string;
  outputQty: DecimalInput;
  lines: readonly { componentVariantId: string; qtyRequired: DecimalInput; scrapPercent: DecimalInput }[];
  costItems: readonly AdditionalCostItemInput[];
}

/** Recipes keyed by the variant they produce. */
export type BomRecipes = ReadonlyMap<string, BomRecipe>;

/** Returns the component through which `outputVariantId` would end up being made from itself, or null. */
export function findComponentCycle(
  outputVariantId: string,
  componentIds: readonly string[],
  recipes: BomRecipes,
): string | null {
  for (const start of componentIds) {
    const visited = new Set<string>();
    const stack = [start];
    while (stack.length > 0) {
      const id = stack.pop()!;
      if (id === outputVariantId) return start;
      if (visited.has(id)) continue;
      visited.add(id);
      for (const l of recipes.get(id)?.lines ?? []) stack.push(l.componentVariantId);
    }
  }
  return null;
}

/**
 * Unit cost of an item from its recipe, recursively. Variants without a recipe use `baseCosts`, as does a variant
 * that is already being costed further up (circular data).
 */
export function rollUpUnitCost(
  variantId: string,
  recipes: BomRecipes,
  baseCosts: ReadonlyMap<string, Prisma.Decimal>,
  path: ReadonlySet<string> = new Set(),
): Prisma.Decimal {
  const recipe = recipes.get(variantId);
  if (!recipe || path.has(variantId)) return baseCosts.get(variantId) ?? ZERO;

  const nextPath = new Set(path).add(variantId);
  let batchCost = ZERO;
  for (const l of recipe.lines) {
    const effectiveQty = D(l.qtyRequired).mul(ONE.plus(D(l.scrapPercent).div(HUNDRED)));
    batchCost = batchCost.plus(effectiveQty.mul(rollUpUnitCost(l.componentVariantId, recipes, baseCosts, nextPath)));
  }
  return batchCost
    .div(recipe.outputQty)
    .plus(computeAdditionalCostTotal(recipe.costItems, ONE, recipe.outputQty))
    .toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
}

export interface ExplodedItem {
  variantId: string;
  /** Total to make, summed over every place the item is used. */
  qty: Prisma.Decimal;
  /** Cost of everything consumed, including the production cost of nested items. */
  materialCost: Prisma.Decimal;
  additionalCost: Prisma.Decimal;
  components: Map<string, Prisma.Decimal>;
}

export interface BomExplosion {
  /** In production order: components before the items that use them, the requested output last. */
  items: ExplodedItem[];
  /** Total need of variants that have no recipe (raw materials, and items still missing a BOM). */
  leaves: Map<string, Prisma.Decimal>;
  totalCost: Prisma.Decimal;
}

/** Explodes `qty` of a variant through all levels of its recipe. */
export function explodeBom(
  variantId: string,
  qtyInput: DecimalInput,
  recipes: BomRecipes,
  baseCosts: ReadonlyMap<string, Prisma.Decimal>,
): BomExplosion {
  const items = new Map<string, ExplodedItem>();
  const leaves = new Map<string, Prisma.Decimal>();
  const addTo = (map: Map<string, Prisma.Decimal>, id: string, qty: Prisma.Decimal) =>
    map.set(id, (map.get(id) ?? ZERO).plus(qty));

  const visit = (id: string, qty: Prisma.Decimal, path: ReadonlySet<string>): Prisma.Decimal => {
    const recipe = recipes.get(id);
    if (!recipe || path.has(id)) {
      addTo(leaves, id, qty);
      return qty.mul(baseCosts.get(id) ?? ZERO).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
    }

    const nextPath = new Set(path).add(id);
    const needs: [string, Prisma.Decimal][] = [];
    let materialCost = ZERO;
    for (const l of recipe.lines) {
      const need = scaleComponentQty(l.qtyRequired, recipe.outputQty, qty, l.scrapPercent);
      if (need.lte(0)) continue; // rounds to nothing at 4 decimals
      needs.push([l.componentVariantId, need]);
      materialCost = materialCost.plus(visit(l.componentVariantId, need, nextPath));
    }
    const additionalCost = computeAdditionalCostTotal(recipe.costItems, qty, recipe.outputQty);

    // Created after its components were visited, which keeps the map in production order.
    let item = items.get(id);
    if (!item) {
      item = { variantId: id, qty: ZERO, materialCost: ZERO, additionalCost: ZERO, components: new Map() };
      items.set(id, item);
    }
    item.qty = item.qty.plus(qty);
    item.materialCost = item.materialCost.plus(materialCost);
    item.additionalCost = item.additionalCost.plus(additionalCost);
    for (const [componentId, need] of needs) addTo(item.components, componentId, need);
    return materialCost.plus(additionalCost);
  };

  const totalCost = visit(variantId, D(qtyInput), new Set());
  return { items: [...items.values()], leaves, totalCost };
}
