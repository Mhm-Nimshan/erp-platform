import { readFileSync } from 'node:fs';
import path from 'node:path';
import { NULLABLE_TENANT_MODELS, TENANT_EXEMPT_MODELS, TENANT_MODELS } from './tenant-models';
import { scopeArgs, TenantViolationError } from './tenant-scope';

const schema = readFileSync(path.join(__dirname, '../../prisma/schema.prisma'), 'utf8').replace(/\r\n/g, '\n');

/** Models that have a `companyId` column, with whether it is nullable. */
function modelsWithCompany(): { name: string; nullable: boolean }[] {
  const out: { name: string; nullable: boolean }[] = [];
  for (const m of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
    const f = m[2]!.match(/^\s+companyId\s+String(\?)?\s/m);
    if (f) out.push({ name: m[1]!, nullable: !!f[1] });
  }
  return out;
}

describe('tenant model registry (the tenant boundary on MySQL)', () => {
  it('lists every model that has a companyId column, or exempts it explicitly', () => {
    const missing = modelsWithCompany()
      .map((m) => m.name)
      .filter((n) => !TENANT_MODELS.has(n) && !TENANT_EXEMPT_MODELS.has(n));
    expect(missing).toEqual([]);
  });
  it('does not list models that no longer exist', () => {
    const names = new Set(modelsWithCompany().map((m) => m.name));
    expect([...TENANT_MODELS, ...TENANT_EXEMPT_MODELS].filter((n) => !names.has(n))).toEqual([]);
  });
  it('flags exactly the models whose companyId is nullable', () => {
    const nullable = modelsWithCompany().filter((m) => m.nullable && TENANT_MODELS.has(m.name)).map((m) => m.name).sort();
    expect(nullable).toEqual([...NULLABLE_TENANT_MODELS].sort());
  });
});

describe('scopeArgs', () => {
  const C = '11111111-1111-4111-8111-111111111111';
  const OTHER = '22222222-2222-4222-8222-222222222222';
  it('leaves non-tenant models alone', () => {
    const args = { where: { id: 'x' } };
    expect(scopeArgs('User', 'findMany', args, C)).toBe(args);
  });
  it('ANDs the tenant into reads without dropping the caller filter', () => {
    expect(scopeArgs('Branch', 'findMany', { where: { code: 'HO' } }, C)).toEqual({ where: { code: 'HO', AND: [{ companyId: C }] } });
    expect(scopeArgs('Branch', 'count', undefined, C)).toEqual({ where: { AND: [{ companyId: C }] } });
  });
  it('keeps an existing AND', () => {
    expect(scopeArgs('Branch', 'findFirst', { where: { AND: [{ code: 'a' }] } }, C)).toEqual({ where: { AND: [{ companyId: C }, { code: 'a' }] } });
  });
  it('stamps creates and refuses a foreign company', () => {
    expect(scopeArgs('Branch', 'create', { data: { code: 'a' } }, C)).toEqual({ data: { code: 'a', companyId: C } });
    expect(scopeArgs('Branch', 'createMany', { data: [{ code: 'a' }, { code: 'b', companyId: C }] }, C)).toEqual({
      data: [{ code: 'a', companyId: C }, { code: 'b', companyId: C }],
    });
    expect(() => scopeArgs('Branch', 'create', { data: { companyId: OTHER } }, C)).toThrow(TenantViolationError);
    expect(() => scopeArgs('Branch', 'create', { data: { company: { connect: { id: OTHER } } } }, C)).toThrow(TenantViolationError);
  });
  it('refuses to move a row to another company', () => {
    expect(() => scopeArgs('Branch', 'update', { where: { id: 'x' }, data: { companyId: OTHER } }, C)).toThrow(TenantViolationError);
    expect(() => scopeArgs('Branch', 'updateMany', { where: {}, data: { companyId: OTHER } }, C)).toThrow(TenantViolationError);
  });
  it('lets tenants read system roles (companyId null) but not write them', () => {
    expect(scopeArgs('Role', 'findMany', {}, C)).toEqual({ where: { AND: [{ OR: [{ companyId: C }, { companyId: null }] }] } });
    expect(scopeArgs('Role', 'updateMany', { where: {}, data: {} }, C)).toEqual({ where: { AND: [{ companyId: C }] }, data: {} });
  });
  it('allows platform audit events (companyId null) but never another company', () => {
    expect(scopeArgs('AuditLog', 'createMany', { data: [{ companyId: null }] }, C)).toEqual({ data: [{ companyId: null }] });
    expect(() => scopeArgs('AuditLog', 'createMany', { data: [{ companyId: OTHER }] }, C)).toThrow(TenantViolationError);
  });
  it('refuses operations it does not understand', () => {
    expect(() => scopeArgs('Branch', 'findRaw', {}, C)).toThrow(TenantViolationError);
  });
});
