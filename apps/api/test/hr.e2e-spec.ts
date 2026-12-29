import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { createOwnerClient } from '../src/database/owner-client';
import { AuditService } from '../src/modules/audit/audit.service';
import { PasswordService } from '../src/modules/auth/password.service';
import { seedPermissionsAndRoles } from '../src/modules/rbac/seed';
import { asOwner } from './trigger-tools';

const PASSWORD = 'Correct-Horse-Battery-9';
const owner = createOwnerClient();
const passwords = new PasswordService();
const email = (n: string) => `${n}@hr.invalid`;
const PDF = Buffer.from('%PDF-1.4\n%contract\n');
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const tomorrow = new Date(Date.now() + 36 * 3_600_000).toISOString().slice(0, 10);

let app: INestApplication;
let A: string;
let B: string;
let roles: Map<string, string>;
const ids: Record<string, string> = {}; // users and org entities by name
let seqN = 0;

async function cleanup() {
  const users = await owner.user.findMany({ where: { email: { endsWith: '@hr.invalid' } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const cids = (await owner.company.findMany({ where: { name: { startsWith: 'HrTest' } }, select: { id: true } })).map((c) => c.id);
  await owner.outboxEvent.deleteMany({ where: { companyId: { in: cids } } });
  await owner.document.deleteMany({ where: { companyId: { in: cids } } });
  await asOwner('employment_history', () => owner.employmentHistory.deleteMany({ where: { companyId: { in: cids } } }));
  await owner.employeeAddress.deleteMany({ where: { companyId: { in: cids } } });
  await owner.emergencyContact.deleteMany({ where: { companyId: { in: cids } } });
  await owner.department.updateMany({ where: { companyId: { in: cids } }, data: { headEmployeeId: null } });
  await owner.team.updateMany({ where: { companyId: { in: cids } }, data: { leadEmployeeId: null } });
  await owner.employee.updateMany({ where: { companyId: { in: cids } }, data: { managerId: null } });
  await owner.employee.deleteMany({ where: { companyId: { in: cids } } });
  await owner.team.deleteMany({ where: { companyId: { in: cids } } });
  await owner.department.updateMany({ where: { companyId: { in: cids } }, data: { parentId: null } });
  await owner.department.deleteMany({ where: { companyId: { in: cids } } });
  await owner.designation.deleteMany({ where: { companyId: { in: cids } } });
  await owner.jobGrade.deleteMany({ where: { companyId: { in: cids } } });
  await owner.numberSequence.deleteMany({ where: { companyId: { in: cids } } });
  await owner.userSession.deleteMany({ where: { userId: { in: uids } } });
  await owner.userRoleAssignment.deleteMany({ where: { OR: [{ userId: { in: uids } }, { companyId: { in: cids } }] } });
  await owner.user.deleteMany({ where: { id: { in: uids } } });
  await owner.branch.deleteMany({ where: { companyId: { in: cids } } });
  await owner.company.deleteMany({ where: { id: { in: cids } } });
}

async function mkUser(name: string, grants: { company: string; role: string; branchId?: string }[]) {
  const u = await owner.user.create({ data: { email: email(name), fullName: name, passwordHash: await passwords.hash(PASSWORD) } });
  for (const g of grants) await owner.userRoleAssignment.create({ data: { userId: u.id, roleId: roles.get(g.role)!, companyId: g.company, branchId: g.branchId ?? null } });
  ids[name] = u.id;
}

beforeAll(async () => {
  await cleanup();
  roles = await seedPermissionsAndRoles(owner);
  A = (await owner.company.create({ data: { name: 'HrTest A', timezone: 'Asia/Colombo' } })).id;
  B = (await owner.company.create({ data: { name: 'HrTest B', timezone: 'Asia/Colombo' } })).id;
  ids.branchHO = (await owner.branch.create({ data: { companyId: A, code: 'HO', name: 'Head Office' } })).id;
  ids.branchB1 = (await owner.branch.create({ data: { companyId: A, code: 'B1', name: 'Branch One' } })).id;
  ids.branchB2 = (await owner.branch.create({ data: { companyId: A, code: 'B2', name: 'Branch Two' } })).id;
  ids.branchHOB = (await owner.branch.create({ data: { companyId: B, code: 'HO', name: 'B Head Office' } })).id;
  ids.grade = (await owner.jobGrade.create({ data: { companyId: A, code: 'G1', name: 'Grade 1', level: 1 } })).id;
  ids.desig = (await owner.designation.create({ data: { companyId: A, code: 'ENG', name: 'Engineer', jobGradeId: ids.grade } })).id;
  ids.desig2 = (await owner.designation.create({ data: { companyId: A, code: 'SENG', name: 'Senior Engineer' } })).id;
  ids.deptEng = (await owner.department.create({ data: { companyId: A, code: 'ENGD', name: 'Engineering' } })).id;
  ids.deptOps = (await owner.department.create({ data: { companyId: A, code: 'OPS', name: 'Operations' } })).id;
  ids.teamPlat = (await owner.team.create({ data: { companyId: A, departmentId: ids.deptEng, name: 'Platform' } })).id;
  ids.teamOps = (await owner.team.create({ data: { companyId: A, departmentId: ids.deptOps, name: 'Field' } })).id;
  ids.deptB = (await owner.department.create({ data: { companyId: B, code: 'BD', name: 'B Dept' } })).id;
  ids.desigB = (await owner.designation.create({ data: { companyId: B, code: 'BDES', name: 'B Designation' } })).id;

  await mkUser('hrmgr', [{ company: A, role: 'HR Manager' }]);
  await mkUser('officer', [{ company: A, role: 'HR Officer' }]);
  await mkUser('branchhr', [{ company: A, role: 'HR Officer', branchId: ids.branchB1! }]);
  await mkUser('emp', [{ company: A, role: 'Employee' }]);
  await mkUser('leaver', [{ company: A, role: 'Employee' }, { company: B, role: 'Employee' }]);
  await mkUser('nolink', [{ company: A, role: 'Employee' }]);
  await mkUser('adminb', [{ company: B, role: 'Company Admin' }]);
  await mkUser('outsider', [{ company: B, role: 'Employee' }]);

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

async function as(who: string) {
  const agent = request.agent(app.getHttpServer());
  const res = await agent.post('/api/v1/auth/login').send({ email: email(who), password: PASSWORD, companyId: who === 'leaver' ? A : undefined });
  expect(res.status).toBe(200);
  const csrf = /(?:^|; )erp_csrf=([^;]*)/.exec((res.headers["set-cookie"] as unknown as string[]).join("; "))![1]!;
  return {
    get: (u: string) => agent.get(`/api/v1${u}`),
    post: (u: string, b: object = {}) => agent.post(`/api/v1${u}`).set('x-csrf-token', csrf).send(b),
    patch: (u: string, b: object) => agent.patch(`/api/v1${u}`).set('x-csrf-token', csrf).send(b),
    put: (u: string, b: object) => agent.put(`/api/v1${u}`).set('x-csrf-token', csrf).send(b),
    del: (u: string) => agent.delete(`/api/v1${u}`).set('x-csrf-token', csrf),
    upload: (data: Buffer, filename: string, fields: Record<string, string>) => {
      let r = agent.post('/api/v1/documents').set('x-csrf-token', csrf);
      for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
      return r.attach('file', data, { filename, contentType: 'application/pdf' });
    },
  };
}

const empBody = (over: Record<string, unknown> = {}) => {
  const n = ++seqN;
  return {
    firstName: 'Nimal', lastName: `Perera${n}`, dateOfBirth: '1990-05-17', employmentType: 'permanent', hireDate: '2024-01-15',
    departmentId: ids.deptEng, designationId: ids.desig, branchId: ids.branchHO, workEmail: `nimal${n}@corp.invalid`, ...over,
  };
};
const create = async (who = 'hrmgr', over: Record<string, unknown> = {}) => {
  const res = await (await as(who)).post('/employees', empBody(over));
  expect(res.status).toBe(201);
  return res.body.data as { id: string; employeeNo: string; version: number };
};

// ========================================================================= organization
describe('organization structure', () => {
  it('lets HR manage grades, designations, departments and teams, with validation and uniqueness', async () => {
    const hr = await as('hrmgr');
    const g = await hr.post('/job-grades', { code: 'G9', name: 'Grade 9', level: 9 });
    expect(g.status).toBe(201);
    expect((await hr.post('/job-grades', { code: 'G9', name: 'Dup', level: 9 })).status).toBe(409);
    expect((await hr.post('/job-grades', { code: 'bad code', name: 'x', level: 1 })).status).toBe(400);
    expect((await hr.post('/job-grades', { code: 'G10', name: 'x', level: 0 })).status).toBe(400);

    const d = await hr.post('/designations', { code: 'MGR', name: 'Manager', jobGradeId: g.body.data.id });
    expect(d.body.data.jobGrade).toMatchObject({ code: 'G9', level: 9 });
    expect((await hr.post('/designations', { code: 'X1', name: 'x', jobGradeId: '00000000-0000-7000-8000-000000000000' })).body.error.code).toBe('JOB_GRADE_NOT_FOUND');

    const dept = await hr.post('/departments', { code: 'FIN', name: 'Finance' });
    const sub = await hr.post('/departments', { code: 'FINAP', name: 'Accounts Payable', parentId: dept.body.data.id });
    expect(sub.body.data.parentId).toBe(dept.body.data.id);
    const team = await hr.post('/teams', { departmentId: dept.body.data.id, name: 'Close' });
    expect(team.status).toBe(201);
    expect((await hr.post('/teams', { departmentId: dept.body.data.id, name: 'Close' })).status).toBe(409);
    expect((await hr.post('/teams', { departmentId: ids.deptB, name: 'Spy' })).body.error.code).toBe('DEPARTMENT_NOT_FOUND'); // other company's department
  });

  it('separates reading from managing', async () => {
    const officer = await as('officer'); // HR Officer: can view but not manage the structure
    expect((await officer.get('/departments')).status).toBe(200);
    expect((await officer.post('/departments', { code: 'NOPE', name: 'x' })).status).toBe(403);
    const emp = await as('emp');
    expect((await emp.get('/departments')).status).toBe(403);
  });

  it('prevents department loops, optimistic-lock conflicts and deactivating departments still in use', async () => {
    const hr = await as('hrmgr');
    const a = (await hr.post('/departments', { code: 'LA', name: 'Loop A' })).body.data;
    const b = (await hr.post('/departments', { code: 'LB', name: 'Loop B', parentId: a.id })).body.data;
    const c = (await hr.post('/departments', { code: 'LC', name: 'Loop C', parentId: b.id })).body.data;
    expect((await hr.patch(`/departments/${a.id}`, { version: a.version, parentId: c.id })).body.error.code).toBe('DEPARTMENT_CYCLE');
    expect((await hr.patch(`/departments/${a.id}`, { version: a.version, parentId: a.id })).body.error.code).toBe('DEPARTMENT_CYCLE');

    const tree = (await hr.get('/departments/tree')).body.data as { code: string; children: { code: string; children: { code: string }[] }[] }[];
    const root = tree.find((n) => n.code === 'LA')!;
    expect(root.children[0]).toMatchObject({ code: 'LB' });
    expect(root.children[0]!.children[0]).toMatchObject({ code: 'LC' });

    const ok = await hr.patch(`/departments/${a.id}`, { version: a.version, name: 'Loop A2' });
    expect(ok.body.data).toMatchObject({ name: 'Loop A2', version: a.version + 1 });
    expect((await hr.patch(`/departments/${a.id}`, { version: a.version, name: 'stale' })).body.error.code).toBe('VERSION_MISMATCH');
    expect((await hr.patch(`/departments/${a.id}`, { version: ok.body.data.version, isActive: false })).body.error.code).toBe('IN_USE'); // has active sub-departments

    await create('hrmgr', { departmentId: ids.deptOps, teamId: ids.teamOps });
    expect((await hr.patch(`/departments/${ids.deptOps}`, { version: 1, isActive: false })).body.error.code).toBe('IN_USE'); // has employees
    expect((await hr.patch(`/teams/${ids.teamOps}`, { version: 1, isActive: false })).body.error.code).toBe('IN_USE');
  });

  it('isolates companies', async () => {
    const adminB = await as('adminb');
    expect((await adminB.get('/departments')).body.data.map((d: { id: string }) => d.id)).not.toContain(ids.deptEng);
    expect((await adminB.patch(`/departments/${ids.deptEng}`, { version: 1, name: 'hijack' })).status).toBe(404);
    expect((await adminB.get('/designations')).body.data.map((d: { id: string }) => d.id)).not.toContain(ids.desig);
  });
});

// ============================================================================ employees
describe('creating employees', () => {
  it('creates a full record with a generated number, encrypted national id, history, audit and an outbox event', async () => {
    const hr = await as('hrmgr');
    const res = await hr.post('/employees', empBody({
      nationalId: '1990-1234 5678', gender: 'male', teamId: ids.teamPlat, preferredName: 'Nim',
      addresses: [{ type: 'permanent', line1: '12 Galle Road', city: 'Colombo', country: 'LK' }],
      emergencyContacts: [{ name: 'Kamala Perera', relationship: 'Mother', phone: '+94 77 123 4567' }],
    }));
    expect(res.status).toBe(201);
    const e = res.body.data;
    expect(e.employeeNo).toMatch(/^EMP-\d{5}$/);
    expect(e).toMatchObject({ status: 'active', version: 1, nationalId: '199012345678', nationalIdMasked: '********5678' });
    expect(e.department.name).toBe('Engineering');
    expect(e.team.name).toBe('Platform');
    expect(e.addresses).toHaveLength(1);
    expect(e.emergencyContacts[0].name).toBe('Kamala Perera');

    const row = await owner.employee.findUniqueOrThrow({ where: { id: e.id } });
    expect(row.nationalIdEnc).not.toContain('1990');
    expect(row.nationalIdEnc).toMatch(/^v1\./);
    expect(row.nationalIdHash).toMatch(/^[0-9a-f]{64}$/);

    const hist = (await hr.get(`/employees/${e.id}/history`)).body.data;
    expect(hist).toHaveLength(1);
    expect(hist[0]).toMatchObject({ changeType: 'hire', effectiveDate: '2024-01-15' });

    const audit = await owner.auditLog.findMany({ where: { companyId: A, entityId: e.id } });
    expect(audit.length).toBeGreaterThan(0);
    // No national id (clear, formatted, or encrypted) in the audit trail.
    // Avoid matching a 4-digit hex substring like "1990" which can randomly appear in UUIDs or SHA-256 hashes.
    expect(JSON.stringify(audit)).not.toMatch(/199012345678|1990-1234|v1\./);
    for (const entry of audit) {
      expect(entry.after).not.toHaveProperty('nationalId');
      expect(entry.after).not.toHaveProperty('nationalIdEnc');
      expect(entry.after).not.toHaveProperty('nationalIdHash');
    }
    expect(await owner.outboxEvent.count({ where: { companyId: A, type: 'employee.created' } })).toBeGreaterThan(0);
    const next = await create();
    expect(Number(next.employeeNo.slice(4))).toBeGreaterThan(Number(e.employeeNo.slice(4)));
  });

  it('keeps national ids masked for users without the sensitive permission', async () => {
    const hr = await as('hrmgr');
    const e = (await hr.post('/employees', empBody({ nationalId: '902345678V' }))).body.data;
    const officer = await as('officer');
    const seen = (await officer.get(`/employees/${e.id}`)).body.data;
    expect(seen.nationalIdMasked).toBe('******678V');
    expect(seen).not.toHaveProperty('nationalId');
    expect(JSON.stringify(seen)).not.toContain('902345678');
    expect((await hr.get(`/employees/${e.id}`)).body.data.nationalId).toBe('902345678V');
    const list = JSON.stringify((await officer.get('/employees?pageSize=100')).body);
    expect(list).not.toContain('902345678');
  });

  it('rejects invalid input and broken references', async () => {
    const hr = await as('hrmgr');
    const bad = async (over: Record<string, unknown>, status: number, code?: string) => {
      const r = await hr.post('/employees', empBody(over));
      expect([JSON.stringify(over), r.status]).toEqual([JSON.stringify(over), status]);
      if (code) expect(r.body.error.code).toBe(code);
    };
    await bad({ dateOfBirth: '1990-02-30' }, 400);
    await bad({ dateOfBirth: '17/05/1990' }, 400);
    await bad({ dateOfBirth: '2025-01-01' }, 400); // born after hire
    await bad({ confirmationDate: '2023-01-01' }, 400);
    await bad({ workEmail: 'not-an-email' }, 400);
    await bad({ employmentType: 'wizard' }, 400);
    await bad({ nationalId: '12' }, 400);
    await bad({ unknownField: 1 }, 400);
    await bad({ departmentId: ids.deptB }, 422, 'DEPARTMENT_NOT_FOUND'); // other company
    await bad({ designationId: ids.desigB }, 422, 'DESIGNATION_NOT_FOUND');
    await bad({ branchId: ids.branchHOB }, 422, 'BRANCH_NOT_FOUND');
    await bad({ teamId: ids.teamOps }, 422, 'TEAM_MISMATCH'); // team of another department
    await bad({ managerId: '00000000-0000-7000-8000-000000000000' }, 422, 'MANAGER_NOT_FOUND');
    await bad({ addresses: [{ type: 'current', line1: 'a', city: 'b' }, { type: 'current', line1: 'c', city: 'd' }] }, 400);
    await bad({ emergencyContacts: Array.from({ length: 6 }, () => ({ name: 'Aa', relationship: 'Aa', phone: '0771234567' })) }, 400);
  });

  it('enforces unique national ids (however formatted) and work emails', async () => {
    const hr = await as('hrmgr');
    await hr.post('/employees', empBody({ nationalId: '851234567V', workEmail: 'dup.test@corp.invalid' }));
    const sameId = await hr.post('/employees', empBody({ nationalId: '85-1234 567v' }));
    expect(sameId.status).toBe(409);
    expect(sameId.body.error.code).toBe('DUPLICATE_NATIONAL_ID');
    const sameMail = await hr.post('/employees', empBody({ workEmail: 'DUP.test@corp.invalid' }));
    expect(sameMail.body.error.code).toBe('DUPLICATE_WORK_EMAIL');
    // another company may reuse both
    const adminB = await as('adminb');
    expect((await adminB.post('/employees', { ...empBody({ workEmail: 'dup.test@corp.invalid', nationalId: '851234567V' }), departmentId: ids.deptB, designationId: ids.desigB, branchId: ids.branchHOB })).status).toBe(201);
  });

  it('numbers employees without gaps even when creation fails', async () => {
    const hr = await as('hrmgr');
    const first = (await hr.post('/employees', empBody())).body.data.employeeNo as string;
    await hr.post('/employees', empBody({ departmentId: ids.deptB })); // fails after validation
    const second = (await hr.post('/employees', empBody())).body.data.employeeNo as string;
    expect(Number(second.slice(4)) - Number(first.slice(4))).toBe(1);
  });

  it('links a login only if it has access to the company and is not already linked', async () => {
    const hr = await as('hrmgr');
    expect((await hr.post('/employees', empBody({ userId: ids.outsider }))).body.error.code).toBe('USER_NOT_FOUND'); // no access to company A
    const linked = await hr.post('/employees', empBody({ userId: ids.nolink }));
    expect(linked.status).toBe(201);
    expect((await hr.post('/employees', empBody({ userId: ids.nolink }))).body.error.code).toBe('USER_ALREADY_LINKED');
    await owner.employee.update({ where: { id: linked.body.data.id }, data: { userId: null } }); // free it for later tests
  });

  it('requires permission', async () => {
    expect((await (await as('emp')).post('/employees', empBody())).status).toBe(403);
    expect((await (await as('nolink')).get('/employees')).status).toBe(403);
  });
});

describe('searching, scoping and the org chart', () => {
  it('filters, searches, sorts and paginates', async () => {
    const hr = await as('hrmgr');
    await create('hrmgr', { firstName: 'Searchable', lastName: 'Zebra', departmentId: ids.deptOps, branchId: ids.branchB1, employmentType: 'contract' });
    const byName = await hr.get('/employees?q=zebra');
    expect(byName.body.data.map((e: { lastName: string }) => e.lastName)).toEqual(['Zebra']);
    expect((await hr.get(`/employees?departmentId=${ids.deptOps}&employmentType=contract`)).body.meta.total).toBeGreaterThan(0);
    expect((await hr.get('/employees?status=terminated')).body.data.every((e: { status: string }) => e.status === 'terminated')).toBe(true);
    const page = await hr.get('/employees?pageSize=2&sort=-employeeNo');
    expect(page.body.data).toHaveLength(2);
    expect(page.body.data[0].employeeNo > page.body.data[1].employeeNo).toBe(true);
    expect((await hr.get('/employees?sort=nationalIdHash')).status).toBe(400);
    expect((await hr.get('/employees?status=nonsense')).status).toBe(400);
  });

  it('limits branch-restricted HR staff to their own branch, everywhere', async () => {
    const inB1 = await create('hrmgr', { branchId: ids.branchB1 });
    const inB2 = await create('hrmgr', { branchId: ids.branchB2 });
    const branchHr = await as('branchhr');

    const seen = (await branchHr.get('/employees?pageSize=100')).body.data as { id: string; branch: { code: string } }[];
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((e) => e.branch.code === 'B1')).toBe(true);
    expect(seen.map((e) => e.id)).toContain(inB1.id);
    expect((await branchHr.get(`/employees/${inB2.id}`)).status).toBe(404);
    expect((await branchHr.patch(`/employees/${inB2.id}`, { version: 1, phone: '0771234567' })).status).toBe(404);
    expect((await branchHr.post('/employees', empBody({ branchId: ids.branchB2 }))).status).toBe(403); // cannot hire into another branch
    expect((await branchHr.post('/employees', empBody({ branchId: ids.branchB1 }))).status).toBe(201);
    expect((await branchHr.patch(`/employees/${inB1.id}`, { version: 1, branchId: ids.branchB2 })).status).toBe(403); // cannot move people out of scope
  });

  it('builds the reporting hierarchy', async () => {
    const hr = await as('hrmgr');
    const boss = await create('hrmgr', { firstName: 'Chartboss' });
    const mid = await create('hrmgr', { firstName: 'Chartmid', managerId: boss.id });
    const leaf = await create('hrmgr', { firstName: 'Chartleaf', managerId: mid.id });
    type Node = { id: string; fullName: string; children: Node[] };
    const roots = (await hr.get('/employees/org-chart')).body.data as Node[];
    const find = (nodes: Node[], id: string): Node | undefined => nodes.flatMap((n) => (n.id === id ? [n] : [find(n.children, id)].filter(Boolean) as Node[]))[0];
    const b = find(roots, boss.id)!;
    expect(b.children.map((c) => c.id)).toEqual([mid.id]);
    expect(b.children[0]!.children.map((c) => c.id)).toEqual([leaf.id]);
    expect(roots.some((r) => r.id === mid.id)).toBe(false); // not a root: it has a visible manager
  });
});

describe('updating employees', () => {
  it('records organisational changes in the history and locks optimistically', async () => {
    const hr = await as('hrmgr');
    const mgr = await create('hrmgr');
    const e = await create('hrmgr', { teamId: ids.teamPlat });

    const moved = await hr.patch(`/employees/${e.id}`, {
      version: e.version, departmentId: ids.deptOps, designationId: ids.desig2, managerId: mgr.id, employmentType: 'contract', effectiveDate: '2025-03-01', phone: '0771234567',
    });
    expect(moved.status).toBe(200);
    expect(moved.body.data).toMatchObject({ version: 2, team: null, employmentType: 'contract' }); // moving department clears the team
    expect(moved.body.data.department.name).toBe('Operations');
    expect(moved.body.data.manager.id).toBe(mgr.id);

    const hist = (await hr.get(`/employees/${e.id}/history`)).body.data as { changeType: string; effectiveDate: string; before: unknown; after: unknown }[];
    expect(hist.map((h) => h.changeType).sort()).toEqual(['hire', 'manager_change', 'promotion', 'transfer', 'type_change']);
    expect(hist.find((h) => h.changeType === 'transfer')).toMatchObject({ effectiveDate: '2025-03-01', before: { departmentId: ids.deptEng, teamId: ids.teamPlat }, after: { departmentId: ids.deptOps, teamId: null } });

    const stale = await hr.patch(`/employees/${e.id}`, { version: e.version, phone: '0779999999' });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_MISMATCH');
    expect((await hr.patch(`/employees/${e.id}`, { version: 2, phone: 'abc' })).status).toBe(400);
    expect((await hr.patch(`/employees/${e.id}`, { version: 2, status: 'terminated' })).status).toBe(400); // status changes only via terminate
    expect((await hr.patch(`/employees/${e.id}`, { version: 2, dateOfBirth: '2030-01-01' })).status).toBe(400);
    expect((await hr.patch(`/employees/${e.id}`, { version: 2, teamId: ids.teamPlat })).body.error.code).toBe('TEAM_MISMATCH'); // team of the old department
  });

  it('prevents reporting loops', async () => {
    const hr = await as('hrmgr');
    const a = await create();
    const b = await create('hrmgr', { managerId: a.id });
    const c = await create('hrmgr', { managerId: b.id });
    expect((await hr.patch(`/employees/${a.id}`, { version: a.version, managerId: a.id })).body.error.code).toBe('MANAGER_CYCLE');
    expect((await hr.patch(`/employees/${a.id}`, { version: a.version, managerId: b.id })).body.error.code).toBe('MANAGER_CYCLE');
    expect((await hr.patch(`/employees/${a.id}`, { version: a.version, managerId: c.id })).body.error.code).toBe('MANAGER_CYCLE');
    expect((await hr.patch(`/employees/${c.id}`, { version: c.version, managerId: a.id })).status).toBe(200); // shortening the chain is fine
  });

  it('requires the sensitive permission to change a national id, and keeps ids unique', async () => {
    const e = await create('hrmgr', { nationalId: '761234567V' });
    const officer = await as('officer');
    expect((await officer.patch(`/employees/${e.id}`, { version: e.version, nationalId: '000000000V' })).status).toBe(403);
    expect((await officer.patch(`/employees/${e.id}`, { version: e.version, phone: '0771234567' })).status).toBe(200); // other fields are fine
    const hr = await as('hrmgr');
    const other = await create('hrmgr', { nationalId: '771234567V' });
    expect((await hr.patch(`/employees/${e.id}`, { version: 2, nationalId: '77-1234567v' })).body.error.code).toBe('DUPLICATE_NATIONAL_ID');
    const cleared = await hr.patch(`/employees/${other.id}`, { version: other.version, nationalId: null });
    expect(cleared.body.data.nationalIdMasked).toBeNull();
  });

  it('keeps every other company\'s employees invisible and untouchable', async () => {
    const e = await create();
    const adminB = await as('adminb');
    expect((await adminB.get(`/employees/${e.id}`)).status).toBe(404);
    expect((await adminB.patch(`/employees/${e.id}`, { version: 1, phone: '0771234567' })).status).toBe(404);
    expect((await adminB.post(`/employees/${e.id}/terminate`, { version: 1, type: 'terminated', terminationDate: today, reason: 'nope' })).status).toBe(404);
    expect((await adminB.get(`/employees/${e.id}/history`)).status).toBe(404);
    expect((await adminB.get('/employees/org-chart')).body.data.map((n: { id: string }) => n.id)).not.toContain(e.id);
  });
});

describe('addresses and emergency contacts', () => {
  it('upserts and removes addresses, and caps emergency contacts', async () => {
    const hr = await as('hrmgr');
    const e = await create();
    const addr = { type: 'current', line1: '1 Lake Rd', city: 'Kandy' };
    expect((await hr.put(`/employees/${e.id}/addresses`, addr)).body.data.addresses).toHaveLength(1);
    const again = await hr.put(`/employees/${e.id}/addresses`, { ...addr, city: 'Galle' });
    expect(again.body.data.addresses).toEqual([expect.objectContaining({ type: 'current', city: 'Galle', country: 'LK' })]);
    expect((await hr.put(`/employees/${e.id}/addresses`, { type: 'office', line1: 'x', city: 'y' })).status).toBe(400);
    expect((await hr.del(`/employees/${e.id}/addresses/current`)).body.data.addresses).toEqual([]);
    expect((await hr.del(`/employees/${e.id}/addresses/current`)).status).toBe(404);

    for (let i = 0; i < 5; i++) expect((await hr.post(`/employees/${e.id}/emergency-contacts`, { name: `Contact ${i}`, relationship: 'Friend', phone: '0771234567' })).status).toBe(201);
    expect((await hr.post(`/employees/${e.id}/emergency-contacts`, { name: 'Sixth', relationship: 'Friend', phone: '0771234567' })).body.error.code).toBe('TOO_MANY_CONTACTS');
    const contactId = (await hr.get(`/employees/${e.id}`)).body.data.emergencyContacts[0].id;
    expect((await hr.del(`/employees/${e.id}/emergency-contacts/${contactId}`)).body.data.emergencyContacts).toHaveLength(4);
    expect((await hr.post(`/employees/${e.id}/emergency-contacts`, { name: 'A', relationship: 'x', phone: 'bad' })).status).toBe(400);
  });
});

// ======================================================================== termination
describe('leaving the company', () => {
  it('requires the terminate permission and a sensible date and reason', async () => {
    const e = await create();
    const body = { version: e.version, type: 'terminated', terminationDate: today, reason: 'End of contract' };
    expect((await (await as('officer')).post(`/employees/${e.id}/terminate`, body)).status).toBe(403);
    const hr = await as('hrmgr');
    expect((await hr.post(`/employees/${e.id}/terminate`, { ...body, terminationDate: tomorrow })).status).toBe(400); // future
    expect((await hr.post(`/employees/${e.id}/terminate`, { ...body, terminationDate: '2023-01-01' })).status).toBe(400); // before hire
    expect((await hr.post(`/employees/${e.id}/terminate`, { ...body, reason: 'x' })).status).toBe(400);
    expect((await hr.post(`/employees/${e.id}/terminate`, { ...body, version: 99 })).body.error.code).toBe('VERSION_MISMATCH');
    expect((await hr.get(`/employees/${e.id}`)).body.data.status).toBe('active'); // every failed attempt left it untouched
  });

  it('refuses to orphan direct reports, then reassigns them and clears leadership roles', async () => {
    const hr = await as('hrmgr');
    const boss = await create('hrmgr', { firstName: 'Leaving' });
    const heir = await create('hrmgr', { firstName: 'Heir' });
    const r1 = await create('hrmgr', { managerId: boss.id });
    const r2 = await create('hrmgr', { managerId: boss.id });
    const head = await hr.post('/departments', { code: `H${seqN}`, name: `Headed ${seqN}`, headEmployeeId: boss.id });
    expect(head.status).toBe(201);

    const body = { version: boss.version, type: 'terminated', terminationDate: today, reason: 'Restructure' };
    const blocked = await hr.post(`/employees/${boss.id}/terminate`, body);
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.code).toBe('HAS_DIRECT_REPORTS');
    expect((await hr.post(`/employees/${boss.id}/terminate`, { ...body, reassignReportsTo: boss.id })).body.error.code).toBe('MANAGER_CYCLE');
    expect((await hr.post(`/employees/${boss.id}/terminate`, { ...body, reassignReportsTo: r1.id })).body.error.code).toBe('MANAGER_CYCLE'); // would loop: r1 is being reassigned

    const done = await hr.post(`/employees/${boss.id}/terminate`, { ...body, reassignReportsTo: heir.id });
    expect(done.status).toBe(200);
    expect(done.body.data).toMatchObject({ status: 'terminated', terminationDate: today, terminationReason: 'Restructure' });
    expect((await hr.get(`/employees/${r1.id}`)).body.data.manager.id).toBe(heir.id);
    expect((await hr.get(`/employees/${r2.id}`)).body.data.manager.id).toBe(heir.id);
    expect((await owner.department.findUniqueOrThrow({ where: { id: head.body.data.id } })).headEmployeeId).toBeNull();
    const hist = (await hr.get(`/employees/${r1.id}/history`)).body.data.map((h: { changeType: string }) => h.changeType);
    expect(hist).toContain('manager_change');
    expect(await owner.outboxEvent.count({ where: { companyId: A, type: 'employee.terminated' } })).toBeGreaterThan(0);
  });

  it('records resignations, blocks further edits, and cannot be repeated', async () => {
    const hr = await as('hrmgr');
    const e = await create();
    const res = await hr.post(`/employees/${e.id}/terminate`, { version: e.version, type: 'resigned', terminationDate: today, reason: 'Moving abroad' });
    expect(res.body.data.status).toBe('resigned');
    expect(res.body.message).toBe('Resignation recorded');
    expect((await hr.patch(`/employees/${e.id}`, { version: 2, phone: '0771234567' })).body.error.code).toBe('EMPLOYEE_INACTIVE');
    expect((await hr.post(`/employees/${e.id}/terminate`, { version: 2, type: 'terminated', terminationDate: today, reason: 'Again' })).body.error.code).toBe('EMPLOYEE_INACTIVE');
    expect((await hr.post(`/employees/${e.id}/emergency-contacts`, { name: 'Zed', relationship: 'Friend', phone: '0771234567' })).body.error.code).toBe('EMPLOYEE_INACTIVE');
    expect((await hr.get(`/employees/${e.id}/history`)).body.data.map((h: { changeType: string }) => h.changeType)).toEqual(['hire', 'termination']);
    expect((await hr.get('/employees?status=resigned')).body.data.map((x: { id: string }) => x.id)).toContain(e.id);
  });

  it('ends the person\'s access to this company only, immediately', async () => {
    const hr = await as('hrmgr');
    const e = await create('hrmgr', { userId: ids.leaver });
    const session = await as('leaver'); // logged in to company A
    expect((await session.get('/auth/me')).status).toBe(200);

    const done = await hr.post(`/employees/${e.id}/terminate`, { version: e.version, type: 'terminated', terminationDate: today, reason: 'Gross misconduct' });
    expect(done.status).toBe(200);
    expect((await session.get('/auth/me')).status).toBe(401); // session revoked
    expect(await owner.userRoleAssignment.count({ where: { userId: ids.leaver, companyId: A } })).toBe(0);
    expect(await owner.userRoleAssignment.count({ where: { userId: ids.leaver, companyId: B } })).toBe(1); // other company untouched
    const audit = JSON.stringify(await owner.auditLog.findMany({ where: { companyId: A, entityId: e.id, action: 'terminate' } }));
    expect(audit).toContain('"accessRevoked":1');
  });
});

// ================================================================== self-service
describe('employee self-service', () => {
  let empId: string;
  beforeAll(async () => {
    const hr = await as('hrmgr');
    const e = await hr.post('/employees', empBody({ userId: ids.emp, nationalId: '951234567V', phone: '0770000000' }));
    expect(e.status).toBe(201);
    empId = e.body.data.id;
  });

  it('shows employees their own record, never the full national id', async () => {
    const me = await (await as('emp')).get('/me/employee');
    expect(me.status).toBe(200);
    expect(me.body.data.id).toBe(empId);
    expect(me.body.data.nationalIdMasked).toBe('******567V');
    expect(JSON.stringify(me.body)).not.toContain('951234567');
  });

  it('lets them update only contact details', async () => {
    const emp = await as('emp');
    const ok = await emp.patch('/me/employee', { phone: '0771112222', preferredName: 'Nimmi', personalEmail: 'Nimmi@Home.Invalid' });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ phone: '0771112222', preferredName: 'Nimmi', personalEmail: 'nimmi@home.invalid' });
    for (const forbidden of [{ departmentId: ids.deptOps }, { managerId: empId }, { employmentType: 'permanent' }, { status: 'active' }, { workEmail: 'x@y.invalid' }, { nationalId: '000000000V' }, { version: 5 }]) {
      expect([JSON.stringify(forbidden), (await emp.patch('/me/employee', forbidden)).status]).toEqual([JSON.stringify(forbidden), 400]);
    }
    expect((await emp.put('/me/employee/addresses', { type: 'current', line1: '5 Hill St', city: 'Matara' })).body.data.addresses).toHaveLength(1);
    const added = await emp.post('/me/employee/emergency-contacts', { name: 'Self Added', relationship: 'Sibling', phone: '0771234567' });
    const cid = added.body.data.emergencyContacts[0].id;
    expect((await emp.del(`/me/employee/emergency-contacts/${cid}`)).body.data.emergencyContacts).toEqual([]);
  });

  it('only ever touches the caller\'s own record', async () => {
    const other = await create();
    const emp = await as('emp');
    expect((await emp.get(`/employees/${other.id}`)).status).toBe(403); // no HR permission
    const before = (await owner.employee.findUniqueOrThrow({ where: { id: other.id } })).phone;
    await emp.patch('/me/employee', { phone: '0773334444' });
    expect((await owner.employee.findUniqueOrThrow({ where: { id: other.id } })).phone).toBe(before);
    const none = await as('nolink');
    const res = await none.get('/me/employee');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NO_EMPLOYEE_RECORD');
  });
});

// ==================================================================== documents
describe('employee documents', () => {
  it('attaches files only to real employees of the company, under HR permissions', async () => {
    const hr = await as('hrmgr');
    const e = await create();
    const up = await hr.upload(PDF, 'contract.pdf', { ownerType: 'employee', ownerId: e.id });
    expect(up.status).toBe(201);
    expect((await hr.get(`/documents?ownerType=employee&ownerId=${e.id}`)).body.meta.total).toBe(1);

    expect((await hr.upload(PDF, 'x.pdf', { ownerType: 'employee', ownerId: '00000000-0000-7000-8000-000000000000' })).status).toBe(404); // no such employee
    expect((await hr.upload(PDF, 'x.pdf', { ownerType: 'employee', ownerId: 'not-a-uuid' })).status).toBe(404);
    expect((await (await as('adminb')).upload(PDF, 'x.pdf', { ownerType: 'employee', ownerId: e.id })).status).toBe(404); // another company's employee
    expect((await (await as('emp')).upload(PDF, 'x.pdf', { ownerType: 'employee', ownerId: e.id })).status).toBe(403);
    expect((await (await as('emp')).get(`/documents/${up.body.data.id}`)).status).toBe(403);
  });
});

describe('audit integrity', () => {
  it('keeps the tamper-evident chain valid after all HR activity', async () => {
    const v = await app.get(AuditService).verifyChain(A);
    expect(v.ok).toBe(true);
    expect(v.checked).toBeGreaterThan(40);
  });

  it('keeps employment history append-only', async () => {
    const row = await owner.employmentHistory.findFirstOrThrow({ where: { companyId: A } });
    await expect(owner.employmentHistory.update({ where: { id: row.id }, data: { changeType: 'hire' } })).rejects.toThrow(/append-only/);
  });
});
