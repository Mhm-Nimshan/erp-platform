/**
 * Spike: proves tenant isolation by PostgreSQL RLS through Prisma + pg adapter.
 * Requires the docker compose Postgres with migrations applied.
 * Seeds via the owner connection, then reads/writes via the runtime (erp_app) connection.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { PrismaService } from '../src/database/prisma.service';

const owner = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_MIGRATOR_URL }),
});
const app = new PrismaService(process.env.DATABASE_URL);

let a: string;
let b: string;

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
});

afterAll(async () => {
  await owner.branch.deleteMany();
  await owner.company.deleteMany();
  await owner.$disconnect();
  await app.$disconnect();
});

describe('row level security', () => {
  it('returns no rows when tenant is not set (fails closed)', async () => {
    expect(await app.branch.findMany()).toHaveLength(0);
  });

  it('shows only the active tenant rows', async () => {
    const rowsA = await app.withTenant({ companyId: a }, (tx) => tx.branch.findMany());
    const rowsB = await app.withTenant({ companyId: b }, (tx) => tx.branch.findMany());
    expect(rowsA).toHaveLength(2);
    expect(rowsA.every((r) => r.companyId === a)).toBe(true);
    expect(rowsB).toHaveLength(1);
  });

  it('cannot read another tenant row by id', async () => {
    const [bRow] = await app.withTenant({ companyId: b }, (tx) => tx.branch.findMany());
    const leaked = await app.withTenant({ companyId: a }, (tx) =>
      tx.branch.findUnique({ where: { id: bRow!.id } }),
    );
    expect(leaked).toBeNull();
  });

  it('rejects inserting a row for another tenant', async () => {
    await expect(
      app.withTenant({ companyId: a }, (tx) =>
        tx.branch.create({ data: { companyId: b, code: 'X', name: 'evil' } }),
      ),
    ).rejects.toThrow();
  });

  it('cannot update or delete another tenant rows', async () => {
    const upd = await app.withTenant({ companyId: a }, (tx) =>
      tx.branch.updateMany({ where: { companyId: b }, data: { name: 'hacked' } }),
    );
    const del = await app.withTenant({ companyId: a }, (tx) =>
      tx.branch.deleteMany({ where: { companyId: b } }),
    );
    expect(upd.count).toBe(0);
    expect(del.count).toBe(0);
    expect(await owner.branch.count({ where: { companyId: b } })).toBe(1);
  });

  it('does not leak tenant between concurrent requests on a small pool', async () => {
    const results = await Promise.all(
      Array.from({ length: 60 }, (_, i) => {
        const id = i % 2 === 0 ? a : b;
        return app
          .withTenant({ companyId: id }, async (tx) => (await tx.branch.findMany()).map((r) => r.companyId))
          .then((ids) => ({ id, ids }));
      }),
    );
    for (const r of results) expect(r.ids.every((x) => x === r.id)).toBe(true);
  });

  it('rejects a malformed tenant id before touching the database', async () => {
    await expect(app.withTenant({ companyId: "x'; drop table branches;--" }, async () => 1)).rejects.toThrow(
      'Invalid tenant context',
    );
  });
});
