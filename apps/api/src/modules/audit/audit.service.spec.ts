import { canonicalJson, computeAuditHash, jsonSafe } from './audit.service';

describe('audit hashing', () => {
  const base = {
    prevHash: null, seq: 1, companyId: 'c', userId: 'u', module: 'm', action: 'a', entityType: 't', entityId: 'e',
    createdAt: new Date('2026-01-01T00:00:00.000Z'), correlationId: null, ip: null,
  };

  it('is stable when a snapshot containing a Date is stored as JSON and read back', () => {
    const snapshot = { id: 1, createdAt: new Date('2026-02-03T04:05:06.789Z'), nested: { when: new Date(0), skip: undefined } };
    const stored = jsonSafe(snapshot); // what we persist
    const readBack = JSON.parse(JSON.stringify(stored)); // what JSONB returns on verification
    const atWrite = computeAuditHash({ ...base, before: stored, after: null });
    const atVerify = computeAuditHash({ ...base, before: readBack, after: null });
    expect(atVerify).toBe(atWrite);
  });

  it('ignores key order but detects value changes', () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe(canonicalJson({ a: 2, b: 1 }));
    expect(computeAuditHash({ ...base, before: { a: 1 }, after: null })).not.toBe(
      computeAuditHash({ ...base, before: { a: 2 }, after: null }),
    );
  });

  it('treats undefined and null the same', () => {
    expect(jsonSafe(undefined)).toBeNull();
    expect(canonicalJson(undefined)).toBe(canonicalJson(null));
  });
});
