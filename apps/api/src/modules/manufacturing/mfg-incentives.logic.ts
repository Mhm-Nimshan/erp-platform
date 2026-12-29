import { Prisma } from '../../generated/prisma/client';
import { D, Dec, DecInput, r2, r4 } from './material-groups.logic';

const ZERO = new Prisma.Decimal(0);
const HUNDRED = new Prisma.Decimal(100);

export interface IncentiveSlabDef {
  slabOrder: number;
  fromSet: DecInput;
  toSet: DecInput | null;
  incentivePerSet: DecInput;
}

export interface ProgressiveIncentiveResult {
  effectiveSets: Dec;
  grossIncentive: Dec;
  slabBreakdown: Array<{ slabOrder: number; setsInSlab: Dec; rate: Dec; amount: Dec }>;
}

/**
 * Computes progressive production incentives using configurable database-driven slabs.
 * Example (illustrative): Set 1 = 500, Set 2 = 750, Set 3 = 1,000, Set 4+ = 1,250/set.
 * Completing 4 sets => 500 + 750 + 1,000 + 1,250 = 3,500.
 * Completing 5 sets => 500 + 750 + 1,000 + 1,250 + 1,250 = 4,750.
 */
export function computeProgressiveIncentive(
  completedQty: DecInput,
  setEquivalentFactor: DecInput,
  complexityMultiplier: DecInput,
  partialCompletionRule: 'pro_rata' | 'threshold_only' | 'none',
  partialThresholdPct: DecInput,
  slabs: readonly IncentiveSlabDef[],
): ProgressiveIncentiveResult {
  const rawSets = r4(D(completedQty).mul(D(setEquivalentFactor)));
  if (rawSets.lte(ZERO) || slabs.length === 0) {
    return { effectiveSets: ZERO, grossIncentive: ZERO, slabBreakdown: [] };
  }

  const wholeSets = rawSets.floor();
  const fractional = rawSets.sub(wholeSets);
  let effectiveSets = wholeSets;

  if (fractional.gt(ZERO)) {
    if (partialCompletionRule === 'pro_rata') {
      effectiveSets = rawSets;
    } else if (partialCompletionRule === 'threshold_only') {
      const pct = fractional.mul(HUNDRED);
      if (pct.gte(D(partialThresholdPct))) {
        effectiveSets = rawSets;
      }
    }
    // 'none' keeps wholeSets only
  }

  if (effectiveSets.lte(ZERO)) {
    return { effectiveSets: ZERO, grossIncentive: ZERO, slabBreakdown: [] };
  }

  const ordered = [...slabs].sort((a, b) => a.slabOrder - b.slabOrder);
  const mult = D(complexityMultiplier);
  let total = ZERO;
  const breakdown: Array<{ slabOrder: number; setsInSlab: Dec; rate: Dec; amount: Dec }> = [];

  for (const slab of ordered) {
    // 1-indexed slab boundaries: fromSet=1, toSet=1 covers (0, 1]; fromSet=2, toSet=2 covers (1, 2]; fromSet=4, toSet=null covers (3, +inf)
    const lowerBound = D(slab.fromSet).sub(1);
    const upperBound = slab.toSet !== null && slab.toSet !== undefined ? D(slab.toSet) : null;

    if (effectiveSets.lte(lowerBound)) continue;

    const top = upperBound && effectiveSets.gt(upperBound) ? upperBound : effectiveSets;
    const setsInSlab = r4(top.sub(lowerBound));
    if (setsInSlab.lte(ZERO)) continue;

    const rate = r4(D(slab.incentivePerSet).mul(mult));
    const amount = r2(setsInSlab.mul(rate));
    total = r2(total.add(amount));
    breakdown.push({ slabOrder: slab.slabOrder, setsInSlab, rate, amount });
  }

  return { effectiveSets, grossIncentive: total, slabBreakdown: breakdown };
}

export interface TeamSplitInput {
  employeeId: string;
  shareWeight: DecInput;
  isLeader?: boolean;
}

/**
 * Distributes a team incentive pool among members according to equal, by_weight, or leader_bonus rules.
 * Guarantees exact cent reconciliation (no lost or invented cents).
 */
export function distributeTeamIncentive(
  totalIncentive: DecInput,
  members: readonly TeamSplitInput[],
  method: 'equal' | 'by_weight' | 'leader_bonus',
): Array<{ employeeId: string; amount: Dec }> {
  const pool = r2(D(totalIncentive));
  if (members.length === 0 || pool.lte(ZERO)) return [];

  const weights = members.map((m) => {
    if (method === 'equal') return D(1);
    if (method === 'leader_bonus') return m.isLeader ? D('1.25') : D(1);
    return D(m.shareWeight).gt(ZERO) ? D(m.shareWeight) : D(1);
  });

  const sumW = weights.reduce((acc, w) => acc.add(w), ZERO);
  let allocated = ZERO;
  const out = members.map((m, idx) => {
    if (idx === members.length - 1) {
      return { employeeId: m.employeeId, amount: r2(pool.sub(allocated)) };
    }
    const share = r2(pool.mul(weights[idx]!).div(sumW));
    allocated = r2(allocated.add(share));
    return { employeeId: m.employeeId, amount: share };
  });

  return out;
}

/**
 * Daily Earnings = Basic Daily Salary + Approved Production Incentives + Applicable Overtime + Other Allowances - Authorized Deductions.
 * Guarantees incentives are never negative and never reduce guaranteed basic daily salary.
 */
export function computeDailyEarnings(input: {
  basicDailySalary: DecInput;
  approvedIncentives: DecInput;
  overtimePay: DecInput;
  otherAllowances: DecInput;
  authorizedDeductions: DecInput;
}): {
  basicDailySalary: Dec;
  approvedIncentives: Dec;
  overtimePay: Dec;
  otherAllowances: Dec;
  authorizedDeductions: Dec;
  netDailyEarnings: Dec;
} {
  const basic = r2(D(input.basicDailySalary));
  const rawInc = r2(D(input.approvedIncentives));
  const inc = rawInc.lt(ZERO) ? ZERO : rawInc;
  const ot = r2(D(input.overtimePay));
  const allow = r2(D(input.otherAllowances));
  const ded = r2(D(input.authorizedDeductions));
  const net = r2(basic.add(inc).add(ot).add(allow).sub(ded));

  return {
    basicDailySalary: basic,
    approvedIncentives: inc,
    overtimePay: ot,
    otherAllowances: allow,
    authorizedDeductions: ded,
    netDailyEarnings: net,
  };
}
