/**
 * Tenant isolation. MySQL/MariaDB have no row level security, so isolation is applied by PrismaService.withTenant
 * (src/database/tenant-scope.ts). These tests prove the boundary through the real client and a real database.
 */
import { createOwnerClient } from '../src/database/owner-client';
import { PrismaService } from '../src/database/prisma.service';
import { TenantViolationError } from '../src/database/tenant-scope';

const owner = createOwnerClient();
const app = new PrismaService(process.env.DATABASE_URL);

let a: string;
let b: string;
let bBranchId: string;

beforeAll(async () => {
  await owner.branch.deleteMany();
  await owner.company.deleteMany();
  a = (await owner.company.create({ data: { name: 'Company A' } })).id;
  b = (await owner.company.create({ data: { name: 'Company B' } })).id;
  await owner.branch.createMany({
    data: [
      { companyId: a, code: 'HO', name: 'A head office' },
      { companyId: a, code: 'B1', name: 'A branch 1' },
      { companyId: b, code: 'HO', name: 'B head office' },
    ],
  });
  bBranchId = (await owner.branch.findFirstOrThrow({ where: { companyId: b } })).id;
});

afterAll(async () => {
  await owner.branch.deleteMany();
  await owner.company.deleteMany();
  await owner.$disconnect();
  await app.$disconnect();
});

describe('tenant isolation', () => {
  it('shows only the active tenant rows', async () => {
    const rowsA = await app.withTenant({ companyId: a }, (tx) => tx.branch.findMany());
    const rowsB = await app.withTenant({ companyId: b }, (tx) => tx.branch.findMany());
    expect(rowsA).toHaveLength(2);
    expect(rowsA.every((r) => r.companyId === a)).toBe(true);
    expect(rowsB).toHaveLength(1);
  });

  it('applies to counts and aggregates as well', async () => {
    expect(await app.withTenant({ companyId: a }, (tx) => tx.branch.count())).toBe(2);
    expect(await app.withTenant({ companyId: b }, (tx) => tx.branch.count())).toBe(1);
  });

  it('still combines with the caller filters instead of replacing them', async () => {
    const rows = await app.withTenant({ companyId: a }, (tx) => tx.branch.findMany({ where: { code: 'B1' } }));
    expect(rows.map((r) => r.code)).toEqual(['B1']);
    // asking for the other tenant explicitly yields nothing, not that tenant's rows
    const none = await app.withTenant({ companyId: a }, (tx) => tx.branch.findMany({ where: { companyId: b } }));
    expect(none).toHaveLength(0);
  });

  it('cannot read another tenant row by id', async () => {
    const leaked = await app.withTenant({ companyId: a }, (tx) => tx.branch.findUnique({ where: { id: bBranchId } }));
    expect(leaked).toBeNull();
    const leaked2 = await app.withTenant({ companyId: a }, (tx) => tx.branch.findFirst({ where: { id: bBranchId } }));
    expect(leaked2).toBeNull();
  });

  it('rejects inserting a row for another tenant', async () => {
    await expect(
      app.withTenant({ companyId: a }, (tx) => tx.branch.create({ data: { companyId: b, code: 'X', name: 'evil' } })),
    ).rejects.toBeInstanceOf(TenantViolationError);
    await expect(
      app.withTenant({ companyId: a }, (tx) => tx.branch.createMany({ data: [{ companyId: b, code: 'Y', name: 'evil' }] })),
    ).rejects.toBeInstanceOf(TenantViolationError);
  });

  it('stamps the active tenant on creates that omit it', async () => {
    const row = await app.withTenant({ companyId: a }, (tx) =>
      tx.branch.create({ data: { code: 'AUTO', name: 'auto' } as never }),
    );
    expect(row.companyId).toBe(a);
    await owner.branch.delete({ where: { id: row.id } });
  });

  it('cannot update or delete another tenant rows', async () => {
    const upd = await app.withTenant({ companyId: a }, (tx) => tx.branch.updateMany({ where: { companyId: b }, data: { name: 'hacked' } }));
    const del = await app.withTenant({ companyId: a }, (tx) => tx.branch.deleteMany({ where: { companyId: b } }));
    expect(upd.count).toBe(0);
    expect(del.count).toBe(0);
    expect(await owner.branch.count({ where: { companyId: b } })).toBe(1);
    await expect(
      app.withTenant({ companyId: a }, (tx) => tx.branch.update({ where: { id: bBranchId }, data: { name: 'hacked' } })),
    ).rejects.toThrow();
    await expect(
      app.withTenant({ companyId: a }, (tx) => tx.branch.delete({ where: { id: bBranchId } })),
    ).rejects.toThrow();
    expect((await owner.branch.findUniqueOrThrow({ where: { id: bBranchId } })).name).toBe('B head office');
  });

  it('cannot move a row to another tenant', async () => {
    const own = await app.withTenant({ companyId: a }, (tx) => tx.branch.findFirstOrThrow());
    await expect(
      app.withTenant({ companyId: a }, (tx) => tx.branch.update({ where: { id: own.id }, data: { companyId: b } })),
    ).rejects.toBeInstanceOf(TenantViolationError);
  });

  it('scopes upsert on both the lookup and the create', async () => {
    const created = await app.withTenant({ companyId: a }, (tx) =>
      tx.branch.upsert({ where: { companyId_code: { companyId: a, code: 'UP' } }, update: { name: 'u2' }, create: { companyId: a, code: 'UP', name: 'u1' } }),
    );
    expect(created.companyId).toBe(a);
    await expect(
      app.withTenant({ companyId: a }, (tx) =>
        tx.branch.upsert({ where: { companyId_code: { companyId: b, code: 'HO' } }, update: { name: 'x' }, create: { companyId: b, code: 'HO', name: 'x' } }),
      ),
    ).rejects.toThrow();
    await owner.branch.delete({ where: { id: created.id } });
  });

  it('does not leak tenant between concurrent requests on a small pool', async () => {
    const results = await Promise.all(
      Array.from({ length: 60 }, (_, i) => {
        const id = i % 2 === 0 ? a : b;
        return app.withTenant({ companyId: id }, async (tx) => (await tx.branch.findMany()).map((r) => r.companyId)).then((ids) => ({ id, ids }));
      }),
    );
    for (const r of results) expect(r.ids.every((x) => x === r.id)).toBe(true);
  });

  it('lets every tenant read system roles but only write its own', async () => {
    const sys = await owner.role.create({ data: { name: 'ZZ System Role', companyId: null, isSystem: true } });
    try {
      const seen = await app.withTenant({ companyId: a }, (tx) => tx.role.findMany({ where: { name: 'ZZ System Role' } }));
      expect(seen).toHaveLength(1);
      const upd = await app.withTenant({ companyId: a }, (tx) => tx.role.updateMany({ where: { name: 'ZZ System Role' }, data: { name: 'renamed' } }));
      expect(upd.count).toBe(0);
    } finally {
      await owner.role.delete({ where: { id: sys.id } });
    }
  });

  it('rejects a malformed tenant id before touching the database', async () => {
    await expect(app.withTenant({ companyId: "x'; drop table branches;--" }, async () => 1)).rejects.toThrow('Invalid tenant context');
  });
});
