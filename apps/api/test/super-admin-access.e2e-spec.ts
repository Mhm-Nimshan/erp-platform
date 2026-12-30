/** Super Admin access control: editing system roles, per-user permission exceptions, and the limits on both. */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { createOwnerClient } from '../src/database/owner-client';
import { PasswordService } from '../src/modules/auth/password.service';
import { ALL_PERMISSION_KEYS, ROLE_TEMPLATES } from '../src/modules/rbac/permissions.catalogue';
import { seedPermissionsAndRoles } from '../src/modules/rbac/seed';

const PASSWORD = 'Correct-Horse-Battery-9';
const owner = createOwnerClient();
const email = (n: string) => `${n}@superacc.invalid`;

let app: INestApplication;
let A: string;
let B: string;
let roles: Map<string, string>;
const users: Record<string, string> = {};

/** System roles are shared with every other suite: always leave them at their defaults. */
async function restoreSystemRoles() {
  await owner.role.updateMany({ where: { companyId: null }, data: { customizedAt: null } });
  roles = await seedPermissionsAndRoles(owner);
}

async function cleanup() {
  const ids = (await owner.user.findMany({ where: { email: { endsWith: '@superacc.invalid' } }, select: { id: true } })).map((u) => u.id);
  const cids = (await owner.company.findMany({ where: { name: { startsWith: 'SuperAccTest' } }, select: { id: true } })).map((c) => c.id);
  await owner.userSession.deleteMany({ where: { userId: { in: ids } } });
  await owner.userPermissionOverride.deleteMany({ where: { companyId: { in: cids } } });
  await owner.userRoleAssignment.deleteMany({ where: { OR: [{ userId: { in: ids } }, { companyId: { in: cids } }] } });
  await owner.user.deleteMany({ where: { id: { in: ids } } });
  await owner.branch.deleteMany({ where: { companyId: { in: cids } } });
  await owner.role.deleteMany({ where: { companyId: { in: cids } } });
  await owner.company.deleteMany({ where: { id: { in: cids } } });
}

async function makeUser(name: string, grants: [company: string, role: string][]) {
  const u = await owner.user.create({ data: { email: email(name), fullName: name, passwordHash: await new PasswordService().hash(PASSWORD) } });
  for (const [companyId, role] of grants) await owner.userRoleAssignment.create({ data: { userId: u.id, roleId: roles.get(role)!, companyId } });
  users[name] = u.id;
}

beforeAll(async () => {
  await cleanup();
  await restoreSystemRoles();
  A = (await owner.company.create({ data: { name: 'SuperAccTest A' } })).id;
  B = (await owner.company.create({ data: { name: 'SuperAccTest B' } })).id;
  await makeUser('super', [[A, 'Super Admin']]);
  await makeUser('super2', [[A, 'Super Admin']]);
  await makeUser('owner', [[A, 'Company Admin'], [A, 'Super Admin']]); // what the bootstrap creates
  await makeUser('admin', [[A, 'Company Admin']]);
  await makeUser('cashier', [[A, 'Cashier'], [B, 'Cashier']]);
  await makeUser('elevated', [[A, 'Employee']]);
  await makeUser('leaver', [[A, 'Employee']]);
  await makeUser('outsider', [[B, 'Employee']]);

  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  configureApp(app, ['http://localhost:3000']);
  await app.init();
});

afterAll(async () => {
  await cleanup();
  await restoreSystemRoles();
  await app?.close();
  await owner.$disconnect();
});

async function as(who: string, companyId = A) {
  const agent = request.agent(app.getHttpServer());
  const res = await agent.post('/api/v1/auth/login').send({ email: email(who), password: PASSWORD, companyId });
  expect(res.status).toBe(200);
  const csrf = /(?:^|; )erp_csrf=([^;]*)/.exec((res.headers['set-cookie'] as unknown as string[]).join('; '))![1]!;
  const api = '/api/v1';
  return {
    get: (u: string) => agent.get(api + u),
    post: (u: string, b: object = {}) => agent.post(api + u).set('x-csrf-token', csrf).send(b),
    put: (u: string, b: object) => agent.put(api + u).set('x-csrf-token', csrf).send(b),
    patch: (u: string, b: object) => agent.patch(api + u).set('x-csrf-token', csrf).send(b),
    del: (u: string) => agent.delete(api + u).set('x-csrf-token', csrf),
    permissions: async () => (await agent.get(`${api}/auth/me`)).body.data.permissions as string[],
  };
}
type Client = Awaited<ReturnType<typeof as>>;

async function setPermissions(client: Client, user: string, grant: string[], deny: string[]) {
  const { version } = (await client.get(`/users/${users[user]}/permissions`)).body.data;
  return client.put(`/users/${users[user]}/permissions`, { version, grant, deny });
}

describe('system roles', () => {
  it('lets a Super Admin change a system role everywhere, keeps it across releases, and resets it', async () => {
    const sup = await as('super');
    const cashierB = await as('cashier', B);
    const id = roles.get('Cashier')!;
    const keys = [...ROLE_TEMPLATES['Cashier']!.filter((k) => k !== 'inventory.view'), 'reports.view'];

    const res = await sup.patch(`/roles/${id}`, { permissionKeys: keys });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ isSystem: true, isCustomized: true, permissionKeys: [...keys].sort() });
    expect(await cashierB.permissions()).toEqual(expect.arrayContaining(['reports.view']));
    expect(await cashierB.permissions()).not.toContain('inventory.view');

    await seedPermissionsAndRoles(owner); // what every deploy runs
    expect((await sup.get(`/roles/${id}`)).body.data.permissionKeys).toEqual([...keys].sort());

    const reset = await sup.post(`/roles/${id}/reset`);
    expect(reset.status).toBe(200);
    expect(reset.body.data).toMatchObject({ isCustomized: false, permissionKeys: [...ROLE_TEMPLATES['Cashier']!].sort() });
  });

  it('never lets the Super Admin role be edited, or a system role be renamed or deleted', async () => {
    const sup = await as('super');
    const superRole = roles.get('Super Admin')!;
    expect((await sup.patch(`/roles/${superRole}`, { permissionKeys: [] })).body.error.code).toBe('SUPER_ADMIN_LOCKED');
    expect((await sup.post(`/roles/${superRole}/reset`)).body.error.code).toBe('SUPER_ADMIN_LOCKED');
    expect((await sup.patch(`/roles/${roles.get('Cashier')}`, { name: 'Till' })).body.error.code).toBe('SYSTEM_ROLE_NAME_FIXED');
    expect((await sup.del(`/roles/${roles.get('Cashier')}`)).body.error.code).toBe('SYSTEM_ROLE_READONLY');
    expect((await sup.permissions()).sort()).toEqual([...ALL_PERMISSION_KEYS].sort());
  });

  it('lets an owner who is both Company Admin and Super Admin edit the Company Admin role', async () => {
    const both = await as('owner');
    const id = roles.get('Company Admin')!;
    const res = await both.patch(`/roles/${id}`, { permissionKeys: ROLE_TEMPLATES['Company Admin']!.filter((k) => k !== 'payroll.approve') });
    expect(res.status).toBe(200);
    expect(await (await as('admin')).permissions()).not.toContain('payroll.approve');
    expect((await both.post(`/roles/${id}/reset`)).status).toBe(200);
  });

  it('keeps system roles read-only for a Company Admin', async () => {
    const admin = await as('admin');
    const id = roles.get('Cashier')!;
    expect((await admin.patch(`/roles/${id}`, { permissionKeys: ['users.view'] })).body.error.code).toBe('SYSTEM_ROLE_READONLY');
    expect((await admin.post(`/roles/${id}/reset`)).status).toBe(403);
  });
});

describe('per-user permissions', () => {
  it('adds and removes single permissions for one user in one company only, at once', async () => {
    const sup = await as('super');
    const cashierA = await as('cashier');
    const cashierB = await as('cashier', B);
    expect((await cashierA.get('/users')).status).toBe(403);

    const res = await setPermissions(sup, 'cashier', ['users.view'], ['inventory.view']);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ grant: ['users.view'], deny: ['inventory.view'] });
    expect(res.body.data.rolePermissionKeys).toContain('inventory.view');

    expect((await cashierA.get('/users')).status).toBe(200);
    expect(await cashierA.permissions()).not.toContain('inventory.view');
    expect((await cashierB.get('/users')).status).toBe(403);
    expect(await cashierB.permissions()).toContain('inventory.view');
    expect((await sup.get(`/users/${users.cashier}`)).body.data.customPermissions).toBe(2);
    expect(await owner.auditLog.count({ where: { companyId: A, action: 'set_permissions', entityId: users.cashier } })).toBe(1);

    expect((await setPermissions(sup, 'cashier', [], [])).status).toBe(200);
    expect((await cashierA.get('/users')).status).toBe(403);
    expect(await cashierA.permissions()).toContain('inventory.view');
  });

  it('can grant every system permission', async () => {
    const sup = await as('super');
    expect((await setPermissions(sup, 'cashier', [...ALL_PERMISSION_KEYS], [])).status).toBe(200);
    expect((await (await as('cashier')).permissions()).sort()).toEqual([...ALL_PERMISSION_KEYS].sort());
    expect((await setPermissions(sup, 'cashier', [], [])).status).toBe(200);
  });

  it('rejects self-edits, unknown or conflicting keys, stale versions and users of other companies', async () => {
    const sup = await as('super');
    expect((await setPermissions(sup, 'super', [], [])).body.error.code).toBe('SELF_MODIFICATION');
    expect((await setPermissions(sup, 'cashier', ['nope.nothing'], [])).body.error.code).toBe('UNKNOWN_PERMISSION');
    expect((await setPermissions(sup, 'cashier', ['users.view'], ['users.view'])).body.error.code).toBe('CONFLICTING_PERMISSIONS');
    expect((await sup.put(`/users/${users.cashier}/permissions`, { version: 999, grant: [], deny: [] })).body.error.code).toBe('VERSION_MISMATCH');
    expect((await sup.get(`/users/${users.outsider}/permissions`)).status).toBe(404);
    expect((await sup.put(`/users/${users.outsider}/permissions`, { version: 1, grant: [], deny: [] })).status).toBe(404);
  });

  it('is closed to a Company Admin, who also cannot remove someone elevated above them', async () => {
    const sup = await as('super');
    const admin = await as('admin');
    expect((await admin.get(`/users/${users.cashier}/permissions`)).status).toBe(403);
    expect((await admin.put(`/users/${users.cashier}/permissions`, { version: 1, grant: [], deny: [] })).status).toBe(403);

    expect((await setPermissions(sup, 'elevated', ['platform.access.manage'], [])).status).toBe(200);
    expect((await admin.post(`/users/${users.elevated}/remove-access`)).body.error.code).toBe('PRIVILEGE_ESCALATION');
    const assignment = (await admin.get(`/users/${users.elevated}`)).body.data.roles[0].assignmentId;
    expect((await admin.del(`/users/${users.elevated}/assignments/${assignment}`)).body.error.code).toBe('PRIVILEGE_ESCALATION');
    expect(await owner.userRoleAssignment.count({ where: { userId: users.elevated } })).toBe(1); // rolled back
  });

  it('a permission removed from another Super Admin can no longer be handed out by them', async () => {
    const sup = await as('super');
    const other = await as('super2');
    expect((await setPermissions(sup, 'super2', [], ['payroll.approve'])).status).toBe(200);
    expect((await setPermissions(other, 'cashier', ['payroll.approve'], [])).body.error.code).toBe('PRIVILEGE_ESCALATION');
  });

  it('drops the exceptions with the last role, so they do not come back later', async () => {
    const sup = await as('super');
    expect((await setPermissions(sup, 'leaver', ['users.view'], [])).status).toBe(200);
    const assignment = (await sup.get(`/users/${users.leaver}`)).body.data.roles[0].assignmentId;
    expect((await sup.del(`/users/${users.leaver}/assignments/${assignment}`)).status).toBe(200);
    expect(await owner.userPermissionOverride.count({ where: { userId: users.leaver } })).toBe(0);
  });
});

it('a Super Admin stays Super Admin in a company they create', async () => {
  const sup = await as('super');
  const created = await sup.post('/companies', { name: 'SuperAccTest New' });
  expect(created.status).toBe(201);
  expect((await sup.post('/auth/switch-company', { companyId: created.body.data.id })).status).toBe(200);
  expect(await sup.permissions()).toContain('platform.access.manage');
});
