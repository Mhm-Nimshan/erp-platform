import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createOwnerClient } from '../src/database/owner-client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/database/prisma.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { PasswordService } from '../src/modules/auth/password.service';
import { seedPermissionsAndRoles } from '../src/modules/rbac/seed';
import { asOwner } from './trigger-tools';

const PASSWORD = 'Correct-Horse-Battery-9';
const owner = createOwnerClient();
const passwords = new PasswordService();
const email = (n: string) => `${n}@projects.invalid`;

// Dates relative to "today" so the suite passes on any calendar date.
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => iso(new Date(new Date(`${s}T00:00:00Z`).getTime() + n * 86_400_000));
const todayIso = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Colombo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());
const mondayOf = (s: string) => {
  let d = s;
  while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 1) d = addDays(d, -1);
  return d;
};
const wk = (offsetWeeks: number) => addDays(mondayOf(todayIso), offsetWeeks * 7);

let app: INestApplication;
let A: string;
let B: string;
let roles: Map<string, string>;
const ids: Record<string, string> = {};
let seqN = 0;

async function cleanup() {
  const users = await owner.user.findMany({ where: { email: { endsWith: '@projects.invalid' } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const cids = (await owner.company.findMany({ where: { name: { startsWith: 'PrjTest' } }, select: { id: true } })).map((c) => c.id);

  // Reset approved/reversed timesheets first so time_entries_frozen_guard allows cleanup deletes.
  await owner.timesheet.updateMany({ where: { companyId: { in: cids } }, data: { status: 'draft', reversedAt: null } });
  await asOwner('project_cost_entries', () => owner.projectCostEntry.deleteMany({ where: { companyId: { in: cids } } }));
  await owner.projectExpense.deleteMany({ where: { companyId: { in: cids } } });
  await owner.timeEntry.deleteMany({ where: { companyId: { in: cids } } });
  await owner.timesheet.deleteMany({ where: { companyId: { in: cids } } });
  await owner.projectCostRate.deleteMany({ where: { companyId: { in: cids } } });
  await owner.projectBudgetLine.deleteMany({ where: { companyId: { in: cids } } });
  await owner.projectTaskComment.deleteMany({ where: { companyId: { in: cids } } });
  await owner.projectTaskDependency.deleteMany({ where: { companyId: { in: cids } } });
  await owner.projectTask.deleteMany({ where: { companyId: { in: cids } } });
  await owner.projectMilestone.deleteMany({ where: { companyId: { in: cids } } });
  await owner.projectMember.deleteMany({ where: { companyId: { in: cids } } });
  await owner.project.deleteMany({ where: { companyId: { in: cids } } });

  await owner.outboxEvent.deleteMany({ where: { companyId: { in: cids } } });
  await owner.notificationDelivery.deleteMany({ where: { companyId: { in: cids } } });
  await owner.notification.deleteMany({ where: { companyId: { in: cids } } });
  await owner.workflowInstance.deleteMany({ where: { companyId: { in: cids } } });
  await owner.workflowDefinition.deleteMany({ where: { companyId: { in: cids } } });
  await asOwner('employment_history', () => owner.employmentHistory.deleteMany({ where: { companyId: { in: cids } } }));
  await owner.employee.updateMany({ where: { companyId: { in: cids } }, data: { managerId: null } });
  await owner.employee.deleteMany({ where: { companyId: { in: cids } } });
  await owner.department.deleteMany({ where: { companyId: { in: cids } } });
  await owner.designation.deleteMany({ where: { companyId: { in: cids } } });
  await owner.numberSequence.deleteMany({ where: { companyId: { in: cids } } });
  await owner.userSession.deleteMany({ where: { userId: { in: uids } } });
  await owner.userRoleAssignment.deleteMany({ where: { OR: [{ userId: { in: uids } }, { companyId: { in: cids } }] } });
  await owner.user.deleteMany({ where: { id: { in: uids } } });
  await owner.branch.deleteMany({ where: { companyId: { in: cids } } });
  await owner.company.deleteMany({ where: { id: { in: cids } } });
}

async function mkUser(name: string, role: string, company = A, branchId?: string) {
  const u = await owner.user.create({
    data: { email: email(name), fullName: name, passwordHash: await passwords.hash(PASSWORD) },
  });
  await owner.userRoleAssignment.create({
    data: { userId: u.id, roleId: roles.get(role)!, companyId: company, branchId: branchId ?? null },
  });
  ids[name] = u.id;
}

async function as(who: string) {
  const agent = request.agent(app.getHttpServer());
  const res = await agent.post('/api/v1/auth/login').send({ email: email(who), password: PASSWORD });
  expect(res.status).toBe(200);
  const csrf = /(?:^|; )erp_csrf=([^;]*)/.exec((res.headers["set-cookie"] as unknown as string[]).join("; "))![1]!;
  return {
    get: (u: string) => agent.get(`/api/v1${u}`),
    post: (u: string, b: object = {}) => agent.post(`/api/v1${u}`).set('x-csrf-token', csrf).send(b),
    patch: (u: string, b: object) => agent.patch(`/api/v1${u}`).set('x-csrf-token', csrf).send(b),
    put: (u: string, b: object) => agent.put(`/api/v1${u}`).set('x-csrf-token', csrf).send(b),
    del: (u: string) => agent.delete(`/api/v1${u}`).set('x-csrf-token', csrf),
  };
}

async function newEmployee(over: Record<string, unknown> = {}) {
  const n = ++seqN;
  const res = await (await as('admin')).post('/employees', {
    firstName: 'Prj',
    lastName: `Member${n}`,
    dateOfBirth: '1992-04-10',
    employmentType: 'permanent',
    hireDate: '2024-01-10',
    departmentId: ids.dept,
    designationId: ids.desig,
    branchId: ids.branch1,
    ...over,
  });
  expect(res.status).toBe(201);
  return res.body.data as { id: string; version: number };
}

beforeAll(async () => {
  await cleanup();
  roles = await seedPermissionsAndRoles(owner);
  A = (await owner.company.create({ data: { name: 'PrjTest A', timezone: 'Asia/Colombo' } })).id;
  B = (await owner.company.create({ data: { name: 'PrjTest B', timezone: 'Asia/Colombo' } })).id;
  ids.branch1 = (await owner.branch.create({ data: { companyId: A, code: 'HQ', name: 'Headquarters' } })).id;
  ids.branch2 = (await owner.branch.create({ data: { companyId: A, code: 'WEST', name: 'West Branch' } })).id;
  ids.dept = (await owner.department.create({ data: { companyId: A, code: 'ENG', name: 'Engineering' } })).id;
  ids.desig = (await owner.designation.create({ data: { companyId: A, code: 'DEV', name: 'Developer' } })).id;

  await mkUser('admin', 'Company Admin');
  await mkUser('pm', 'Project Manager');
  await mkUser('pm_west', 'Project Manager', A, ids.branch2);
  await mkUser('mgr', 'Employee');
  await mkUser('emp1', 'Employee');
  await mkUser('emp2', 'Employee');
  await mkUser('outsider', 'Company Admin', B);

  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  configureApp(app, ['http://localhost:3000']);
  await app.init();

  const mgrEmp = await newEmployee({ firstName: 'Line', lastName: 'Manager', userId: ids.mgr });
  ids.e_mgr = mgrEmp.id;
  ids.e_pm = (await newEmployee({ firstName: 'Proj', lastName: 'Lead', userId: ids.pm })).id;
  ids.e_emp1 = (await newEmployee({ firstName: 'Alice', lastName: 'Dev', userId: ids.emp1, managerId: ids.e_mgr })).id;
  ids.e_emp2 = (await newEmployee({ firstName: 'Bob', lastName: 'QA', userId: ids.emp2, managerId: ids.e_mgr, branchId: ids.branch2 })).id;
});

afterAll(async () => {
  await cleanup();
  await app.close();
  await owner.$disconnect();
});

// ============================================================ projects & members
describe('projects CRUD, lifecycle, members and visibility', () => {
  it('creates projects with sequence numbers, enforces optimistic locking and lifecycle transitions', async () => {
    const pm = await as('pm');
    const emp1 = await as('emp1');

    // Plain employee cannot create projects
    expect((await emp1.post('/projects', { name: 'Unauthorized' })).status).toBe(403);
    // Validation: endDate before startDate
    expect((await pm.post('/projects', { name: 'Bad Dates', startDate: '2026-06-10', endDate: '2026-06-01' })).status).toBe(400);

    const p1Res = await pm.post('/projects', {
      name: 'ERP Rollout',
      clientName: 'Acme Corp',
      branchId: ids.branch1,
      managerId: ids.e_pm,
      startDate: wk(-4),
      endDate: wk(12),
      budgetHours: '100.00',
    });
    expect(p1Res.status).toBe(201);
    expect(p1Res.body.data.projectNo).toMatch(/^PRJ-\d{4}$/);
    expect(p1Res.body.data.status).toBe('planning');
    expect(p1Res.body.data.budgetHours).toBe('100.00');
    ids.p1 = p1Res.body.data.id;

    // Optimistic locking
    const upd = await pm.patch(`/projects/${ids.p1}`, { version: 1, description: 'Phase 1 implementation' });
    expect(upd.status).toBe(200);
    expect(upd.body.data.version).toBe(2);
    const stale = await pm.patch(`/projects/${ids.p1}`, { version: 1, name: 'Stale' });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_MISMATCH');

    // Invalid lifecycle jump planning -> completed
    const badTrans = await pm.post(`/projects/${ids.p1}/status`, { version: 2, status: 'completed' });
    expect(badTrans.status).toBe(409);
    expect(badTrans.body.error.code).toBe('INVALID_STATE');

    // Valid transition planning -> active
    const act = await pm.post(`/projects/${ids.p1}/status`, { version: 2, status: 'active' });
    expect(act.status).toBe(200);
    expect(act.body.data.status).toBe('active');
    expect(act.body.data.version).toBe(3);

    // Create a second project in branch 2
    const p2Res = await pm.post('/projects', {
      name: 'West Warehouse Upgrade',
      branchId: ids.branch2,
      isBillable: false,
    });
    expect(p2Res.status).toBe(201);
    ids.p2 = p2Res.body.data.id;
    expect((await pm.post(`/projects/${ids.p2}/status`, { version: 1, status: 'active' })).status).toBe(200);
  });

  it('manages members, hides sensitive costRate from plain members, and enforces project visibility', async () => {
    const pm = await as('pm');
    const emp1 = await as('emp1');
    const emp2 = await as('emp2');

    // Before being added, emp1 sees no projects and gets 404 on p1
    expect((await emp1.get('/projects')).body.data).toEqual([]);
    expect((await emp1.get(`/projects/${ids.p1}`)).status).toBe(404);

    // Add emp1 (general rate) and emp2 (with project cost rate override) to p1
    const m1 = await pm.post(`/projects/${ids.p1}/members`, { employeeId: ids.e_emp1, role: 'lead', allocationPct: '80.00' });
    expect(m1.status).toBe(201);
    expect(m1.body.data.costRate).toBeNull();
    ids.m1 = m1.body.data.id;

    // Duplicate member refused
    const dup = await pm.post(`/projects/${ids.p1}/members`, { employeeId: ids.e_emp1 });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('MEMBER_EXISTS');

    const m2 = await pm.post(`/projects/${ids.p1}/members`, {
      employeeId: ids.e_emp2,
      role: 'member',
      costRate: '120.0000',
      allocationPct: '50.00',
    });
    expect(m2.status).toBe(201);
    expect(m2.body.data.costRate).toBe('120.0000');
    ids.m2 = m2.body.data.id;

    // Now emp1 sees p1 (and NOT p2)
    const emp1Projects = (await emp1.get('/projects')).body.data as { id: string }[];
    expect(emp1Projects.map((p) => p.id)).toEqual([ids.p1]);
    expect((await emp1.get(`/projects/${ids.p1}`)).status).toBe(200);
    expect((await emp1.get(`/projects/${ids.p2}`)).status).toBe(404);

    // Sensitive costRate is hidden from plain members, visible to PM
    const emp1Members = (await emp1.get(`/projects/${ids.p1}/members`)).body.data as Record<string, unknown>[];
    expect(emp1Members).toHaveLength(2);
    expect(emp1Members.every((m) => !('costRate' in m))).toBe(true);

    const pmMembers = (await pm.get(`/projects/${ids.p1}/members`)).body.data as { id: string; costRate: string | null }[];
    expect(pmMembers.find((m) => m.id === ids.m2)?.costRate).toBe('120.0000');

    // emp2 sees p1 too (active member), update member version check
    expect((await emp2.get(`/projects/${ids.p1}`)).status).toBe(200);
    expect((await pm.patch(`/projects/${ids.p1}/members/${ids.m1}`, { version: 99, role: 'member' })).body.error.code).toBe('VERSION_MISMATCH');
  });
});

// ================================================ milestones, tasks, DAG, comments
describe('milestones, tasks, dependency DAG cycles and comments', () => {
  it('manages milestones, sequential tasks, DAG cycle rejection, finish-to-start and comments', async () => {
    const pm = await as('pm');
    const emp1 = await as('emp1');

    const ms = await pm.post(`/projects/${ids.p1}/milestones`, { name: 'MVP Go-Live', dueDate: wk(4) });
    expect(ms.status).toBe(201);
    expect(ms.body.data.status).toBe('pending');
    expect(ms.body.data.achievedAt).toBeNull();
    ids.ms1 = ms.body.data.id;

    const msAchieved = await pm.patch(`/projects/${ids.p1}/milestones/${ids.ms1}`, { version: 1, status: 'achieved' });
    expect(msAchieved.status).toBe(200);
    expect(msAchieved.body.data.achievedAt).toBeTruthy();

    // Create 3 tasks: T1, T2, T3
    const t1 = (await pm.post(`/projects/${ids.p1}/tasks`, { title: 'Design Schema', milestoneId: ids.ms1, assigneeId: ids.e_emp1, estimateHours: '16.00' })).body.data;
    const t2 = (await pm.post(`/projects/${ids.p1}/tasks`, { title: 'Build API', milestoneId: ids.ms1, assigneeId: ids.e_emp1, priority: 'high' })).body.data;
    const t3 = (await pm.post(`/projects/${ids.p1}/tasks`, { title: 'Run UAT', assigneeId: ids.e_emp2 })).body.data;
    expect([t1.taskNo, t2.taskNo, t3.taskNo]).toEqual([1, 2, 3]);
    ids.t1 = t1.id;
    ids.t2 = t2.id;
    ids.t3 = t3.id;

    // Dependencies: T2 depends on T1, T3 depends on T2
    expect((await pm.post(`/projects/${ids.p1}/tasks/${ids.t2}/dependencies`, { dependsOnTaskId: ids.t1 })).status).toBe(201);
    expect((await pm.post(`/projects/${ids.p1}/tasks/${ids.t3}/dependencies`, { dependsOnTaskId: ids.t2 })).status).toBe(201);

    // Self-dependency -> 422 DEPENDENCY_CYCLE
    const selfDep = await pm.post(`/projects/${ids.p1}/tasks/${ids.t1}/dependencies`, { dependsOnTaskId: ids.t1 });
    expect(selfDep.status).toBe(422);
    expect(selfDep.body.error.code).toBe('DEPENDENCY_CYCLE');

    // Transitive cycle T1 -> T3 -> 422 DEPENDENCY_CYCLE
    const cycleDep = await pm.post(`/projects/${ids.p1}/tasks/${ids.t1}/dependencies`, { dependsOnTaskId: ids.t3 });
    expect(cycleDep.status).toBe(422);
    expect(cycleDep.body.error.code).toBe('DEPENDENCY_CYCLE');

    // Duplicate dependency -> 409 DUPLICATE_DEPENDENCY
    const dupDep = await pm.post(`/projects/${ids.p1}/tasks/${ids.t2}/dependencies`, { dependsOnTaskId: ids.t1 });
    expect(dupDep.status).toBe(409);
    expect(dupDep.body.error.code).toBe('DUPLICATE_DEPENDENCY');

    // Finish-to-start: T2 cannot start while T1 is not done
    const blocked = await pm.post(`/projects/${ids.p1}/tasks/${ids.t2}/status`, { version: 1, status: 'in_progress' });
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.code).toBe('PREDECESSOR_INCOMPLETE');

    // Complete T1 -> progress becomes 33.33%, then T2 can start
    const done1 = await pm.post(`/projects/${ids.p1}/tasks/${ids.t1}/status`, { version: 1, status: 'done' });
    expect(done1.status).toBe(200);
    expect(done1.body.data.completedAt).toBeTruthy();
    expect(done1.body.data.projectProgress).toEqual({
      totalTasks: 3,
      activeTasks: 3,
      doneTasks: 1,
      cancelledTasks: 0,
      progressPct: '33.33',
    });

    const start2 = await pm.post(`/projects/${ids.p1}/tasks/${ids.t2}/status`, { version: 1, status: 'in_progress' });
    expect(start2.status).toBe(200);

    // Plain project member can post and read task comments
    const comment = await emp1.post(`/projects/${ids.p1}/tasks/${ids.t2}/comments`, { body: 'Working on endpoints now' });
    expect(comment.status).toBe(201);
    const comments = await emp1.get(`/projects/${ids.p1}/tasks/${ids.t2}/comments`);
    expect(comments.body.data).toHaveLength(1);
    expect(comments.body.data[0].body).toBe('Working on endpoints now');
  });
});

// ======================================= cost rates, budget lines, expenses
describe('cost rates, budget lines and project expenses', () => {
  it('configures effective-dated cost rates, budget lines and records/voids expenses atomically', async () => {
    const pm = await as('pm');

    // Effective-dated rates for emp1: 50/hr before wk(0), 80/hr starting wk(0)
    const r1 = await pm.post('/projects/cost-rates', { employeeId: ids.e_emp1, hourlyRate: '50.0000', effectiveFrom: wk(-8) });
    expect(r1.status).toBe(201);
    const r2 = await pm.post('/projects/cost-rates', { employeeId: ids.e_emp1, hourlyRate: '80.0000', effectiveFrom: wk(0) });
    expect(r2.status).toBe(201);
    // Duplicate date -> 409
    expect((await pm.post('/projects/cost-rates', { employeeId: ids.e_emp1, hourlyRate: '90.0000', effectiveFrom: wk(0) })).body.error.code).toBe('COST_RATE_EXISTS');

    // Budget lines: labour 5000, materials 1500, travel 500 -> total 7000
    expect((await pm.put(`/projects/${ids.p1}/budget-lines`, { category: 'labour', amount: '5000.00' })).status).toBe(200);
    expect((await pm.put(`/projects/${ids.p1}/budget-lines`, { category: 'materials', amount: '1500.00' })).status).toBe(200);
    expect((await pm.put(`/projects/${ids.p1}/budget-lines`, { category: 'travel', amount: '500.00' })).status).toBe(200);
    const budget = await pm.get(`/projects/${ids.p1}/budget-lines`);
    expect(budget.body.data.totalBudget).toBe('7000.00');

    // Record two expenses; void one -> net materials = 450.00
    const exp1 = await pm.post(`/projects/${ids.p1}/expenses`, {
      category: 'materials',
      expenseDate: wk(-1),
      description: 'Server racks',
      amount: '450.00',
      reference: 'INV-9001',
    });
    expect(exp1.status).toBe(201);
    ids.exp1 = exp1.body.data.id;

    const exp2 = await pm.post(`/projects/${ids.p1}/expenses`, {
      category: 'travel',
      expenseDate: wk(-1),
      description: 'Duplicate flight booking',
      amount: '300.00',
    });
    expect(exp2.status).toBe(201);
    ids.exp2 = exp2.body.data.id;

    const voided = await pm.post(`/projects/${ids.p1}/expenses/${ids.exp2}/void`, { reason: 'Entered twice' });
    expect(voided.status).toBe(200);
    expect(voided.body.data.status).toBe('voided');
    // Double void refused
    expect((await pm.post(`/projects/${ids.p1}/expenses/${ids.exp2}/void`, { reason: 'Again' })).body.error.code).toBe('INVALID_STATE');

    // Verify append-only postings + reversal exist in project_cost_entries
    const expenseEntries = await owner.projectCostEntry.findMany({
      where: { companyId: A, projectId: ids.p1, sourceType: 'expense' },
      orderBy: { seq: 'asc' },
    });
    expect(expenseEntries.map((e) => [e.kind, e.category, e.amount.toFixed(2)])).toEqual([
      ['posting', 'materials', '450.00'],
      ['posting', 'travel', '300.00'],
      ['reversal', 'travel', '-300.00'],
    ]);
  });
});

// ==================================== timesheets, approval, outbox I16, costs
describe('timesheets, workflow & direct approval, frozen trigger and cost report', () => {
  it('validates membership, daily 24h cap, overlap, and supports direct approval + outbox event I16', async () => {
    const emp1 = await as('emp1');
    const pm = await as('pm');

    // Non-member project rejected (emp1 is not a member of p2)
    const nonMember = await emp1.post('/timesheets', {
      periodStart: wk(-2),
      entries: [{ projectId: ids.p2, workDate: wk(-2), hours: '4.00' }],
    });
    expect(nonMember.status).toBe(422);
    expect(nonMember.body.error.code).toBe('NOT_PROJECT_MEMBER');

    // Daily total > 24h rejected
    const over24 = await emp1.post('/timesheets', {
      periodStart: wk(-2),
      entries: [
        { projectId: ids.p1, taskId: ids.t1, workDate: wk(-2), hours: '15.00' },
        { projectId: ids.p1, taskId: ids.t2, workDate: wk(-2), hours: '10.00' },
      ],
    });
    expect(over24.status).toBe(422);
    expect(over24.body.error.code).toBe('DAILY_HOURS_EXCEEDED');

    // Create valid timesheet for wk(-2): 8h billable + 2h non-billable = 10h @ 50/hr = 500.00
    const ts1 = await emp1.post('/timesheets', {
      periodStart: wk(-2),
      entries: [
        { projectId: ids.p1, taskId: ids.t1, workDate: wk(-2), hours: '8.00', isBillable: true },
        { projectId: ids.p1, taskId: ids.t2, workDate: addDays(wk(-2), 1), hours: '2.00', isBillable: false },
      ],
    });
    expect(ts1.status).toBe(201);
    expect(ts1.body.data.timesheetNo).toMatch(/^TS-\d{5}$/);
    expect(ts1.body.data.totalHours).toBe('10.00');
    ids.ts1 = ts1.body.data.id;

    // Overlapping timesheet refused by DB exclusion constraint
    const overlap = await emp1.post('/timesheets', {
      periodStart: addDays(wk(-2), 2),
      periodEnd: addDays(wk(-2), 8),
      entries: [],
    });
    expect(overlap.status).toBe(409);
    expect(overlap.body.error.code).toBe('TIMESHEET_OVERLAP');

    // Submit (no workflow configured yet -> direct approval path)
    const sub1 = await emp1.post(`/timesheets/${ids.ts1}/submit`, { version: 1 });
    expect(sub1.status).toBe(200);
    expect(sub1.body.data.status).toBe('submitted');
    expect(sub1.body.data.workflowInstanceId).toBeNull();

    // Direct approve by PM (has projects.timesheets.approve)
    const app1 = await pm.post(`/timesheets/${ids.ts1}/approve`);
    expect(app1.status).toBe(200);
    expect(app1.body.data.status).toBe('approved');
    expect(app1.body.data.entries.map((e: { costRate: string; costAmount: string }) => [e.costRate, e.costAmount])).toEqual([
      ['50.0000', '400.00'],
      ['50.0000', '100.00'],
    ]);

    // DB trigger prevents mutating time_entries of an approved timesheet
    const frozenEntry = await owner.timeEntry.findFirstOrThrow({ where: { timesheetId: ids.ts1 } });
    await expect(owner.timeEntry.update({ where: { id: frozenEntry.id }, data: { hours: 1 } })).rejects.toThrow(/cannot be changed/);

    // Outbox event I16 published atomically
    const outbox = await owner.outboxEvent.findMany({ where: { companyId: A, type: 'timesheet.approved' } });
    expect(outbox).toHaveLength(1);
    expect(outbox[0]!.payload).toMatchObject({
      timesheetId: ids.ts1,
      totalHours: '10.00',
      totalCost: '500.00',
    });
  });

  it('routes through workflow approval when defined, resolves effective-dated & override rates, and supports reversal', async () => {
    const admin = await as('admin');
    const emp1 = await as('emp1');
    const emp2 = await as('emp2');
    const mgr = await as('mgr');
    const pm = await as('pm');

    // Configure workflow definition for timesheet (line manager approves)
    const def = await admin.post('/workflows/definitions', {
      entityType: 'timesheet',
      name: 'Timesheet Approval',
      steps: [{ name: 'Line Manager', approverType: 'manager' }],
    });
    expect(def.status).toBe(201);

    // emp1 logs 5h on wk(0) -> uses new effective rate 80.00/hr = 400.00
    const ts2 = await emp1.post('/timesheets', {
      periodStart: wk(0),
      entries: [{ projectId: ids.p1, taskId: ids.t2, workDate: wk(0), hours: '5.00', isBillable: true }],
    });
    expect(ts2.status).toBe(201);
    ids.ts2 = ts2.body.data.id;

    const sub2 = await emp1.post(`/timesheets/${ids.ts2}/submit`, {});
    expect(sub2.status).toBe(200);
    expect(sub2.body.data.workflowInstanceId).toBeTruthy();

    // Direct approve must be rejected when workflow manages the timesheet
    expect((await pm.post(`/timesheets/${ids.ts2}/approve`)).body.error.code).toBe('WORKFLOW_MANAGED');

    // Manager approves via workflows inbox
    const act = await mgr.post(`/workflows/instances/${sub2.body.data.workflowInstanceId}/act`, { decision: 'approve' });
    expect(act.status).toBe(200);

    const ts2After = await pm.get(`/timesheets/${ids.ts2}`);
    expect(ts2After.body.data.status).toBe('approved');
    expect(ts2After.body.data.entries[0]).toMatchObject({ costRate: '80.0000', costAmount: '400.00' });

    // emp2 logs 4h on wk(0) -> uses project member costRate override 120.00/hr = 480.00
    const ts3 = await emp2.post('/timesheets', {
      periodStart: wk(0),
      entries: [{ projectId: ids.p1, taskId: ids.t3, workDate: wk(0), hours: '4.00', isBillable: true }],
    });
    expect(ts3.status).toBe(201);
    ids.ts3 = ts3.body.data.id;
    const sub3 = await emp2.post(`/timesheets/${ids.ts3}/submit`, {});
    expect((await mgr.post(`/workflows/instances/${sub3.body.data.workflowInstanceId}/act`, { decision: 'approve' })).status).toBe(200);

    // Reverse emp2's timesheet -> nets out 4h / 480.00 via reversal entry
    const rev = await pm.post(`/timesheets/${ids.ts3}/reverse`, { reason: 'Wrong project code' });
    expect(rev.status).toBe(200);
    expect(rev.body.data.status).toBe('cancelled');
    expect(rev.body.data.reversedAt).toBeTruthy();

    // Exact cost report check:
    // Budget: labour 5000 + materials 1500 + travel 500 = 7000.00
    // Labour actuals: ts1 (10h, 500) + ts2 (5h, 400) + ts3 (4h, 480) + ts3 reversal (-4h, -480) = 15.00h, 900.00
    // Expense actuals: exp1 (materials 450) + exp2 (travel 300) + exp2 void (-300) = 450.00
    // Total actuals: 1350.00; Variance: 7000 - 1350 = 5650.00; Burn%: 1350/7000*100 = 19.29%
    const report = await pm.get(`/projects/${ids.p1}/cost-report`);
    expect(report.status).toBe(200);
    expect(report.body.data.budget).toMatchObject({
      total: '7000.00',
      actual: '1350.00',
      labourCost: '900.00',
      expenseCost: '450.00',
      variance: '5650.00',
      burnPct: '19.29',
    });
    expect(report.body.data.hours).toEqual({
      budgetHours: '100.00',
      loggedHours: '15.00',
      billableHours: '13.00',
      nonBillableHours: '2.00',
      variance: '85.00',
      burnPct: '15.00',
    });

    // Plain employee cannot access cost report
    expect((await emp1.get(`/projects/${ids.p1}/cost-report`)).status).toBe(403);
  });

  it('enforces append-only project_cost_entries at the database layer', async () => {
    const entry = await owner.projectCostEntry.findFirstOrThrow({ where: { companyId: A } });
    await expect(owner.projectCostEntry.update({ where: { id: entry.id }, data: { amount: 9999 } })).rejects.toThrow(/append-only/);
    const svc = app.get(PrismaService);
    await expect(svc.withTenant({ companyId: A }, (tx) => tx.projectCostEntry.delete({ where: { id: entry.id } }))).rejects.toThrow();
    await expect(svc.withTenant({ companyId: A }, (tx) => tx.projectCostEntry.update({ where: { id: entry.id }, data: { amount: 1 } }))).rejects.toThrow();
  });
});

// ======================================= scoping, isolation & audit chain
describe('branch scoping, cross-company isolation and audit chain', () => {
  it('enforces branch scoping for branch-restricted project managers', async () => {
    const pmWest = await as('pm_west');
    const list = (await pmWest.get('/projects')).body.data as { id: string }[];
    expect(list.map((p) => p.id)).toContain(ids.p2);
    expect(list.map((p) => p.id)).not.toContain(ids.p1);
    expect((await pmWest.get(`/projects/${ids.p1}`)).status).toBe(404);
    expect((await pmWest.get(`/projects/${ids.p1}/cost-report`)).status).toBe(404);
    expect((await pmWest.post('/projects', { name: 'Wrong Branch', branchId: ids.branch1 })).status).toBe(403);
  });

  it('isolates companies completely (404 / empty lists)', async () => {
    const outsider = await as('outsider');
    expect((await outsider.get('/projects')).body.data).toEqual([]);
    expect((await outsider.get('/timesheets')).body.data).toEqual([]);
    expect((await outsider.get(`/projects/${ids.p1}`)).status).toBe(404);
    expect((await outsider.get(`/projects/${ids.p1}/tasks`)).status).toBe(404);
    expect((await outsider.get(`/projects/${ids.p1}/cost-report`)).status).toBe(404);
    expect((await outsider.get(`/timesheets/${ids.ts1}`)).status).toBe(404);
  });

  it('keeps the tamper-evident audit chain intact', async () => {
    const v = await app.get(AuditService).verifyChain(A);
    expect(v.ok).toBe(true);
    expect(v.checked).toBeGreaterThan(20);
  });
});
