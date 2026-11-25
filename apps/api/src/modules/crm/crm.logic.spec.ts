import { dec, MAX_SCORE, money, nameKey, normalizeEmail, parseIsoDate, phoneKey, ruleMatches, scoreLead, slaDueAt, weighted } from './crm.logic';

const rule = (field: string, operator: string, value: string | null, points = 10, id = `${field}-${operator}`) => ({ id, name: id, field, operator, value, points });

describe('normalisation', () => {
  it('lower-cases and trims e-mail, empty becomes null', () => {
    expect(normalizeEmail('  Jane.Doe@Example.COM ')).toBe('jane.doe@example.com');
    expect(normalizeEmail('   ')).toBeNull();
    expect(normalizeEmail(undefined)).toBeNull();
  });

  it('compares phones by their last nine digits regardless of formatting or country code', () => {
    const a = phoneKey('+94 77 123 4567');
    expect(a).toBe('771234567');
    expect(phoneKey('0771234567')).toBe(a);
    expect(phoneKey('(077) 123-4567')).toBe(a);
    expect(phoneKey('12345')).toBeNull(); // too short to compare
    expect(phoneKey(null)).toBeNull();
  });

  it('builds a name+company key that ignores case, punctuation and spacing', () => {
    expect(nameKey('Anil', 'Perera', 'Acme (Pvt) Ltd.')).toBe(nameKey(' ANIL ', 'perera', 'acme pvt ltd'));
    expect(nameKey('Anil', 'Perera', 'Acme')).not.toBe(nameKey('Anil', 'Perera', 'Other'));
    expect(nameKey('Anil', 'Perera')).toBe('anil perera|');
  });
});

describe('scoring rules', () => {
  const facts = { source: 'WEB', industry: 'Retail Trade', jobTitle: 'Procurement Manager', email: 'a@b.lk', phone: null, estimatedValue: '1500000.50', status: 'new' };

  it('evaluates every operator', () => {
    expect(ruleMatches(rule('source', 'eq', 'web'), facts)).toBe(true);
    expect(ruleMatches(rule('source', 'neq', 'web'), facts)).toBe(false);
    expect(ruleMatches(rule('source', 'neq', 'referral'), facts)).toBe(true);
    expect(ruleMatches(rule('industry', 'contains', 'retail'), facts)).toBe(true);
    expect(ruleMatches(rule('source', 'in', 'referral, web ,event'), facts)).toBe(true);
    expect(ruleMatches(rule('source', 'in', 'referral,event'), facts)).toBe(false);
    expect(ruleMatches(rule('estimatedValue', 'gt', '1000000'), facts)).toBe(true);
    expect(ruleMatches(rule('estimatedValue', 'gte', '1500000.50'), facts)).toBe(true);
    expect(ruleMatches(rule('estimatedValue', 'lt', '1500000.50'), facts)).toBe(false);
    expect(ruleMatches(rule('estimatedValue', 'lte', '1500000.50'), facts)).toBe(true);
    expect(ruleMatches(rule('email', 'is_set', null), facts)).toBe(true);
    expect(ruleMatches(rule('phone', 'is_set', null), facts)).toBe(false);
    expect(ruleMatches(rule('phone', 'is_empty', null), facts)).toBe(true);
  });

  it('compares numbers exactly (no floating point) and never matches non-numeric values', () => {
    expect(ruleMatches(rule('estimatedValue', 'gt', '0.1'), { estimatedValue: '0.3' })).toBe(true);
    expect(ruleMatches(rule('estimatedValue', 'gt', '10'), { estimatedValue: 'abc' })).toBe(false);
    expect(ruleMatches(rule('estimatedValue', 'gt', '10'), { estimatedValue: null })).toBe(false);
  });

  it('unknown fields and operators never match', () => {
    expect(ruleMatches(rule('salary', 'eq', '1'), facts)).toBe(false);
    expect(ruleMatches(rule('source', 'regex', '.*'), facts)).toBe(false);
  });

  it('sums matching points, explains them, and is independent of rule order', () => {
    const rules = [rule('source', 'eq', 'web', 20), rule('industry', 'contains', 'retail', 15), rule('phone', 'is_empty', null, -5), rule('source', 'eq', 'event', 50)];
    const r = scoreLead(rules, facts);
    expect(r.score).toBe(30);
    expect(r.matched.map((m) => m.points).sort((a, b) => a - b)).toEqual([-5, 15, 20]);
    expect(scoreLead([...rules].reverse(), facts).score).toBe(30);
  });

  it('keeps the score within 0..MAX_SCORE', () => {
    expect(scoreLead([rule('source', 'eq', 'web', -500)], facts).score).toBe(0);
    expect(scoreLead([rule('source', 'eq', 'web', 1000, 'a'), rule('email', 'is_set', null, 1000, 'b')], facts).score).toBe(MAX_SCORE);
    expect(scoreLead([], facts).score).toBe(0);
  });
});

describe('support SLA', () => {
  const hours = { low: 72, medium: 48, high: 24, urgent: 4 };
  it('adds the configured hours for the priority to the creation time', () => {
    const t = new Date('2026-03-01T08:30:00Z');
    expect(slaDueAt(t, hours, 'urgent').toISOString()).toBe('2026-03-01T12:30:00.000Z');
    expect(slaDueAt(t, hours, 'low').toISOString()).toBe('2026-03-04T08:30:00.000Z');
  });
});

describe('forecast maths', () => {
  it('weights value by percentage probability exactly', () => {
    expect(money(weighted('250000.00', '35'))).toBe('87500.00');
    expect(money(weighted('0.10', '30'))).toBe('0.03');
    expect(weighted('1000000', 12.5).toFixed(2)).toBe('125000.00');
    expect(money(dec('1234.5'))).toBe('1234.50');
  });
});

describe('parseIsoDate', () => {
  it('accepts real dates only', () => {
    expect(parseIsoDate('2026-02-28')?.toISOString()).toBe('2026-02-28T00:00:00.000Z');
    expect(parseIsoDate('2028-02-29')).not.toBeNull();
    expect(parseIsoDate('2026-02-30')).toBeNull();
    expect(parseIsoDate('26-02-01')).toBeNull();
    expect(parseIsoDate('2026-2-1')).toBeNull();
  });
});
