import { Prisma } from '../../generated/prisma/client';

/**
 * Restricted JSON-logic for workflow step conditions. No eval, no function calls, no prototype access.
 * Supported: var, and, or, not, eq, neq, gt, gte, lt, lte, in.
 * Example: { "gte": [ { "var": "amount" }, "100000" ] }  (numbers and numeric strings compare as decimals)
 */
export class ConditionError extends Error {}

const MAX_DEPTH = 8;
const MAX_NODES = 200;
const PATH_RE = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/;
const OPS = new Set(['var', 'and', 'or', 'not', 'eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in']);

type Scalar = string | number | boolean | null;

/** Structural validation done when a definition is saved, so bad rules fail early and never at approval time. */
export function assertValidCondition(rule: unknown): void {
  let nodes = 0;
  const walk = (node: unknown, depth: number): void => {
    if (++nodes > MAX_NODES) throw new ConditionError('Condition is too large');
    if (depth > MAX_DEPTH) throw new ConditionError('Condition is nested too deeply');
    if (node === null || ['string', 'number', 'boolean'].includes(typeof node)) return;
    if (Array.isArray(node)) return node.forEach((n) => walk(n, depth + 1));
    if (typeof node !== 'object') throw new ConditionError('Invalid condition value');
    const keys = Object.keys(node as object);
    if (keys.length !== 1) throw new ConditionError('Each condition node must have exactly one operator');
    const op = keys[0] as string;
    if (!OPS.has(op)) throw new ConditionError(`Unknown operator "${op}"`);
    const arg = (node as Record<string, unknown>)[op];
    if (op === 'var') {
      if (typeof arg !== 'string' || !PATH_RE.test(arg)) throw new ConditionError('"var" needs a plain dotted path');
      return;
    }
    const args = Array.isArray(arg) ? arg : [arg];
    if (['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in'].includes(op) && args.length !== 2) {
      throw new ConditionError(`"${op}" needs exactly two arguments`);
    }
    if (op === 'not' && args.length !== 1) throw new ConditionError('"not" needs exactly one argument');
    if ((op === 'and' || op === 'or') && args.length < 1) throw new ConditionError(`"${op}" needs arguments`);
    args.forEach((a) => walk(a, depth + 1));
  };
  walk(rule, 0);
}

function lookup(data: unknown, path: string): unknown {
  let cur: unknown = data;
  for (const key of path.split('.')) {
    if (cur === null || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, key)) return undefined;
    cur = (cur as Record<string, unknown>)[key];
  }
  return cur;
}

const toDecimal = (v: unknown): Prisma.Decimal | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return new Prisma.Decimal(v);
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) return new Prisma.Decimal(v.trim());
  return null;
};

function compare(a: unknown, b: unknown): number | null {
  const da = toDecimal(a);
  const db = toDecimal(b);
  if (da && db) return da.comparedTo(db);
  if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
  return null; // missing or incomparable -> relational operators are false
}

function equals(a: unknown, b: unknown): boolean {
  const da = toDecimal(a);
  const db = toDecimal(b);
  if (da && db) return da.equals(db);
  return a === b;
}

function evaluate(node: unknown, data: unknown): unknown {
  if (node === null || ['string', 'number', 'boolean'].includes(typeof node)) return node as Scalar;
  if (Array.isArray(node)) return node.map((n) => evaluate(n, data));
  const op = Object.keys(node as object)[0] as string;
  const arg = (node as Record<string, unknown>)[op];
  if (op === 'var') return lookup(data, arg as string);
  const args = (Array.isArray(arg) ? arg : [arg]) as unknown[];
  switch (op) {
    case 'and': return args.every((a) => Boolean(evaluate(a, data)));
    case 'or': return args.some((a) => Boolean(evaluate(a, data)));
    case 'not': return !evaluate(args[0], data);
    case 'eq': return equals(evaluate(args[0], data), evaluate(args[1], data));
    case 'neq': return !equals(evaluate(args[0], data), evaluate(args[1], data));
    case 'in': {
      const hay = evaluate(args[1], data);
      const needle = evaluate(args[0], data);
      return Array.isArray(hay) && hay.some((h) => equals(h, needle));
    }
    default: {
      const c = compare(evaluate(args[0], data), evaluate(args[1], data));
      if (c === null) return false;
      return op === 'gt' ? c > 0 : op === 'gte' ? c >= 0 : op === 'lt' ? c < 0 : c <= 0;
    }
  }
}

/** Evaluates a validated rule against facts. A null/undefined rule means "always applies". */
export function evaluateCondition(rule: unknown, facts: unknown): boolean {
  if (rule === null || rule === undefined) return true;
  assertValidCondition(rule);
  return Boolean(evaluate(rule, facts));
}
