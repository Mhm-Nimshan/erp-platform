import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/database/prisma.service';
import { PrismaClient } from '../src/generated/prisma/client';
import { AuditService } from '../src/modules/audit/audit.service';
import { PasswordService } from '../src/modules/auth/password.service';
import { PerfAppraisalsService } from '../src/modules/performance/appraisals.service';
import { anonymousOrderKey } from '../src/modules/performance/performance.logic';
import { seedPermissionsAndRoles } from '../src/modules/rbac/seed';

const PASSWORD = 'Correct-Horse-Battery-9';
const owner = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_MIGRATOR_URL }) });
const passwords = new PasswordService();
const email = (n: string) => `${n}@performance.invalid`;
const PDF = Buffer.from('%PDF-1.4\n%certificate\n');

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => iso(new Date(new Date(`${s}T00:00:00Z`).getTime() + n * 86_400_000));
const todayIso = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Colombo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());

let app: INestApplication;
let A: string;
let B: string;
let roles: Map<string, string>;
const ids: Record<string, string> = {};

async function cleanup() {
  const users = await owner.user.findMany({ where: { email: { endsWith: '@performance.invalid' } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const cids = (await owner.company.findMany({ where: { name: { startsWith: 'PerfTest' } }, select: { id: true } })).map((c) => c.id);

  await owner.outboxEvent.deleteMany({ where: { companyId: { in: cids } } });
  await owner.document.deleteMany({ where: { companyId: { in: cids } } });
  await owner.trainingRecord.deleteMany({ where: { companyId: { in: cids } } });
  await owner.perfFeedback.deleteMany({ where: { companyId: { in: cids } } });
  await owner.perfAppraisalHistory.deleteMany({ where: { companyId: { in: cids } } });
  await owner.perfAppraisalRating.deleteMany({ where: { companyId: { in: cids } } });
  await owner.perfAppraisal.deleteMany({ where: { companyId: { in: cids } } });
  await owner.perfGoal.deleteMany({ where: { companyId: { in: cids } } });
  await owner.perfCycleCompetency.deleteMany({ where: { companyId: { in: cids } } });
  await owner.perfCycle.deleteMany({ where: { companyId: { in: cids } } });
  await owner.perfKpi.deleteMany({ where: { companyId: { in: cids } } });
  await owner.perfCompetency.deleteMany({ where: { companyId: { in: cids } } });
  await owner.perfRatingLevel.deleteMany({ where: { companyId: { in: cids } } });
  await owner.setting.deleteMany({ where: { companyId: { in: cids } } });
  await owner.notificationDelivery.deleteMany({ where: { companyId: { in: cids } } });
  await owner.notification.deleteMany({ where: { companyId: { in: cids } } });
  await owner.employmentHistory.deleteMany({ where: { companyId: { in: cids } } });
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
  return u.id;
}

async function as(who: string) {
  const agent = request.agent(app.getHttpServer());
  const res = await agent.post('/api/v1/auth/login').send({ email: email(who), password: PASSWORD });
  expect(res.status).toBe(200);
  const csrf = /erp_csrf=([^;]*)/.exec((res.headers['set-cookie'] as unknown as string[]).join(';'))![1]!;
  return {
    get: (u: string) => agent.get(`/api/v1${u}`),
    post: (u: string, b: object = {}) => agent.post(`/api/v1${u}`).set('x-csrf-token', csrf).send(b),
    put: (u: string, b: object = {}) => agent.put(`/api/v1${u}`).set('x-csrf-token', csrf).send(b),
    patch: (u: string, b: object) => agent.patch(`/api/v1${u}`).set('x-csrf-token', csrf).send(b),
    del: (u: string) => agent.delete(`/api/v1${u}`).set('x-csrf-token', csrf),
    upload: (data: Buffer, filename: string, fields: Record<string, string>) => {
      let r = agent.post('/api/v1/documents').set('x-csrf-token', csrf);
      for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
      return r.attach('file', data, { filename, contentType: 'application/pdf' });
    },
  };
}

let empSeq = 0;
async function mkEmployee(
  who: string,
  over: {
    firstName?: string;
    lastName?: string;
    userId?: string;
    departmentId?: string;
    branchId?: string;
    managerId?: string;
    employmentType?: string;
  } = {},
) {
  const n = ++empSeq;
  const res = await (await as(who)).post('/employees', {
    firstName: over.firstName ?? 'Perf',
    lastName: over.lastName ?? `Emp${n}`,
    dateOfBirth: '1991-04-10',
    employmentType: over.employmentType ?? 'permanent',
    hireDate: '2024-01-10',
    departmentId: over.departmentId ?? ids.deptEng,
    designationId: ids.desig,
    branchId: over.branchId ?? ids.branchHO,
    userId: over.userId,
    managerId: over.managerId,
  });
  expect(res.status).toBe(201);
  return res.body.data as { id: string; employeeNo: string };
}

beforeAll(async () => {
  await cleanup();
  roles = await seedPermissionsAndRoles(owner);
  A = (await owner.company.create({ data: { name: 'PerfTest A', timezone: 'Asia/Colombo' } })).id;
  B = (await owner.company.create({ data: { name: 'PerfTest B', timezone: 'Asia/Colombo' } })).id;

  ids.branchHO = (await owner.branch.create({ data: { companyId: A, code: 'HO', name: 'Head Office' } })).id;
  ids.branchB1 = (await owner.branch.create({ data: { companyId: A, code: 'B1', name: 'Branch One' } })).id;
  ids.branchB = (await owner.branch.create({ data: { companyId: B, code: 'HO', name: 'B Head Office' } })).id;

  ids.deptEng = (await owner.department.create({ data: { companyId: A, code: 'ENG', name: 'Engineering' } })).id;
  ids.deptSales = (await owner.department.create({ data: { companyId: A, code: 'SLS', name: 'Sales' } })).id;
  ids.desig = (await owner.designation.create({ data: { companyId: A, code: 'DEV', name: 'Engineer' } })).id;
  ids.deptB = (await owner.department.create({ data: { companyId: B, code: 'ENG', name: 'B Eng' } })).id;
  ids.desigB = (await owner.designation.create({ data: { companyId: B, code: 'DEV', name: 'B Eng' } })).id;

  await mkUser('hrmgr', 'HR Manager', A);
  await mkUser('hrbranch', 'HR Manager', A, ids.branchB1);
  await mkUser('mgr', 'Employee', A);
  await mkUser('emp1', 'Employee', A);
  await mkUser('emp2', 'Employee', A);
  await mkUser('peer1', 'Employee', A);
  await mkUser('peer2', 'Employee', A);
  await mkUser('peer3', 'Employee', A);
  await mkUser('cashier', 'Cashier', A); // has ess.access, NO performance.participate/view/manage, NO training.view/manage
  await mkUser('adminb', 'Company Admin', B);

  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  configureApp(app, ['http://localhost:3000']);
  await app.init();

  // Create linked employees in Company A
  ids.empHr = (await mkEmployee('hrmgr', { firstName: 'Helen', lastName: 'HR', userId: ids.hrmgr })).id;
  ids.empMgr = (await mkEmployee('hrmgr', { firstName: 'Morgan', lastName: 'Manager', userId: ids.mgr })).id;
  ids.emp1 = (await mkEmployee('hrmgr', { firstName: 'Alice', lastName: 'Dev', userId: ids.emp1, managerId: ids.empMgr })).id;
  ids.emp2 = (
    await mkEmployee('hrmgr', {
      firstName: 'Bob',
      lastName: 'Branch',
      userId: ids.emp2,
      departmentId: ids.deptSales,
      branchId: ids.branchB1,
      managerId: ids.empMgr,
    })
  ).id;
  ids.empPeer1 = (await mkEmployee('hrmgr', { firstName: 'Carol', lastName: 'Peer', userId: ids.peer1, managerId: ids.empMgr })).id;
  ids.empPeer2 = (await mkEmployee('hrmgr', { firstName: 'Dan', lastName: 'Peer', userId: ids.peer2, managerId: ids.empMgr })).id;
  ids.empPeer3 = (await mkEmployee('hrmgr', { firstName: 'Eve', lastName: 'Peer', userId: ids.peer3, managerId: ids.empMgr })).id;
});

afterAll(async () => {
  await cleanup();
  await app.close();
  await owner.$disconnect();
});

describe('1. Rating scale, competencies, and KPIs', () => {
  it('auto-seeds the default 5-level scale and lets HR customize it before any cycle opens', async () => {
    const hr = await as('hrmgr');
    const emp = await as('emp1');
    const cashier = await as('cashier');

    // Unauthenticated rejected
    expect((await request(app.getHttpServer()).get('/api/v1/performance/rating-scale')).status).toBe(401);
    // Cashier (no performance.* permission) rejected
    expect((await cashier.get('/performance/rating-scale')).status).toBe(403);
    // Employee can read default scale
    const r0 = await emp.get('/performance/rating-scale');
    expect(r0.status).toBe(200);
    expect(r0.body.data.levels).toHaveLength(5);
    expect(r0.body.data.levels[0]).toMatchObject({ value: 1, label: 'Unsatisfactory' });

    // Employee cannot update scale
    expect((await emp.put('/performance/rating-scale', { levels: r0.body.data.levels })).status).toBe(403);

    // Invalid scale (gap in values) rejected
    const bad = await hr.put('/performance/rating-scale', {
      levels: [
        { value: 1, label: 'Low' },
        { value: 2, label: 'Mid' },
        { value: 4, label: 'High' },
      ],
    });
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe('INVALID_RATING_SCALE');

    // Valid custom 4-level scale succeeds, then restore 5-level scale for subsequent tests
    const ok4 = await hr.put('/performance/rating-scale', {
      levels: [
        { value: 1, label: 'Below' },
        { value: 2, label: 'Developing' },
        { value: 3, label: 'Proficient' },
        { value: 4, label: 'Exceptional' },
      ],
    });
    expect(ok4.status).toBe(200);
    expect(ok4.body.data.levels).toHaveLength(4);

    const ok5 = await hr.put('/performance/rating-scale', {
      levels: [
        { value: 1, label: 'Unsatisfactory' },
        { value: 2, label: 'Needs improvement' },
        { value: 3, label: 'Meets expectations' },
        { value: 4, label: 'Exceeds expectations' },
        { value: 5, label: 'Outstanding' },
      ],
    });
    expect(ok5.status).toBe(200);
  });

  it('manages competencies and KPIs with duplicate detection, optimistic locking, and sort allow-lists', async () => {
    const hr = await as('hrmgr');
    const c1 = await hr.post('/performance/competencies', { code: 'COMM', name: 'Communication', description: 'Clear writing' });
    expect(c1.status).toBe(201);
    ids.comp1 = c1.body.data.id;

    const c2 = await hr.post('/performance/competencies', { code: 'OWN', name: 'Ownership' });
    expect(c2.status).toBe(201);
    ids.comp2 = c2.body.data.id;

    // Duplicate code -> 409
    const dupC = await hr.post('/performance/competencies', { code: 'COMM', name: 'Duplicate' });
    expect(dupC.status).toBe(409);
    expect(dupC.body.error.code).toBe('DUPLICATE_CODE');

    // Update + stale version -> 409
    const up = await hr.patch(`/performance/competencies/${ids.comp1}`, { version: 1, name: 'Communication & Clarity' });
    expect(up.status).toBe(200);
    expect(up.body.data.version).toBe(2);
    const stale = await hr.patch(`/performance/competencies/${ids.comp1}`, { version: 1, name: 'Stale' });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_MISMATCH');

    // Invalid sort -> 400
    expect((await hr.get('/performance/competencies?sort=nonexistent')).status).toBe(400);

    // KPI CRUD
    const k1 = await hr.post('/performance/kpis', { code: 'UPTIME', name: 'Service Uptime', unit: '%', targetType: 'higher_better' });
    expect(k1.status).toBe(201);
    ids.kpi1 = k1.body.data.id;

    expect((await hr.post('/performance/kpis', { code: 'UPTIME', name: 'Dup', unit: '%', targetType: 'target' })).status).toBe(409);
    const kup = await hr.patch(`/performance/kpis/${ids.kpi1}`, { version: 1, unit: 'percent' });
    expect(kup.status).toBe(200);
    expect((await hr.patch(`/performance/kpis/${ids.kpi1}`, { version: 1, unit: 'stale' })).status).toBe(409);
  });
});

describe('2. Cycles, scope matching, and rating-scale lock', () => {
  it('validates cycle dates, competency weights, scope, and locks rating scale once opened', async () => {
    const hr = await as('hrmgr');
    const emp = await as('emp1');

    // Competency weights > 100 rejected
    const badW = await hr.post('/performance/cycles', {
      name: 'Invalid Weight Cycle',
      periodStart: addDays(todayIso, -30),
      periodEnd: addDays(todayIso, 30),
      competencies: [
        { competencyId: ids.comp1, weight: 60 },
        { competencyId: ids.comp2, weight: 50 },
      ],
    });
    expect(badW.status).toBe(422);
    expect(badW.body.error.code).toBe('WEIGHT_LIMIT_EXCEEDED');

    // Create main review cycle with due dates inside lead window (today + 1, today + 2) so reminders test fires cleanly
    const cRes = await hr.post('/performance/cycles', {
      name: 'Annual Review 2026',
      periodStart: addDays(todayIso, -60),
      periodEnd: addDays(todayIso, 30),
      selfDueDate: addDays(todayIso, 1),
      managerDueDate: addDays(todayIso, 2),
      goalsShare: 70,
      competencies: [
        { competencyId: ids.comp1, weight: 60 },
        { competencyId: ids.comp2, weight: 40 },
      ],
    });
    expect(cRes.status).toBe(201);
    ids.cycleMain = cRes.body.data.id;

    // Draft cycle is hidden from regular participants
    expect((await emp.get(`/performance/cycles/${ids.cycleMain}`)).status).toBe(404);

    // Edit draft cycle
    const edited = await hr.patch(`/performance/cycles/${ids.cycleMain}`, { version: 1, goalsShare: 60 });
    expect(edited.status).toBe(200);
    expect(edited.body.data.goalsShare).toBe('60.00');
    expect((await hr.patch(`/performance/cycles/${ids.cycleMain}`, { version: 1, goalsShare: 70 })).status).toBe(409);
    const restored = await hr.patch(`/performance/cycles/${ids.cycleMain}`, { version: 2, goalsShare: 70 });
    expect(restored.status).toBe(200);

    // Open cycle -> creates appraisals + initial draft history for all live employees in Company A (7 employees)
    const opened = await hr.post(`/performance/cycles/${ids.cycleMain}/open`);
    expect(opened.status).toBe(200);
    expect(opened.body.data.status).toBe('open');
    expect(opened.body.data.appraisalsCreated).toBe(7);

    // Re-opening fails; editing open cycle fails
    expect((await hr.post(`/performance/cycles/${ids.cycleMain}/open`)).status).toBe(409);
    expect((await hr.patch(`/performance/cycles/${ids.cycleMain}`, { version: opened.body.data.version, name: 'No' })).status).toBe(409);

    // Rating scale is now locked because a cycle has been opened
    const scaleLocked = await hr.put('/performance/rating-scale', {
      levels: [
        { value: 1, label: 'Low' },
        { value: 2, label: 'Mid' },
        { value: 3, label: 'High' },
      ],
    });
    expect(scaleLocked.status).toBe(409);
    expect(scaleLocked.body.error.code).toBe('SCALE_IN_USE');

    // Scoped cycle targeting only Sales department (emp2 only)
    const scopedRes = await hr.post('/performance/cycles', {
      name: 'Sales Q2 Check-in',
      periodStart: addDays(todayIso, -10),
      periodEnd: addDays(todayIso, 20),
      scope: { departmentIds: [ids.deptSales] },
    });
    expect(scopedRes.status).toBe(201);
    ids.cycleSales = scopedRes.body.data.id;
    const openScoped = await hr.post(`/performance/cycles/${ids.cycleSales}/open`);
    expect(openScoped.status).toBe(200);
    expect(openScoped.body.data.appraisalsCreated).toBe(1);

    // Cannot close while unfinalized unless force=true
    const closeRefused = await hr.post(`/performance/cycles/${ids.cycleSales}/close`, {});
    expect(closeRefused.status).toBe(409);
    expect(closeRefused.body.error.code).toBe('UNFINALIZED_APPRAISALS');

    const closeForced = await hr.post(`/performance/cycles/${ids.cycleSales}/close`, { force: true });
    expect(closeForced.status).toBe(200);
    expect(closeForced.body.data.status).toBe('closed');
  });
});

describe('3. Goals, weight cap, and concurrent race protection', () => {
  it('enforces 100% weight cap, progress updates, cancellation, and visibility', async () => {
    const emp1 = await as('emp1');
    const mgr = await as('mgr');
    const peer1 = await as('peer1');

    // Employee creates own goal (60%)
    const g1 = await emp1.post('/performance/goals', {
      cycleId: ids.cycleMain,
      title: 'Deliver API v2',
      weight: 60,
      targetValue: '99.9500',
      dueDate: addDays(todayIso, 15),
      kpiId: ids.kpi1,
    });
    expect(g1.status).toBe(201);
    expect(g1.body.data.weight).toBe('60.00');
    ids.goal1 = g1.body.data.id;

    // Manager creates second goal for direct report emp1 (40%) -> total 100%
    const g2 = await mgr.post('/performance/goals', {
      cycleId: ids.cycleMain,
      employeeId: ids.emp1,
      title: 'Zero critical bugs',
      weight: 40,
      dueDate: addDays(todayIso, 20),
    });
    expect(g2.status).toBe(201);
    ids.goal2 = g2.body.data.id;

    // Exceeding 100% fails
    const gOver = await emp1.post('/performance/goals', {
      cycleId: ids.cycleMain,
      title: 'Extra goal',
      weight: 10,
      dueDate: addDays(todayIso, 20),
    });
    expect(gOver.status).toBe(422);
    expect(gOver.body.error.code).toBe('WEIGHT_LIMIT_EXCEEDED');

    // Peer cannot see or create goals for emp1
    expect((await peer1.get(`/performance/goals/${ids.goal1}`)).status).toBe(404);
    expect(
      (
        await peer1.post('/performance/goals', {
          cycleId: ids.cycleMain,
          employeeId: ids.emp1,
          title: 'Unauthorized',
          weight: 5,
          dueDate: addDays(todayIso, 10),
        })
      ).status,
    ).toBe(403);

    // Progress update derives status automatically and enforces optimistic locking
    const p1 = await emp1.post(`/performance/goals/${ids.goal1}/progress`, { version: 1, progressPercent: 50 });
    expect(p1.status).toBe(200);
    expect(p1.body.data.status).toBe('in_progress');
    expect((await emp1.post(`/performance/goals/${ids.goal1}/progress`, { version: 1, progressPercent: 80 })).status).toBe(409);

    // Create a temporary goal for emp2, then cancel it to verify freed weight can be reused
    const hr = await as('hrmgr');
    const temp = await hr.post('/performance/goals', {
      cycleId: ids.cycleMain,
      employeeId: ids.emp2,
      title: 'Temp goal',
      weight: 100,
      dueDate: addDays(todayIso, 10),
    });
    expect(temp.status).toBe(201);
    const cancelled = await hr.post(`/performance/goals/${temp.body.data.id}/cancel`, { version: 1 });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.status).toBe('cancelled');

    const replacement = await hr.post('/performance/goals', {
      cycleId: ids.cycleMain,
      employeeId: ids.emp2,
      title: 'Replacement goal',
      weight: 100,
      dueDate: addDays(todayIso, 10),
    });
    expect(replacement.status).toBe(201);
    ids.goalEmp2 = replacement.body.data.id;
  });

  it('prevents weight cap breach under simultaneous concurrent goal creation requests', async () => {
    const peer1 = await as('peer1');
    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        peer1.post('/performance/goals', {
          cycleId: ids.cycleMain,
          title: `Concurrent goal ${n}`,
          weight: 40,
          dueDate: addDays(todayIso, 15),
        }),
      ),
    );
    const created = results.filter((r) => r.status === 201);
    const rejected = results.filter((r) => r.status === 422 && r.body.error.code === 'WEIGHT_LIMIT_EXCEEDED');
    expect(created.length).toBe(2); // 2 x 40% = 80% <= 100%; 3rd would be 120%
    expect(rejected.length).toBe(3);

    const rows = await owner.perfGoal.findMany({
      where: { cycleId: ids.cycleMain, employeeId: ids.empPeer1, status: { not: 'cancelled' } },
      select: { weight: true },
    });
    const sum = rows.reduce((acc, g) => acc + Number(g.weight), 0);
    expect(sum).toBe(80);
  });
});

describe('4. Appraisal lifecycle, visibility gating, DB triggers, reminders, and outbox', () => {
  it('enforces the full 6-state flow, strict visibility, finalization lock, append-only history, and due reminders', async () => {
    const emp1 = await as('emp1');
    const mgr = await as('mgr');
    const hr = await as('hrmgr');
    const peer1 = await as('peer1');

    // Locate emp1's appraisal
    const listEmp1 = await emp1.get(`/performance/appraisals?cycleId=${ids.cycleMain}`);
    expect(listEmp1.status).toBe(200);
    expect(listEmp1.body.data).toHaveLength(1);
    const aprId = listEmp1.body.data[0].id as string;
    ids.aprEmp1 = aprId;
    expect(listEmp1.body.data[0].appraisalNo).toMatch(/^APR-\d{5}$/);
    expect(listEmp1.body.data[0].status).toBe('draft');

    // Peer cannot see emp1's appraisal
    expect((await peer1.get(`/performance/appraisals/${aprId}`)).status).toBe(404);

    // Trigger due reminders while in draft -> self_assessment_due sent to emp1, repeated call sends 0
    const rem1 = await hr.post('/performance/reminders/send');
    expect(rem1.status).toBe(200);
    expect(rem1.body.data.selfRemindersSent).toBeGreaterThanOrEqual(1);
    const rem2 = await app.get(PerfAppraisalsService).sendDueRemindersForCompany(A);
    expect(rem2.selfRemindersSent).toBe(0);
    const empNotifs0 = await emp1.get('/notifications');
    expect(
      (empNotifs0.body.data as { type: string }[]).some((n) => n.type === 'performance.self_assessment_due'),
    ).toBe(true);

    // Manager drafts ratings while still in draft (allowed), but employee CANNOT see them
    const mgrDraft = await mgr.put(`/performance/appraisals/${aprId}/manager`, {
      version: 1,
      comment: 'Secret manager draft',
      ratings: [
        { goalId: ids.goal1, rating: 4, comment: 'Strong delivery' },
        { goalId: ids.goal2, rating: 5, comment: 'Zero bugs' },
        { competencyId: ids.comp1, rating: 4 },
        { competencyId: ids.comp2, rating: 3 },
      ],
    });
    expect(mgrDraft.status).toBe(200);
    expect(mgrDraft.body.data.visibility).toEqual({ self: false, manager: true, outcome: false });
    expect(mgrDraft.body.data.managerRatings).toHaveLength(4);

    // Manager cannot submit before self_submitted
    expect((await mgr.post(`/performance/appraisals/${aprId}/submit-manager`, { version: mgrDraft.body.data.version })).status).toBe(409);

    // Employee views appraisal: sees own self section, sees ZERO manager data!
    const empViewDraft = await emp1.get(`/performance/appraisals/${aprId}`);
    expect(empViewDraft.status).toBe(200);
    expect(empViewDraft.body.data.visibility).toEqual({ self: true, manager: false, outcome: false });
    expect(empViewDraft.body.data.managerComment).toBeNull();
    expect(empViewDraft.body.data.managerRatings).toEqual([]);

    // Employee cannot submit with incomplete ratings
    const partialSelf = await emp1.put(`/performance/appraisals/${aprId}/self`, {
      version: empViewDraft.body.data.version,
      comment: 'Working on it',
      ratings: [{ goalId: ids.goal1, rating: 4 }],
    });
    expect(partialSelf.status).toBe(200);
    const badSubmit = await emp1.post(`/performance/appraisals/${aprId}/submit-self`, { version: partialSelf.body.data.version });
    expect(badSubmit.status).toBe(422);
    expect(badSubmit.body.error.code).toBe('INCOMPLETE_RATINGS');

    // Out-of-scale rating rejected
    const badRating = await emp1.put(`/performance/appraisals/${aprId}/self`, {
      version: partialSelf.body.data.version,
      ratings: [{ goalId: ids.goal1, rating: 7 }],
    });
    expect(badRating.status).toBe(422);
    expect(badRating.body.error.code).toBe('INVALID_RATING');

    // Complete self ratings and submit
    // Goals: 5@60% + 4@40% = 4.60; Comps: 4@60% + 4@40% = 4.00; Overall (70/30) = 0.7*4.6 + 0.3*4.0 = 4.42
    const fullSelf = await emp1.put(`/performance/appraisals/${aprId}/self`, {
      version: partialSelf.body.data.version,
      comment: 'Great year',
      ratings: [
        { goalId: ids.goal1, rating: 5 },
        { goalId: ids.goal2, rating: 4 },
        { competencyId: ids.comp1, rating: 4 },
        { competencyId: ids.comp2, rating: 4 },
      ],
    });
    expect(fullSelf.status).toBe(200);

    // HR view before self_submitted sees neither self nor manager draft
    const hrBeforeSelf = await hr.get(`/performance/appraisals/${aprId}`);
    expect(hrBeforeSelf.body.data.selfRatings).toEqual([]);
    expect(hrBeforeSelf.body.data.managerRatings).toEqual([]);

    const selfSub = await emp1.post(`/performance/appraisals/${aprId}/submit-self`, { version: fullSelf.body.data.version });
    expect(selfSub.status).toBe(200);
    expect(selfSub.body.data.status).toBe('self_submitted');
    expect(selfSub.body.data.selfScore).toBe('4.42');

    // Manager reminder now triggers for emp1's manager
    const remMgr = await app.get(PerfAppraisalsService).sendDueRemindersForCompany(A);
    expect(remMgr.managerRemindersSent).toBeGreaterThanOrEqual(1);
    const mgrNotifs = await mgr.get('/notifications');
    expect(
      (mgrNotifs.body.data as { type: string }[]).some((n) => n.type === 'performance.manager_assessment_due'),
    ).toBe(true);

    // Manager submits manager assessment
    // Goals: 4@60% + 5@40% = 4.40; Comps: 4@60% + 3@40% = 3.60; Overall (70/30) = 0.7*4.4 + 0.3*3.6 = 4.16
    const mgrSub = await mgr.post(`/performance/appraisals/${aprId}/submit-manager`, { version: selfSub.body.data.version });
    expect(mgrSub.status).toBe(200);
    expect(mgrSub.body.data.status).toBe('manager_submitted');
    expect(mgrSub.body.data.managerScore).toBe('4.16');
    expect(mgrSub.body.data.selfScore).toBe('4.42');

    // Employee STILL cannot see manager score or ratings!
    const empAfterMgr = await emp1.get(`/performance/appraisals/${aprId}`);
    expect(empAfterMgr.body.data.managerScore).toBeNull();
    expect(empAfterMgr.body.data.managerRatings).toEqual([]);
    expect(empAfterMgr.body.data.managerComment).toBeNull();

    // HR Manager cannot calibrate their own appraisal (verify self-protection)
    const hrOwnList = await hr.get(`/performance/appraisals?cycleId=${ids.cycleMain}&employeeId=${ids.empHr}`);
    const hrOwnId = hrOwnList.body.data[0].id as string;
    expect(
      (await hr.put(`/performance/appraisals/${hrOwnId}/manager`, { version: 1, ratings: [] })).status,
    ).toBe(403);

    // Calibrate emp1: overriding manager score without a note fails
    const calNoNote = await hr.post(`/performance/appraisals/${aprId}/calibrate`, {
      version: mgrSub.body.data.version,
      score: '4.50',
    });
    expect(calNoNote.status).toBe(422);
    expect(calNoNote.body.error.code).toBe('CALIBRATION_NOTE_REQUIRED');

    // Out-of-scale calibrated score fails
    const calBad = await hr.post(`/performance/appraisals/${aprId}/calibrate`, {
      version: mgrSub.body.data.version,
      score: '6.00',
      note: 'Too high',
    });
    expect(calBad.status).toBe(422);
    expect(calBad.body.error.code).toBe('SCORE_OUT_OF_RANGE');

    // Valid calibration override with note
    const calOk = await hr.post(`/performance/appraisals/${aprId}/calibrate`, {
      version: mgrSub.body.data.version,
      score: '4.55',
      note: 'Peer calibration adjustment for high impact launch',
    });
    expect(calOk.status).toBe(200);
    expect(calOk.body.data.status).toBe('calibrated');
    expect(calOk.body.data.calibratedScore).toBe('4.55');

    // Employee STILL cannot see calibrated score, calibration note, or calibration note in history!
    const empAfterCal = await emp1.get(`/performance/appraisals/${aprId}`);
    expect(empAfterCal.body.data.calibratedScore).toBeNull();
    expect(empAfterCal.body.data.calibrationNote).toBeNull();
    const empHistCal = await emp1.get(`/performance/appraisals/${aprId}/history`);
    expect(empHistCal.status).toBe(200);
    const calHistRow = (empHistCal.body.data as { toStatus: string; note: string | null }[]).find((h) => h.toStatus === 'calibrated');
    expect(calHistRow?.note).toBeNull();

    // Finalize -> nearestLevel(4.55, 1..5) = 5 ('Outstanding'), notifies employee & publishes outbox event
    const fin = await hr.post(`/performance/appraisals/${aprId}/finalize`, {
      version: calOk.body.data.version,
      summary: 'Outstanding engineering leadership this year.',
    });
    expect(fin.status).toBe(200);
    expect(fin.body.data.status).toBe('finalized');
    expect(fin.body.data.finalScore).toBe('4.55');
    expect(fin.body.data.finalRatingValue).toBe(5);
    expect(fin.body.data.finalRatingLabel).toBe('Outstanding');

    // Verify notification & outbox event
    const empNotifs = await emp1.get('/notifications');
    expect(
      (empNotifs.body.data as { type: string }[]).some((n) => n.type === 'performance.appraisal_finalized'),
    ).toBe(true);
    const outbox = await owner.outboxEvent.findFirst({
      where: { companyId: A, type: 'performance.appraisal_finalized' },
    });
    expect(outbox).not.toBeNull();
    expect((outbox!.payload as { appraisalId: string; finalRatingValue: number }).appraisalId).toBe(aprId);
    expect((outbox!.payload as { finalRatingValue: number }).finalRatingValue).toBe(5);

    // Employee NOW sees everything
    const empAfterFin = await emp1.get(`/performance/appraisals/${aprId}`);
    expect(empAfterFin.body.data.visibility).toEqual({ self: true, manager: true, outcome: true });
    expect(empAfterFin.body.data.managerScore).toBe('4.16');
    expect(empAfterFin.body.data.calibratedScore).toBe('4.55');
    expect(empAfterFin.body.data.finalScore).toBe('4.55');
    expect(empAfterFin.body.data.finalRatingLabel).toBe('Outstanding');
    expect(empAfterFin.body.data.managerRatings).toHaveLength(4);

    // DB trigger prevents mutating a finalized appraisal's scores even as table owner
    await expect(
      owner.$executeRaw`UPDATE performance_appraisals SET final_score = 1.00 WHERE id = ${aprId}::uuid`,
    ).rejects.toThrow(/finalised appraisal cannot be changed/);

    // DB trigger & grants prevent editing append-only history
    const histRow = await owner.perfAppraisalHistory.findFirstOrThrow({ where: { appraisalId: aprId } });
    await expect(
      owner.$executeRaw`UPDATE performance_appraisal_history SET note = 'tampered' WHERE id = ${histRow.id}::uuid`,
    ).rejects.toThrow(/append-only/);
    await expect(
      app.get(PrismaService).withTenant({ companyId: A }, (tx) =>
        tx.$executeRaw`DELETE FROM performance_appraisal_history WHERE id = ${histRow.id}::uuid`,
      ),
    ).rejects.toThrow();

    // Only the employee may acknowledge
    expect((await mgr.post(`/performance/appraisals/${aprId}/acknowledge`, { version: fin.body.data.version })).status).toBe(403);
    const ack = await emp1.post(`/performance/appraisals/${aprId}/acknowledge`, {
      version: fin.body.data.version,
      comment: 'Thank you for the feedback!',
    });
    expect(ack.status).toBe(200);
    expect(ack.body.data.status).toBe('acknowledged');
    expect(ack.body.data.ackComment).toBe('Thank you for the feedback!');

    // Verify complete 6-step append-only history
    const fullHist = await emp1.get(`/performance/appraisals/${aprId}/history`);
    expect((fullHist.body.data as { toStatus: string }[]).map((h) => h.toStatus)).toEqual([
      'draft',
      'self_submitted',
      'manager_submitted',
      'calibrated',
      'finalized',
      'acknowledged',
    ]);
  });
});

describe('5. 360 Feedback and strict anonymity protection', () => {
  it('enforces self-review ban, reviewer-only submission, anonymous response threshold, and identity stripping', async () => {
    const emp1 = await as('emp1');
    const hr = await as('hrmgr');
    const peer1 = await as('peer1');
    const peer2 = await as('peer2');
    const peer3 = await as('peer3');

    // Cannot request feedback from self
    const selfReq = await emp1.post('/performance/feedback/requests', {
      cycleId: ids.cycleMain,
      reviewerEmployeeIds: [ids.emp1],
      anonymous: true,
    });
    expect(selfReq.status).toBe(422);
    expect(selfReq.body.error.code).toBe('SELF_FEEDBACK_NOT_ALLOWED');

    // Request anonymous 360 feedback from 3 peers (default threshold = 3)
    const anonReq = await emp1.post('/performance/feedback/requests', {
      cycleId: ids.cycleMain,
      reviewerEmployeeIds: [ids.empPeer1, ids.empPeer2, ids.empPeer3],
      anonymous: true,
    });
    expect(anonReq.status).toBe(201);
    expect(anonReq.body.data).toHaveLength(3);

    // Duplicate request fails
    expect(
      (
        await emp1.post('/performance/feedback/requests', {
          cycleId: ids.cycleMain,
          reviewerEmployeeIds: [ids.empPeer1],
          anonymous: true,
        })
      ).status,
    ).toBe(409);

    // Reviewers receive notification and see request in /feedback/assigned
    const p1Notifs = await peer1.get('/notifications');
    expect((p1Notifs.body.data as { type: string }[]).some((n) => n.type === 'performance.feedback_requested')).toBe(true);

    const p1Assigned = await peer1.get('/performance/feedback/assigned');
    const p2Assigned = await peer2.get('/performance/feedback/assigned');
    const p3Assigned = await peer3.get('/performance/feedback/assigned');
    const f1Id = p1Assigned.body.data[0].id as string;
    const f2Id = p2Assigned.body.data[0].id as string;
    const f3Id = p3Assigned.body.data[0].id as string;

    // Non-reviewer cannot submit someone else's feedback request
    expect((await peer2.post(`/performance/feedback/${f1Id}/submit`, { rating: 5, strengths: 'Hijack' })).status).toBe(403);

    // Direct lookup by ID of an anonymous feedback row is blocked for subject and HR
    expect((await emp1.get(`/performance/feedback/${f1Id}`)).status).toBe(404);
    expect((await hr.get(`/performance/feedback/${f1Id}`)).status).toBe(404);

    // 1st and 2nd submissions stay completely hidden (below anonymousMinResponses = 3)
    expect((await peer1.post(`/performance/feedback/${f1Id}/submit`, { rating: 5, strengths: 'Alpha mentor' })).status).toBe(200);
    expect((await peer2.post(`/performance/feedback/${f2Id}/submit`, { rating: 4, strengths: 'Beta communicator' })).status).toBe(200);

    const belowEmp = await emp1.get(`/performance/feedback?cycleId=${ids.cycleMain}&subjectEmployeeId=${ids.emp1}`);
    expect(belowEmp.body.data).toHaveLength(0);
    const belowHr = await hr.get(`/performance/feedback?cycleId=${ids.cycleMain}&subjectEmployeeId=${ids.emp1}`);
    expect(belowHr.body.data).toHaveLength(0);

    // 3rd submission meets threshold -> all 3 appear with zero identifying fields and deterministic anonymousOrderKey order
    expect((await peer3.post(`/performance/feedback/${f3Id}/submit`, { rating: 5, strengths: 'Gamma architect' })).status).toBe(200);

    const visible = await emp1.get(`/performance/feedback?cycleId=${ids.cycleMain}&subjectEmployeeId=${ids.emp1}`);
    expect(visible.status).toBe(200);
    const items = visible.body.data as {
      id: string | null;
      reviewer: unknown;
      respondedAt: unknown;
      createdAt: unknown;
      isAnonymous: boolean;
      rating: number;
      strengths: string;
    }[];
    expect(items).toHaveLength(3);
    for (const item of items) {
      expect(item.isAnonymous).toBe(true);
      expect(item.id).toBeNull();
      expect(item.reviewer).toBeNull();
      expect(item.respondedAt).toBeNull();
      expect(item.createdAt).toBeNull();
    }

    // Verify exact deterministic anonymousOrderKey sort order
    const salt = `${ids.cycleMain}:${ids.emp1}`;
    const expectedOrder = [
      { rating: 5, strengths: 'Alpha mentor' },
      { rating: 4, strengths: 'Beta communicator' },
      { rating: 5, strengths: 'Gamma architect' },
    ]
      .sort((a, b) =>
        anonymousOrderKey(`${a.rating}|${a.strengths}|`, salt).localeCompare(
          anonymousOrderKey(`${b.rating}|${b.strengths}|`, salt),
        ),
      )
      .map((x) => x.strengths);
    expect(items.map((x) => x.strengths)).toEqual(expectedOrder);

    // Named feedback + decline flow (for emp2)
    const namedReq = await hr.post('/performance/feedback/requests', {
      cycleId: ids.cycleMain,
      subjectEmployeeId: ids.emp2,
      reviewerEmployeeIds: [ids.empPeer1, ids.empPeer2],
      anonymous: false,
    });
    expect(namedReq.status).toBe(201);
    const namedId1 = namedReq.body.data[0].id as string;
    const namedId2 = namedReq.body.data[1].id as string;

    expect((await peer1.post(`/performance/feedback/${namedId1}/submit`, { rating: 4, strengths: 'Great partner' })).status).toBe(200);
    expect((await peer2.post(`/performance/feedback/${namedId2}/decline`)).status).toBe(200);
    expect((await peer2.post(`/performance/feedback/${namedId2}/submit`, { rating: 3 })).status).toBe(409);

    const namedView = await hr.get(`/performance/feedback/${namedId1}`);
    expect(namedView.status).toBe(200);
    expect(namedView.body.data.reviewer.id).toBe(ids.empPeer1);
  });
});

describe('6. Training records and certificate documents', () => {
  it('supports HR and self-reported training records, date/status rules, and DocumentPolicyRegistry attachments', async () => {
    const hr = await as('hrmgr');
    const emp1 = await as('emp1');
    const peer1 = await as('peer1');

    // Completed without endDate fails
    const bad = await hr.post('/training', {
      employeeId: ids.emp1,
      course: 'Security Fundamentals',
      startDate: addDays(todayIso, -5),
      status: 'completed',
    });
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe('END_DATE_REQUIRED');

    // endDate < startDate fails
    expect(
      (
        await hr.post('/training', {
          employeeId: ids.emp1,
          course: 'Bad Dates',
          startDate: addDays(todayIso, -1),
          endDate: addDays(todayIso, -5),
        })
      ).status,
    ).toBe(400);

    // HR creates training record (source = hr)
    const hrTrn = await hr.post('/training', {
      employeeId: ids.emp1,
      course: 'ISO 27001 Awareness',
      provider: 'Internal Academy',
      startDate: addDays(todayIso, -10),
      endDate: addDays(todayIso, -8),
      status: 'completed',
      hours: 8.5,
    });
    expect(hrTrn.status).toBe(201);
    expect(hrTrn.body.data.recordNo).toMatch(/^TRN-\d{5}$/);
    expect(hrTrn.body.data.source).toBe('hr');
    expect(hrTrn.body.data.hours).toBe('8.50');
    ids.trnHr = hrTrn.body.data.id;

    // Employee can view own HR record, cannot edit it; peer cannot see it
    expect((await emp1.get(`/training/${ids.trnHr}`)).status).toBe(200);
    expect((await emp1.patch(`/training/${ids.trnHr}`, { version: 1, course: 'Edited' })).status).toBe(403);
    expect((await peer1.get(`/training/${ids.trnHr}`)).status).toBe(404);

    // Employee self-reports training (source = self) and updates it
    const selfTrn = await emp1.post('/training', {
      course: 'TypeScript Advanced Patterns',
      provider: 'Online',
      startDate: addDays(todayIso, -3),
      status: 'in_progress',
      hours: 12,
    });
    expect(selfTrn.status).toBe(201);
    expect(selfTrn.body.data.source).toBe('self');

    const selfUp = await emp1.patch(`/training/${selfTrn.body.data.id}`, {
      version: 1,
      status: 'completed',
      endDate: todayIso,
    });
    expect(selfUp.status).toBe(200);
    expect(selfUp.body.data.status).toBe('completed');
    expect((await emp1.patch(`/training/${selfTrn.body.data.id}`, { version: 1, notes: 'stale' })).status).toBe(409);

    // Attach PDF certificate via /documents using training_record policy
    const upDoc = await hr.upload(PDF, 'iso27001-cert.pdf', { ownerType: 'training_record', ownerId: ids.trnHr! });
    expect(upDoc.status).toBe(201);
    expect(upDoc.body.data.ownerType).toBe('training_record');

    // Employee without training.manage cannot upload certificate
    const empUp = await emp1.upload(PDF, 'denied.pdf', { ownerType: 'training_record', ownerId: ids.trnHr! });
    expect(empUp.status).toBe(403);

    // Unknown training_record id rejected with 404
    const ghostUp = await hr.upload(PDF, 'ghost.pdf', {
      ownerType: 'training_record',
      ownerId: '00000000-0000-0000-0000-000000000099',
    });
    expect(ghostUp.status).toBe(404);
  });
});

describe('7. Cycle report, branch scoping, cross-company isolation, and audit chain', () => {
  it('computes accurate cycle report, enforces branch scoping, isolates tenants, and keeps a valid audit chain', async () => {
    const hr = await as('hrmgr');
    const hrBranch = await as('hrbranch'); // scoped to branchB1 (contains emp2 only)
    const adminB = await as('adminb');

    // Full company cycle report
    const rep = await hr.get(`/performance/reports/cycle?cycleId=${ids.cycleMain}`);
    expect(rep.status).toBe(200);
    expect(rep.body.data.total).toBe(7);
    expect(rep.body.data.finalizedCount).toBe(1);
    expect(rep.body.data.acknowledgedCount).toBe(1);
    expect(rep.body.data.averageFinalScore).toBe('4.55');
    expect(rep.body.data.completionRate).toBe('14.29');
    const level5 = (rep.body.data.ratingDistribution as { value: number; count: number }[]).find((d) => d.value === 5);
    expect(level5?.count).toBe(1);

    // Branch-scoped HR sees only branchB1 (1 employee: emp2, still in draft)
    const repB1 = await hrBranch.get(`/performance/reports/cycle?cycleId=${ids.cycleMain}`);
    expect(repB1.status).toBe(200);
    expect(repB1.body.data.total).toBe(1);
    expect(repB1.body.data.finalizedCount).toBe(0);

    // Branch-scoped HR cannot view HO employee's appraisal, goal, or training
    expect((await hrBranch.get(`/performance/appraisals/${ids.aprEmp1}`)).status).toBe(404);
    expect((await hrBranch.get(`/performance/goals/${ids.goal1}`)).status).toBe(404);
    expect((await hrBranch.get(`/training/${ids.trnHr}`)).status).toBe(404);
    // But CAN view branchB1 employee's goal
    expect((await hrBranch.get(`/performance/goals/${ids.goalEmp2}`)).status).toBe(200);

    // Cross-company isolation: Company B sees nothing from Company A
    expect((await adminB.get(`/performance/competencies/${ids.comp1}`)).status).toBe(404);
    expect((await adminB.get(`/performance/kpis/${ids.kpi1}`)).status).toBe(404);
    expect((await adminB.get(`/performance/cycles/${ids.cycleMain}`)).status).toBe(404);
    expect((await adminB.get(`/performance/goals/${ids.goal1}`)).status).toBe(404);
    expect((await adminB.get(`/performance/appraisals/${ids.aprEmp1}`)).status).toBe(404);
    expect((await adminB.get(`/training/${ids.trnHr}`)).status).toBe(404);
    expect((await adminB.get(`/performance/reports/cycle?cycleId=${ids.cycleMain}`)).status).toBe(404);
    expect((await adminB.get('/performance/cycles')).body.data).toEqual([]);
    expect((await adminB.get('/training')).body.data).toEqual([]);

    // Verify cryptographic audit log chain integrity for Company A
    const chain = await app.get(AuditService).verifyChain(A);
    expect(chain.ok).toBe(true);
  });
});
