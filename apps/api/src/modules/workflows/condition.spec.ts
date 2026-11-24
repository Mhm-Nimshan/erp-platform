import { assertValidCondition, ConditionError, evaluateCondition } from './condition';

const facts = { amount: '150000.50', qty: 3, dept: 'sales', nested: { level: 2 }, tags: ['a', 'b'] };

describe('workflow conditions', () => {
  it('treats a missing rule as always true', () => {
    expect(evaluateCondition(null, facts)).toBe(true);
    expect(evaluateCondition(undefined, facts)).toBe(true);
  });

  it('compares money as decimals, not floats, including numeric strings', () => {
    expect(evaluateCondition({ gte: [{ var: 'amount' }, '150000.50'] }, facts)).toBe(true);
    expect(evaluateCondition({ gt: [{ var: 'amount' }, 150000.5] }, facts)).toBe(false);
    expect(evaluateCondition({ lt: [{ var: 'amount' }, '150000.51'] }, facts)).toBe(true);
    // 0.1 + 0.2 style trap: decimal compare is exact
    expect(evaluateCondition({ eq: [{ var: 'x' }, '0.3'] }, { x: 0.3 })).toBe(true);
  });

  it('supports and/or/not/in/eq/neq and dotted paths', () => {
    expect(evaluateCondition({ and: [{ eq: [{ var: 'dept' }, 'sales'] }, { gte: [{ var: 'nested.level' }, 2] }] }, facts)).toBe(true);
    expect(evaluateCondition({ or: [{ eq: [{ var: 'dept' }, 'hr'] }, { lt: [{ var: 'qty' }, 5] }] }, facts)).toBe(true);
    expect(evaluateCondition({ not: [{ eq: [{ var: 'dept' }, 'sales'] }] }, facts)).toBe(false);
    expect(evaluateCondition({ in: [{ var: 'dept' }, ['sales', 'ops']] }, facts)).toBe(true);
    expect(evaluateCondition({ neq: [{ var: 'dept' }, 'hr'] }, facts)).toBe(true);
  });

  it('makes relational comparisons on missing values false instead of throwing', () => {
    expect(evaluateCondition({ gt: [{ var: 'nope' }, 1] }, facts)).toBe(false);
    expect(evaluateCondition({ lte: [{ var: 'dept' }, 5] }, facts)).toBe(false);
  });

  it('cannot reach prototype properties or escape the fact object', () => {
    expect(evaluateCondition({ eq: [{ var: 'constructor' }, null] }, facts)).toBe(false);
    expect(() => assertValidCondition({ var: '__proto__.polluted' })).not.toThrow(); // syntactically a path...
    expect(evaluateCondition({ eq: [{ var: '__proto__.polluted' }, null] }, {})).toBe(false); // ...but resolves to undefined
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('rejects malformed or dangerous rules when validated', () => {
    for (const bad of [
      { unknownOp: [1, 2] },
      { gt: [1] },
      { gt: [1, 2], eq: [1, 1] },
      { var: 'a b' },
      { var: 'a[0]' },
      { var: 'a.b()' },
      { not: [1, 2] },
      { and: [] },
    ]) {
      expect(() => assertValidCondition(bad)).toThrow(ConditionError);
    }
  });

  it('limits depth and size', () => {
    let deep: unknown = { var: 'a' };
    for (let i = 0; i < 12; i++) deep = { not: [deep] };
    expect(() => assertValidCondition(deep)).toThrow(/deeply/);
    const wide = { and: Array.from({ length: 300 }, () => true) };
    expect(() => assertValidCondition(wide)).toThrow(/too large/);
  });
});
