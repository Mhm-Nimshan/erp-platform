/** DB-level guarantees for the core security tables. Seeds as owner, asserts as the runtime role. */
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { PrismaService } from '../src/database/prisma.service';

const owner = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_MIGRATOR_URL }) });
const app = new PrismaService(process.env.DATABASE_URL);

let a: string;
let b: string;
let userId: string;

async function cleanup() {
  // audit_logs is append-only by design; tests tag rows and the owner role removes them by disabling the trigger.
  await owner.$executeRaw`ALTER TABLE audit_logs DISABLE TRIGGER audit_logs_no_update_delete`;
  await owner.auditLog.deleteMany({ where: { module: 'test' } });
  await owner.$executeRaw`ALTER TABLE audit_logs ENABLE TRIGGER audit_logs_no_update_delete`;
  await owner.userRoleAssignment.deleteMany();
  await owner.rolePermission.deleteMany();
  await owner.role.deleteMany({ where: { name: { startsWith: 'T-' } } });
  await owner.user.deleteMany({ where: { email: { endsWith: '@test.invalid' } } });
  await owner.branch.deleteMany();
  await owner.company.deleteMany();
}

beforeAll(async () => {
  await cleanup();
  a = (await owner.company.create({ data: { name: 'A' } })).id;
  b = (await owner.company.create({ data: { name: 'B' } })).id;
  userId = (await owner.user.create({ data: { email: 'u1@test.invalid', passwordHash: 'x', fullName: 'U1' } })).id;
  await owner.role.create({ data: { companyId: null, name: 'T-System', isSystem: true } });
  await owner.role.create({ data: { companyId: a, name: 'T-A-only' } });
  await owner.role.create({ data: { companyId: b, name: 'T-B-only' } });
});
afterAll(async () => {
  await cleanup();
  await owner.$disconnect();
  await app.$disconnect();
});

describe('users constraints', () => {
  it('rejects non-lowercase email and unknown status', async () => {
    await expect(owner.user.create({ data: { email: 'Mixed@test.invalid', passwordHash: 'x', fullName: 'M' } })).rejects.toThrow();
    await expect(owner.user.create({ data: { email: 'ok@test.invalid', passwordHash: 'x', fullName: 'M', status: 'weird' } })).rejects.toThrow();
  });
  it('rejects duplicate email', async () => {
    await expect(owner.user.create({ data: { email: 'u1@test.invalid', passwordHash: 'x', fullName: 'D' } })).rejects.toThrow();
  });
});

describe('roles row level security', () => {
  const names = (rows: { name: string }[]) => rows.map((r) => r.name).filter((n) => n.startsWith('T-')).sort();

  it('tenant sees system roles plus only its own roles', async () => {
    expect(names(await app.withTenant({ companyId: a }, (tx) => tx.role.findMany()))).toEqual(['T-A-only', 'T-System']);
    expect(names(await app.withTenant({ companyId: b }, (tx) => tx.role.findMany()))).toEqual(['T-B-only', 'T-System']);
  });
  it('with no tenant only system roles are visible (fails closed)', async () => {
    expect(names(await app.role.findMany())).toEqual(['T-System']);
  });
  it('tenant cannot create a system role or a role for another company', async () => {
    await expect(app.withTenant({ companyId: a }, (tx) => tx.role.create({ data: { companyId: null, name: 'T-evil-sys' } }))).rejects.toThrow();
    await expect(app.withTenant({ companyId: a }, (tx) => tx.role.create({ data: { companyId: b, name: 'T-evil-b' } }))).rejects.toThrow();
  });
  it('tenant cannot modify or delete a system role', async () => {
    const upd = await app.withTenant({ companyId: a }, (tx) => tx.role.updateMany({ where: { name: 'T-System' }, data: { name: 'T-Hacked' } }));
    const del = await app.withTenant({ companyId: a }, (tx) => tx.role.deleteMany({ where: { name: 'T-System' } }));
    expect(upd.count + del.count).toBe(0);
  });
  it('role names are unique per company, and system names unique globally', async () => {
    await expect(owner.role.create({ data: { companyId: a, name: 'T-A-only' } })).rejects.toThrow();
    await expect(owner.role.create({ data: { companyId: null, name: 'T-System' } })).rejects.toThrow();
    await expect(owner.role.create({ data: { companyId: b, name: 'T-A-only' } })).resolves.toBeTruthy(); // same name, other company is fine
    await owner.role.deleteMany({ where: { companyId: b, name: 'T-A-only' } });
  });
});

describe('user_role_assignments uniqueness', () => {
  it('prevents duplicate all-branch assignments despite NULL branch', async () => {
    const role = await owner.role.findFirstOrThrow({ where: { name: 'T-A-only' } });
    await owner.userRoleAssignment.create({ data: { userId, roleId: role.id, companyId: a, branchId: null } });
    await expect(owner.userRoleAssignment.create({ data: { userId, roleId: role.id, companyId: a, branchId: null } })).rejects.toThrow();
  });
});

describe('audit_logs is append-only and tenant-scoped', () => {
  const entry = (companyId: string | null) => ({ companyId, userId, module: 'test', action: 'create', entityType: 'thing', entityId: '1' });
  let rowId: string;

  it('runtime role can insert for its tenant and for platform-level (no company) events', async () => {
    rowId = (await app.withTenant({ companyId: a }, (tx) => tx.auditLog.create({ data: entry(a) }))).id;
    // Platform-level rows are not readable by tenants, so insert WITHOUT RETURNING (createMany); create() would fail the SELECT policy.
    await app.withTenant({ companyId: a }, (tx) => tx.auditLog.createMany({ data: [entry(null)] }));
  });
  it('runtime role cannot insert an audit row for another tenant', async () => {
    await expect(app.withTenant({ companyId: a }, (tx) => tx.auditLog.create({ data: entry(b) }))).rejects.toThrow();
  });
  it('tenant can read only its own audit rows', async () => {
    const mine = await app.withTenant({ companyId: a }, (tx) => tx.auditLog.findMany({ where: { module: 'test' } }));
    const theirs = await app.withTenant({ companyId: b }, (tx) => tx.auditLog.findMany({ where: { module: 'test' } }));
    expect(mine.length).toBeGreaterThan(0);
    expect(theirs).toHaveLength(0);
  });
  it('runtime role cannot update or delete (privilege revoked)', async () => {
    await expect(app.withTenant({ companyId: a }, (tx) => tx.auditLog.update({ where: { id: rowId }, data: { action: 'tampered' } }))).rejects.toThrow();
    await expect(app.withTenant({ companyId: a }, (tx) => tx.auditLog.delete({ where: { id: rowId } }))).rejects.toThrow();
  });
  it('even the table owner is blocked by the trigger', async () => {
    await expect(owner.auditLog.update({ where: { id: rowId }, data: { action: 'tampered' } })).rejects.toThrow(/append-only/);
    await expect(owner.auditLog.delete({ where: { id: rowId } })).rejects.toThrow(/append-only/);
    await expect(owner.$executeRaw`TRUNCATE audit_logs`).rejects.toThrow(/append-only/);
  });
});
