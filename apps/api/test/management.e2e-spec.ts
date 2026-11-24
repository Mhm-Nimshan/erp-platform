import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaClient } from '../src/generated/prisma/client';
import { PasswordService } from '../src/modules/auth/password.service';
import { seedPermissionsAndRoles } from '../src/modules/rbac/seed';

const PASSWORD = 'Correct-Horse-Battery-9';
const owner = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_MIGRATOR_URL }) });
const passwords = new PasswordService();
const email = (n: string) => `${n}@mgmt.invalid`;

let app: INestApplication;
let A: string;
let B: string;
let branchA: string;
let delegateRoleId: string;
let basicRoleId: string;
let sysRole: Map<string, string>;

async function cleanup() {
  const users = await owner.user.findMany({ where: { email: { endsWith: '@mgmt.invalid' } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const companies = await owner.company.findMany({ where: { name: { startsWith: 'MgmtTest' } }, select: { id: true } });
  const cids = companies.map((c) => c.id);
  await owner.userSession.deleteMany({ where: { userId: { in: ids } } });
  await owner.userRoleAssignment.deleteMany({ where: { OR: [{ userId: { in: ids } }, { companyId: { in: cids } }] } });
  await owner.user.deleteMany({ where: { id: { in: ids } } });
  await owner.branch.deleteMany({ where: { companyId: { in: cids } } });
  await owner.role.deleteMany({ where: { companyId: { in: cids } } });
  await owner.company.deleteMany({ where: { id: { in: cids } } });
}

async function makeUser(name: string, grants: { company: string; roleId: string; branchId?: string }[]) {
  const user = await owner.user.create({ data: { email: email(name), fullName: name, passwordHash: await passwords.hash(PASSWORD) } });
  for (const g of grants) {
    await owner.userRoleAssignment.create({ data: { userId: user.id, roleId: g.roleId, companyId: g.company, branchId: g.branchId ?? null } });
  }
  return user;
}

async function customRole(companyId: string, name: string, keys: string[]) {
  const role = await owner.role.create({ data: { companyId, name } });
  const perms = await owner.permission.findMany({ where: { key: { in: keys } } });
  await owner.rolePermission.createMany({ data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })) });
  return role.id;
}

beforeAll(async () => {
  await cleanup();
  sysRole = await seedPermissionsAndRoles(owner);
  A = (await owner.company.create({ data: { name: 'MgmtTest A' } })).id;
  B = (await owner.company.create({ data: { name: 'MgmtTest B' } })).id;
  branchA = (await owner.branch.create({ data: { companyId: A, code: 'HO', name: 'Head Office' } })).id;
  delegateRoleId = await customRole(A, 'T-Delegate', [
    'roles.view', 'roles.manage', 'users.view', 'users.create', 'users.update', 'users.deactivate', 'branches.manage',
  ]);
  basicRoleId = await customRole(A, 'T-Basic', ['users.view']);

  await makeUser('admin', [{ company: A, roleId: sysRole.get('Company Admin')! }]);
  await makeUser('adminb', [{ company: B, roleId: sysRole.get('Company Admin')! }]);
  await makeUser('delegate', [{ company: A, roleId: delegateRoleId }]);
  await makeUser('cashier', [{ company: A, roleId: sysRole.get('Cashier')!, branchId: branchA }]);
  await makeUser('super', [{ company: A, roleId: sysRole.get('Super Admin')! }]);
  await makeUser('target', [{ company: A, roleId: sysRole.get('Employee')! }]);

  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  configureApp(app, ['http://localhost:3000']);
  await app.init();
});

afterAll(async () => {
  await cleanup();
  await app.close();
  await owner.$disconnect();
});

async function as(who: string, companyId?: string) {
  const agent = request.agent(app.getHttpServer());
  const res = await agent.post('/api/v1/auth/login').send({ email: email(who), password: PASSWORD, companyId });
  expect(res.status).toBe(200);
  const csrf = /erp_csrf=([^;]*)/.exec((res.headers['set-cookie'] as unknown as string[]).join(';'))![1]!;
  const api = '/api/v1';
  return {
    agent, csrf,
    get: (u: string) => agent.get(api + u),
    post: (u: string, b: object = {}) => agent.post(api + u).set('x-csrf-token', csrf).send(b),
    patch: (u: string, b: object) => agent.patch(api + u).set('x-csrf-token', csrf).send(b),
    del: (u: string) => agent.delete(api + u).set('x-csrf-token', csrf),
  };
}

describe('authorization', () => {
  it('denies management endpoints without the permission, and without a session', async () => {
    const cashier = await as('cashier');
    for (const url of ['/branches', '/roles', '/users', '/audit-logs', '/permissions']) {
      expect((await cashier.get(url)).status).toBe(403);
    }
    expect((await request(app.getHttpServer()).get('/api/v1/users')).status).toBe(401);
  });
});

describe('branches', () => {
  it('creates, lists with pagination/sort/search, updates with optimistic locking, and deactivates', async () => {
    const admin = await as('admin');
    const created = await admin.post('/branches', { code: 'COL', name: 'Colombo' });
    expect(created.status).toBe(201);
    const b = created.body.data;
    expect(b).toMatchObject({ code: 'COL', isActive: true, version: 1 });

    expect((await admin.post('/branches', { code: 'COL', name: 'Dup' })).status).toBe(409);
    expect((await admin.post('/branches', { code: 'bad code!', name: 'x' })).status).toBe(400);

    await admin.post('/branches', { code: 'KDY', name: 'Kandy' });
    const list = await admin.get('/branches?pageSize=2&page=1&sort=-code');
    expect(list.status).toBe(200);
    expect(list.body.meta).toMatchObject({ page: 1, pageSize: 2, total: 3, totalPages: 2, sort: '-code' });
    expect(list.body.data.map((x: { code: string }) => x.code)).toEqual(['KDY', 'HO']);
    expect((await admin.get('/branches?q=colo')).body.data).toHaveLength(1);
    const badSort = await admin.get('/branches?sort=passwordHash');
    expect(badSort.status).toBe(400);
    expect((await admin.get('/branches?pageSize=1000')).status).toBe(400);

    const upd = await admin.patch(`/branches/${b.id}`, { version: 1, name: 'Colombo Fort' });
    expect(upd.body.data).toMatchObject({ name: 'Colombo Fort', version: 2 });
    const stale = await admin.patch(`/branches/${b.id}`, { version: 1, name: 'Stale' });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_MISMATCH');

    const del = await admin.del(`/branches/${b.id}`);
    expect(del.status).toBe(200);
    expect(del.body.data.isActive).toBe(false);
    expect((await admin.get('/branches?isActive=true')).body.data.every((x: { isActive: boolean }) => x.isActive)).toBe(true);
  });

  it('is isolated per company', async () => {
    const adminB = await as('adminb');
    const ids = (await adminB.get('/branches')).body.data.map((x: { id: string }) => x.id);
    expect(ids).not.toContain(branchA);
    expect((await adminB.get(`/branches/${branchA}`)).status).toBe(404);
    expect((await adminB.patch(`/branches/${branchA}`, { version: 1, name: 'hijack' })).status).toBe(404);
    expect((await adminB.del(`/branches/${branchA}`)).status).toBe(404);
    expect((await owner.branch.findUniqueOrThrow({ where: { id: branchA } })).name).toBe('Head Office');
  });
});

describe('roles', () => {
  it('lists system roles with permissions and the permission catalogue', async () => {
    const admin = await as('admin');
    const roles = (await admin.get('/roles?pageSize=100')).body.data as { name: string; isSystem: boolean; permissionKeys: string[] }[];
    expect(roles.find((r) => r.name === 'Cashier')).toMatchObject({ isSystem: true });
    expect(roles.find((r) => r.name === 'Cashier')!.permissionKeys).toContain('pos.sales.create');
    const perms = (await admin.get('/permissions')).body.data as { key: string }[];
    expect(perms.map((p) => p.key)).toContain('payroll.approve');
  });

  it('creates company roles but blocks privilege escalation and unknown permissions', async () => {
    const delegate = await as('delegate');
    const ok = await delegate.post('/roles', { name: 'Viewer', permissionKeys: ['users.view'] });
    expect(ok.status).toBe(201);
    expect(ok.body.data).toMatchObject({ isSystem: false, companyId: A, permissionKeys: ['users.view'] });

    const esc = await delegate.post('/roles', { name: 'Sneaky', permissionKeys: ['users.view', 'payroll.approve'] });
    expect(esc.status).toBe(403);
    expect(esc.body.error.code).toBe('PRIVILEGE_ESCALATION');

    const unknown = await (await as('admin')).post('/roles', { name: 'Ghost', permissionKeys: ['nope.nothing'] });
    expect(unknown.status).toBe(422);
    expect(unknown.body.error.code).toBe('UNKNOWN_PERMISSION');
    expect((await delegate.post('/roles', { name: 'Viewer', permissionKeys: [] })).status).toBe(409); // duplicate name
  });

  it('protects system roles, roles you hold, and roles in use', async () => {
    const admin = await as('admin');
    const sys = await admin.patch(`/roles/${sysRole.get('Cashier')}`, { name: 'Hacked' });
    expect(sys.status).toBe(422);
    expect(sys.body.error.code).toBe('SYSTEM_ROLE_READONLY');
    expect((await admin.del(`/roles/${sysRole.get('Cashier')}`)).body.error.code).toBe('SYSTEM_ROLE_READONLY');

    const delegate = await as('delegate');
    const self = await delegate.patch(`/roles/${delegateRoleId}`, { permissionKeys: ['roles.manage', 'payroll.approve'] });
    expect(self.status).toBe(422);
    expect(self.body.error.code).toBe('SELF_MODIFICATION');

    expect((await admin.del(`/roles/${delegateRoleId}`)).body.error.code).toBe('ROLE_IN_USE');

    const made = (await admin.post('/roles', { name: 'Temp', permissionKeys: ['users.view'] })).body.data;
    const edited = await admin.patch(`/roles/${made.id}`, { name: 'Temp2', permissionKeys: ['users.view', 'users.update'] });
    expect(edited.body.data).toMatchObject({ name: 'Temp2', permissionKeys: ['users.update', 'users.view'] });
    expect((await admin.del(`/roles/${made.id}`)).status).toBe(200);
    expect((await admin.get(`/roles/${made.id}`)).status).toBe(404);
  });

  it('hides other companies\' roles', async () => {
    const adminB = await as('adminb');
    expect((await adminB.get(`/roles/${delegateRoleId}`)).status).toBe(404);
    const names = (await adminB.get('/roles?pageSize=100')).body.data.map((r: { name: string }) => r.name);
    expect(names).not.toContain('T-Delegate');
    expect((await adminB.patch(`/roles/${delegateRoleId}`, { name: 'xx' })).status).toBe(404);
  });
});

describe('users', () => {
  it('creates a user who can sign in, with policy, uniqueness and scope checks', async () => {
    const admin = await as('admin');
    const body = { email: 'New.Hire@mgmt.invalid', fullName: 'New Hire', password: 'Sturdy-Pass-Phrase-77', roleId: sysRole.get('Cashier'), branchId: branchA };
    const created = await admin.post('/users', body);
    expect(created.status).toBe(201);
    expect(created.body.data.email).toBe('new.hire@mgmt.invalid');
    expect(JSON.stringify(created.body)).not.toMatch(/passwordHash|argon2/);
    expect(created.body.data.roles[0]).toMatchObject({ roleName: 'Cashier', branchId: branchA });

    const newbie = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email: 'new.hire@mgmt.invalid', password: 'Sturdy-Pass-Phrase-77' });
    expect(newbie.status).toBe(200);

    expect((await admin.post('/users', body)).status).toBe(409);
    const weak = await admin.post('/users', { ...body, email: 'weak@mgmt.invalid', password: 'password1234' });
    expect(weak.status).toBe(400);
    expect(weak.body.error.details[0].field).toBe('password');
    expect((await admin.post('/users', { ...body, email: 'short@mgmt.invalid', password: 'short' })).status).toBe(400);
    expect((await admin.post('/users', { ...body, email: 'nb@mgmt.invalid', branchId: '00000000-0000-7000-8000-000000000000' })).body.error.code).toBe('BRANCH_NOT_FOUND');
    expect((await admin.post('/users', { ...body, email: 'nr@mgmt.invalid', roleId: '00000000-0000-7000-8000-000000000000' })).body.error.code).toBe('ROLE_NOT_FOUND');
  });

  it('prevents creating users more powerful than the creator', async () => {
    const delegate = await as('delegate');
    const res = await delegate.post('/users', {
      email: 'boss@mgmt.invalid', fullName: 'Boss', password: 'Sturdy-Pass-Phrase-77', roleId: sysRole.get('Company Admin'),
    });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('PRIVILEGE_ESCALATION');
    expect(await owner.user.findUnique({ where: { email: 'boss@mgmt.invalid' } })).toBeNull(); // rolled back
    const ok = await delegate.post('/users', {
      email: 'basic@mgmt.invalid', fullName: 'Basic', password: 'Sturdy-Pass-Phrase-77', roleId: basicRoleId,
    });
    expect(ok.status).toBe(201);
  });

  it('lists, searches and scopes users per company', async () => {
    const admin = await as('admin');
    const page = await admin.get('/users?pageSize=3&sort=email');
    expect(page.body.meta.total).toBeGreaterThanOrEqual(6);
    expect(page.body.data).toHaveLength(3);
    expect((await admin.get('/users?q=delegate')).body.data.map((u: { email: string }) => u.email)).toEqual([email('delegate')]);
    expect((await admin.get('/users?sort=passwordHash')).status).toBe(400);

    const adminB = await as('adminb');
    const emails = (await adminB.get('/users?pageSize=100')).body.data.map((u: { email: string }) => u.email);
    expect(emails).toEqual([email('adminb')]);
    const targetId = (await owner.user.findUniqueOrThrow({ where: { email: email('target') } })).id;
    expect((await adminB.get(`/users/${targetId}`)).status).toBe(404);
    expect((await adminB.patch(`/users/${targetId}`, { version: 1, fullName: 'xx' })).status).toBe(404);
    expect((await adminB.post(`/users/${targetId}/remove-access`)).status).toBe(404);
    expect((await adminB.post(`/users/${targetId}/assignments`, { roleId: sysRole.get('Employee') })).status).toBe(404);
  });

  it('updates with optimistic locking', async () => {
    const admin = await as('admin');
    const t = (await admin.get(`/users?q=${email('target')}`)).body.data[0];
    const ok = await admin.patch(`/users/${t.id}`, { version: t.version, fullName: 'Renamed Target' });
    expect(ok.body.data).toMatchObject({ fullName: 'Renamed Target', version: t.version + 1 });
    expect((await admin.patch(`/users/${t.id}`, { version: t.version, fullName: 'Stale' })).body.error.code).toBe('VERSION_MISMATCH');
    expect((await admin.patch(`/users/${t.id}`, { version: t.version + 1, passwordHash: 'x' })).status).toBe(400); // not whitelisted
  });

  it('manages role assignments with no self-edits, no duplicates, no demoting superiors', async () => {
    const admin = await as('admin');
    const t = (await admin.get(`/users?q=${email('target')}`)).body.data[0];
    const added = await admin.post(`/users/${t.id}/assignments`, { roleId: sysRole.get('HR Officer') });
    expect(added.status).toBe(201);
    expect(added.body.data.roles.map((r: { roleName: string }) => r.roleName).sort()).toEqual(['Employee', 'HR Officer']);
    expect((await admin.post(`/users/${t.id}/assignments`, { roleId: sysRole.get('HR Officer') })).status).toBe(409);

    const assignment = added.body.data.roles.find((r: { roleName: string }) => r.roleName === 'HR Officer').assignmentId;
    const removed = await admin.del(`/users/${t.id}/assignments/${assignment}`);
    expect(removed.body.data.roles).toHaveLength(1);
    expect((await admin.del(`/users/${t.id}/assignments/${assignment}`)).status).toBe(404);

    const me = (await admin.get('/auth/me')).body.data.user.id;
    expect((await admin.post(`/users/${me}/assignments`, { roleId: sysRole.get('Super Admin') })).body.error.code).toBe('SELF_MODIFICATION');

    // a delegate cannot strip a Company Admin of their role
    const delegate = await as('delegate');
    const adminUser = (await admin.get(`/users?q=${email('admin')}`)).body.data[0];
    const res = await delegate.del(`/users/${adminUser.id}/assignments/${adminUser.roles[0].assignmentId}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('PRIVILEGE_ESCALATION');
  });

  it('removes access for this company only and ends their sessions there', async () => {
    const victimUser = await makeUser('victim', [
      { company: A, roleId: sysRole.get('Employee')! },
      { company: B, roleId: sysRole.get('Employee')! },
    ]);
    const victimA = await as('victim', A);
    expect((await victimA.get('/auth/me')).status).toBe(200);

    const admin = await as('admin');
    const delegate = await as('delegate');
    expect((await admin.post(`/users/${(await owner.user.findUniqueOrThrow({ where: { email: email('admin') } })).id}/remove-access`)).body.error.code).toBe('SELF_MODIFICATION');
    // delegate may not remove a user holding permissions the delegate lacks (Employee: leave.apply)
    expect((await delegate.post(`/users/${victimUser.id}/remove-access`)).status).toBe(403);

    expect((await admin.post(`/users/${victimUser.id}/remove-access`)).status).toBe(200);
    expect((await victimA.get('/auth/me')).status).toBe(401); // session revoked
    expect(await owner.userRoleAssignment.count({ where: { userId: victimUser.id, companyId: A } })).toBe(0);
    expect(await owner.userRoleAssignment.count({ where: { userId: victimUser.id, companyId: B } })).toBe(1); // other company untouched
    const victimB = await as('victim', B);
    expect((await victimB.get('/auth/me')).status).toBe(200);
  });
});

describe('companies', () => {
  it('lets anyone read the active company, but only authorised users edit it', async () => {
    const cashier = await as('cashier');
    expect((await cashier.get('/companies/current')).body.data).toMatchObject({ id: A, name: 'MgmtTest A', baseCurrency: 'LKR' });
    expect((await cashier.patch('/companies/current', { name: 'x' })).status).toBe(403);

    const admin = await as('admin');
    expect((await admin.patch('/companies/current', { timezone: 'Mars/Olympus' })).status).toBe(400);
    expect((await admin.patch('/companies/current', { baseCurrency: 'USD' })).status).toBe(400); // currency is immutable
    const ok = await admin.patch('/companies/current', { name: 'MgmtTest A Renamed', timezone: 'Asia/Colombo' });
    expect(ok.body.data.name).toBe('MgmtTest A Renamed');
    await admin.patch('/companies/current', { name: 'MgmtTest A' });
  });

  it('only platform admins can list and create companies; the creator becomes its admin', async () => {
    const admin = await as('admin');
    expect((await admin.get('/companies')).status).toBe(403);
    expect((await admin.post('/companies', { name: 'MgmtTest Nope' })).status).toBe(403);

    const sup = await as('super');
    expect((await sup.post('/companies', { name: 'X', baseCurrency: 'lkr' })).status).toBe(400);
    const created = await sup.post('/companies', { name: 'MgmtTest New Co', baseCurrency: 'USD', timezone: 'Asia/Colombo' });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ baseCurrency: 'USD' });
    const newId = created.body.data.id;
    expect((await sup.get('/companies?q=MgmtTest New')).body.data.map((c: { id: string }) => c.id)).toContain(newId);

    const switched = await sup.post('/auth/switch-company', { companyId: newId });
    expect(switched.status).toBe(200);
    expect((await sup.get('/branches')).body.data.map((b: { code: string }) => b.code)).toEqual(['HO']);
    expect((await sup.get('/audit-logs')).body.data.some((r: { action: string }) => r.action === 'create')).toBe(true);
  });
});

describe('audit trail of management actions', () => {
  it('records who changed what, paginates by cursor, and verifies', async () => {
    const admin = await as('admin');
    await admin.post('/branches', { code: 'AUD', name: 'Audited' });
    const logs = await admin.get('/audit-logs?limit=2&module=branches');
    expect(logs.status).toBe(200);
    expect(logs.body.data.length).toBeGreaterThan(0);
    expect(logs.body.data[0]).toMatchObject({ module: 'branches', action: expect.any(String), entityType: 'branch' });
    expect(logs.body.data[0].userId).toBeTruthy();
    expect(logs.body.data[0].correlationId).toBeTruthy();

    const first = await admin.get('/audit-logs?limit=2');
    expect(first.body.data).toHaveLength(2);
    expect(first.body.meta.nextCursor).toBeTruthy();
    const second = await admin.get(`/audit-logs?limit=2&cursor=${first.body.meta.nextCursor}`);
    expect(second.body.data[0].seq).toBeLessThan(first.body.data[1].seq);

    expect((await admin.get('/audit-logs/verify')).body.data).toMatchObject({ ok: true });
    expect((await admin.get('/audit-logs?limit=500')).status).toBe(400);
  });

  it('never shows another company\'s audit rows', async () => {
    const adminB = await as('adminb');
    const rows = (await adminB.get('/audit-logs?limit=100')).body.data as { module: string; entityType: string }[];
    expect(rows.every((r) => r.module === 'auth' || r.entityType !== 'branch')).toBe(true); // B has no branch changes
    const verify = await adminB.get('/audit-logs/verify');
    expect(verify.body.data.ok).toBe(true);
  });
});
