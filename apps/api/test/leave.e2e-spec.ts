import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createOwnerClient } from '../src/database/owner-client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { AuditService } from '../src/modules/audit/audit.service';
import { PasswordService } from '../src/modules/auth/password.service';
import { OutboxDispatcher } from '../src/modules/outbox/outbox.dispatcher';
import { seedPermissionsAndRoles } from '../src/modules/rbac/seed';
import { asOwner } from './trigger-tools';

const PASSWORD = 'Correct-Horse-Battery-9';
const owner = createOwnerClient();
const passwords = new PasswordService();
const email = (n: string) => `${n}@leave.invalid`;

// ----------------------------------------------------------------------------- dates relative to "today"
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => iso(new Date(new Date(`${s}T00:00:00Z`).getTime() + n * 86_400_000));
const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const currentYear = Number(todayIso.slice(0, 4));
const nextMonday = (from: string) => { let d = from; while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 1) d = addDays(d, 1); return d; };
let base = nextMonday(addDays(todayIso, 10));
if (Number(addDays(base, 70).slice(0, 4)) !== Number(base.slice(0, 4))) base = nextMonday(`${Number(base.slice(0, 4)) + 1}-01-12`); // keep ten weeks inside one calendar year
const baseYear = Number(base.slice(0, 4));
/** Monday of week n (n = 0..9). A week is Mon..Fri = 5 working days. */
const wk = (n: number) => addDays(base, 7 * n);
const fri = (n: number) => addDays(wk(n), 4);
let lastWeekday = addDays(todayIso, -1);
while ([0, 6].includes(new Date(`${lastWeekday}T00:00:00Z`).getUTCDay())) lastWeekday = addDays(lastWeekday, -1);
const prevWeekday = (() => { let d = addDays(lastWeekday, -1); while ([0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay())) d = addDays(d, -1); return d; })();
const pastYear = Number(lastWeekday.slice(0, 4));
const planningYears = [...new Set([baseYear, pastYear, Number(prevWeekday.slice(0, 4))])];

let app: INestApplication;
let dispatcher: OutboxDispatcher;
let A: string;
let B: string;
let roles: Map<string, string>;
const ids: Record<string, string> = {};
let seqN = 0;

async function cleanup() {
  const users = await owner.user.findMany({ where: { email: { endsWith: '@leave.invalid' } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const cids = (await owner.company.findMany({ where: { name: { startsWith: 'LeaveTest' } }, select: { id: true } })).map((c) => c.id);
  await owner.outboxEvent.deleteMany({ where: { companyId: { in: cids } } });
  await asOwner('leave_ledger', () => owner.leaveLedger.deleteMany({ where: { companyId: { in: cids } } }));
  await owner.leaveRequest.deleteMany({ where: { companyId: { in: cids } } });
  await owner.holiday.deleteMany({ where: { companyId: { in: cids } } });
  await owner.leaveType.deleteMany({ where: { companyId: { in: cids } } });
  await owner.setting.deleteMany({ where: { companyId: { in: cids } } });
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

async function mkUser(name: string, role: string, company = A) {
  const u = await owner.user.create({ data: { email: email(name), fullName: name, passwordHash: await passwords.hash(PASSWORD) } });
  await owner.userRoleAssignment.create({ data: { userId: u.id, roleId: roles.get(role)!, companyId: company } });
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

const drain = async () => { for (let i = 0; i < 5; i++) if ((await dispatcher.processPending(50)).done === 0) break; };

async function newEmployee(over: Record<string, unknown> = {}) {
  const n = ++seqN;
  const res = await (await as('hrmgr')).post('/employees', {
    firstName: 'Leave', lastName: `Tester${n}`, dateOfBirth: '1990-05-17', employmentType: 'permanent', hireDate: '2024-01-15',
    departmentId: ids.dept, designationId: ids.desig, branchId: ids.branch, ...over,
  });
  expect(res.status).toBe(201);
  return res.body.data as { id: string; version: number };
}

const balanceOf = async (who: string, code = 'ANN', year = baseYear) => {
  const r = await (await as(who)).get(`/leave/balances?year=${year}`);
  return r.body.data.balances.find((b: { code: string }) => b.code === code) as { entitled: string; used: string; pending: string; balance: string | null; available: string | null };
};
const ledgerSum = async (employeeId: string, code = 'ANN', year = baseYear) => {
  const t = await owner.leaveType.findFirstOrThrow({ where: { companyId: A, code } });
  return Number((await owner.leaveLedger.aggregate({ where: { employeeId, leaveTypeId: t.id, year }, _sum: { days: true } }))._sum.days ?? 0);
};

beforeAll(async () => {
  await cleanup();
  roles = await seedPermissionsAndRoles(owner);
  A = (await owner.company.create({ data: { name: 'LeaveTest A', timezone: 'Asia/Colombo' } })).id;
  B = (await owner.company.create({ data: { name: 'LeaveTest B', timezone: 'Asia/Colombo' } })).id;
  ids.branch = (await owner.branch.create({ data: { companyId: A, code: 'HO', name: 'Head Office' } })).id;
  ids.dept = (await owner.department.create({ data: { companyId: A, code: 'OPS', name: 'Operations' } })).id;
  ids.desig = (await owner.designation.create({ data: { companyId: A, code: 'STAFF', name: 'Staff' } })).id;
  await mkUser('admin', 'Company Admin');
  await mkUser('hrmgr', 'HR Manager');
  await mkUser('officer', 'HR Officer'); // leave.view + leave.manage, but not leave.apply
  for (const n of ['mgr', 'emp', 'emp2', 'emp3', 'orphan', 'leaver']) await mkUser(n, 'Employee');
  await mkUser('outsider', 'Company Admin', B);

  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  configureApp(app, ['http://localhost:3000']);
  await app.init();
  dispatcher = app.get(OutboxDispatcher);

  // leave types first, so the employee.created event has something to grant
  const hr = await as('hrmgr');
  const types: [string, object][] = [
    ['ANN', { code: 'ANN', name: 'Annual', annualDays: 14, carryForwardMax: 5, accrualMethod: 'upfront' }],
    ['SICK', { code: 'SICK', name: 'Medical', annualDays: 7, requiresApproval: false }],
    ['UNP', { code: 'UNP', name: 'Unpaid', isPaid: false, annualDays: 0 }],
    ['NOH', { code: 'NOH', name: 'Whole days only', annualDays: 5, allowHalfDay: false }],
    ['SHORT', { code: 'SHORT', name: 'Short break', annualDays: 10, maxConsecutiveDays: 2 }],
    ['MON', { code: 'MON', name: 'Monthly accrued', annualDays: 12, accrualMethod: 'monthly' }],
  ];
  for (const [code, body] of types) { const r = await hr.post('/leave-types', body); expect(r.status).toBe(201); ids[`type_${code}`] = r.body.data.id; }

  // the approval flow: line manager decides
  const def = await (await as('admin')).post('/workflows/definitions', { entityType: 'leave_request', name: 'Leave approval', steps: [{ name: 'Line manager', approverType: 'manager' }] });
  expect(def.status).toBe(201);

  const mgr = await newEmployee({ firstName: 'Boss', userId: ids.mgr });
  ids.empMgr = mgr.id;
  for (const n of ['emp', 'emp2', 'emp3']) ids[`e_${n}`] = (await newEmployee({ userId: ids[n], managerId: mgr.id })).id;
  ids.e_orphan = (await newEmployee({ userId: ids.orphan })).id; // no manager
  ids.e_leaver = (await newEmployee({ userId: ids.leaver, managerId: mgr.id })).id;
  ids.e_midyear = (await newEmployee({ hireDate: `${currentYear}-07-10`, managerId: mgr.id })).id;
  await drain(); // deliver employee.created events -> entitlements
  for (const y of planningYears) expect((await hr.post('/leave/entitlements/accrue', { year: y })).status).toBe(200); // ensure the planning years are covered
});

afterAll(async () => {
  await cleanup();
  await app.close();
  await owner.$disconnect();
});

const apply = (who: string, body: object) => as(who).then((c) => c.post('/leave/requests', { leaveTypeId: ids.type_ANN, ...body }));
const decide = async (who: string, instanceId: string, decision: 'approve' | 'reject', comment?: string) => (await as(who)).post(`/workflows/instances/${instanceId}/act`, { decision, comment });

// ===================================================================== configuration
describe('leave types and holidays', () => {
  it('validates and protects leave type management', async () => {
    const hr = await as('hrmgr');
    expect((await hr.post('/leave-types', { code: 'bad code', name: 'x' })).status).toBe(400);
    expect((await hr.post('/leave-types', { code: 'NEG', name: 'Negative', annualDays: -1 })).status).toBe(400);
    expect((await hr.post('/leave-types', { code: 'ODD', name: 'Odd', accrualMethod: 'daily' })).status).toBe(400);
    expect((await hr.post('/leave-types', { code: 'ANN', name: 'Dup' })).status).toBe(409);
    expect((await (await as('emp')).post('/leave-types', { code: 'EMP', name: 'Employee made' })).status).toBe(403);

    const t = (await hr.post('/leave-types', { code: 'TMP', name: 'Temporary', annualDays: 3 })).body.data;
    expect(t).toMatchObject({ annualDays: '3.00', accrualMethod: 'upfront', requiresApproval: true, version: 1 });
    expect((await hr.patch(`/leave-types/${t.id}`, { version: 1, annualDays: 4, isActive: false })).body.data).toMatchObject({ annualDays: '4.00', isActive: false, version: 2 });
    expect((await hr.patch(`/leave-types/${t.id}`, { version: 1, name: 'stale' })).body.error.code).toBe('VERSION_MISMATCH');

    const seen = (await (await as('emp')).get('/leave-types?includeInactive=true')).body.data.map((x: { code: string }) => x.code);
    expect(seen).toContain('ANN');
    expect(seen).not.toContain('TMP'); // employees never see inactive types, even if they ask
    expect((await hr.get('/leave-types?includeInactive=true')).body.data.map((x: { code: string }) => x.code)).toContain('TMP');
  });

  it('manages the holiday calendar', async () => {
    const hr = await as('hrmgr');
    const h = await hr.post('/holidays', { date: `${baseYear}-12-25`, name: 'Christmas Day' });
    expect(h.status).toBe(201);
    expect((await hr.post('/holidays', { date: `${baseYear}-12-25`, name: 'Again' })).status).toBe(409);
    expect((await hr.post('/holidays', { date: `${baseYear}-02-30`, name: 'Impossible' })).status).toBe(400);
    expect((await hr.post('/holidays', { date: '25/12/2026', name: 'Wrong format' })).status).toBe(400);
    expect((await (await as('emp')).post('/holidays', { date: `${baseYear}-12-26`, name: 'x' })).status).toBe(403);
    expect((await (await as('emp')).get(`/holidays?year=${baseYear}`)).body.data.map((x: { date: string }) => x.date)).toContain(`${baseYear}-12-25`);
    expect((await hr.del(`/holidays/${h.body.data.id}`)).status).toBe(200);
    expect((await hr.del(`/holidays/${h.body.data.id}`)).status).toBe(404);
  });
});

// ===================================================================== entitlements
describe('entitlements', () => {
  it('are granted automatically when an employee is created (outbox event), pro-rated for mid-year joiners', async () => {
    const full = await balanceOf('emp', 'ANN', currentYear);
    expect(full).toMatchObject({ entitled: '14.00', used: '0.00', balance: '14.00' });
    const midyear = await owner.leaveLedger.aggregate({ where: { employeeId: ids.e_midyear, year: currentYear, entryType: 'accrual', leaveType: { code: 'ANN' } }, _sum: { days: true } });
    expect(midyear._sum.days!.toFixed(2)).toBe('7.00'); // joined 10 July: six of twelve months
    expect((await owner.outboxEvent.count({ where: { companyId: A, type: 'employee.created', status: 'done' } }))).toBeGreaterThan(5);
  });

  it('accrue repeatedly without ever double-granting', async () => {
    const hr = await as('hrmgr');
    const before = await owner.leaveLedger.count({ where: { companyId: A, entryType: 'accrual' } });
    const again = await hr.post('/leave/entitlements/accrue', { year: baseYear });
    expect(again.body.data.entries).toBe(0);
    await dispatcher.processPending(); // replaying events changes nothing either
    expect(await owner.leaveLedger.count({ where: { companyId: A, entryType: 'accrual' } })).toBe(before);
  });

  it('accrue monthly types gradually and never beyond the annual total', async () => {
    const mon = await balanceOf('emp', 'MON', currentYear);
    expect(Number(mon.entitled)).toBeGreaterThan(0);
    expect(Number(mon.entitled)).toBeLessThanOrEqual(12);
    const next = await balanceOf('emp', 'MON', baseYear + 1);
    expect(next.entitled).toBe('0.00'); // a future year has not started accruing
  });

  it('do not apply to unlimited leave (e.g. unpaid)', async () => {
    const unp = await balanceOf('emp', 'UNP');
    expect(unp).toMatchObject({ balance: null, available: null });
  });
});

// ================================================================= apply and approve
describe('applying for leave and manager approval', () => {
  it('routes to the line manager, then deducts the balance when approved', async () => {
    const res = await apply('emp', { startDate: wk(0), endDate: addDays(wk(0), 1), reason: 'Family visit' });
    expect(res.status).toBe(201);
    const r = res.body.data;
    expect(r).toMatchObject({ status: 'pending', days: '2.00', reason: 'Family visit' });
    expect(r.requestNo).toMatch(/^LV-\d{5}$/);
    expect(r.workflowInstanceId).toBeTruthy();
    expect(await balanceOf('emp')).toMatchObject({ pending: '2.00', balance: '14.00', available: '12.00' }); // pending is held back, not yet used

    const mgr = await as('mgr');
    expect((await mgr.get('/workflows/inbox')).body.data.map((i: { id: string }) => i.id)).toContain(r.workflowInstanceId);
    expect((await (await as('emp')).get('/workflows/inbox')).body.data).toEqual([]);
    expect((await decide('emp', r.workflowInstanceId, 'approve')).status).toBe(403); // cannot approve own leave
    expect((await decide('emp2', r.workflowInstanceId, 'approve')).status).toBe(403); // not the manager

    expect((await decide('mgr', r.workflowInstanceId, 'approve', 'Enjoy')).status).toBe(200);
    expect((await (await as('emp')).get(`/leave/requests/${r.id}`)).body.data.status).toBe('approved');
    expect(await balanceOf('emp')).toMatchObject({ used: '2.00', pending: '0.00', balance: '12.00', available: '12.00' });
    const row = await owner.leaveLedger.findFirstOrThrow({ where: { leaveRequestId: r.id } });
    expect([row.entryType, row.days.toFixed(2)]).toEqual(['usage', '-2.00']);
    expect(await owner.outboxEvent.count({ where: { companyId: A, type: 'leave.approved' } })).toBeGreaterThan(0);
    expect((await owner.notification.findFirstOrThrow({ where: { userId: ids.emp, type: 'workflow.approved' } })).title).toContain(r.requestNo);
  });

  it('shows approved leave on the team calendar, to people who may see it', async () => {
    const cal = await (await as('hrmgr')).get(`/leave/calendar?from=${wk(0)}&to=${fri(0)}`);
    expect(cal.status).toBe(200);
    expect(cal.body.data.some((c: { employee: { id: string }; days: string }) => c.employee.id === ids.e_emp && c.days === '2.00')).toBe(true);
    expect((await (await as('emp')).get(`/leave/calendar?from=${wk(0)}&to=${fri(0)}`)).status).toBe(403);
    expect((await (await as('hrmgr')).get(`/leave/calendar?from=${wk(0)}&to=${addDays(wk(0), 400)}`)).body.error.code).toBe('RANGE_TOO_LARGE');
  });

  it('rejects with a reason, leaves the balance untouched, and frees the dates', async () => {
    const r = (await apply('emp2', { startDate: wk(1), endDate: fri(1) })).body.data;
    expect(r.days).toBe('5.00');
    expect((await decide('mgr', r.workflowInstanceId, 'reject')).status).toBe(400); // a reason is mandatory
    expect((await decide('mgr', r.workflowInstanceId, 'reject', 'Project deadline')).status).toBe(200);
    expect((await (await as('emp2')).get(`/leave/requests/${r.id}`)).body.data.status).toBe('rejected');
    expect(await balanceOf('emp2')).toMatchObject({ used: '0.00', pending: '0.00', balance: '14.00' });
    expect((await apply('emp2', { startDate: wk(1), endDate: fri(1) })).status).toBe(201); // the same dates can be requested again
  });

  it('counts only working days: weekends and holidays are free, and the weekend is configurable', async () => {
    const hr = await as('hrmgr');
    const holiday = addDays(wk(2), 2); // Wednesday
    const h = await hr.post('/holidays', { date: holiday, name: 'Poya' });
    const over = await apply('emp3', { startDate: wk(2), endDate: addDays(wk(2), 6) }); // Mon..Sun
    expect(over.body.data.days).toBe('4.00'); // 5 weekdays minus the Wednesday holiday
    await (await as('emp3')).post(`/leave/requests/${over.body.data.id}/cancel`, {});
    await hr.del(`/holidays/${h.body.data.id}`);

    expect((await apply('emp3', { startDate: addDays(wk(2), 5), endDate: addDays(wk(2), 6) })).body.error.code).toBe('NO_WORKING_DAYS'); // a pure weekend

    // a Friday-Saturday weekend: Mon..Sun then has five working days (Mon-Thu + Sun)
    const admin = await as('admin');
    expect((await admin.put('/settings/leave.weekendDays', { value: ['friday', 'saturday'] })).status).toBe(200);
    expect((await admin.put('/settings/leave.weekendDays', { value: ['friday', 'friday'] })).status).toBe(400); // duplicates rejected
    expect((await admin.put('/settings/leave.weekendDays', { value: ['monday', 'tuesday', 'wednesday', 'thursday'] })).status).toBe(400); // at most three
    const custom = await apply('emp3', { startDate: wk(5), endDate: addDays(wk(5), 6) });
    expect(custom.body.data.days).toBe('5.00');
    await (await as('emp3')).post(`/leave/requests/${custom.body.data.id}/cancel`, {});
    expect((await admin.del('/settings/leave.weekendDays')).status).toBe(200); // back to Saturday-Sunday
  });

  it('supports half days only where allowed and for single days', async () => {
    const half = await apply('emp3', { startDate: wk(3), endDate: wk(3), halfDay: 'morning' });
    expect(half.status).toBe(201);
    expect(half.body.data).toMatchObject({ days: '0.50', halfDay: 'morning' });
    expect((await apply('emp3', { startDate: wk(3), endDate: wk(3) })).body.error.code).toBe('OVERLAP'); // a full day on top of the half day
    expect((await apply('emp3', { startDate: addDays(wk(3), 1), endDate: addDays(wk(3), 2), halfDay: 'morning' })).body.error.code).toBe('HALF_DAY_RANGE');
    expect((await apply('emp3', { leaveTypeId: ids.type_NOH, startDate: addDays(wk(3), 1), endDate: addDays(wk(3), 1), halfDay: 'afternoon' })).body.error.code).toBe('HALF_DAY_NOT_ALLOWED');
    expect((await apply('emp3', { startDate: addDays(wk(3), 1), endDate: addDays(wk(3), 1), halfDay: 'evening' })).status).toBe(400);
  });

  it('enforces type limits and basic date rules', async () => {
    expect((await apply('emp', { leaveTypeId: ids.type_SHORT, startDate: wk(4), endDate: addDays(wk(4), 2) })).body.error.code).toBe('TOO_LONG'); // 3 days > 2
    expect((await apply('emp', { startDate: fri(4), endDate: wk(4) })).body.error.code).toBe('INVALID_RANGE');
    expect((await apply('emp', { startDate: '2030-02-30', endDate: '2030-03-01' })).status).toBe(400);
    expect((await apply('emp', { startDate: `${baseYear}-12-29`, endDate: `${baseYear + 1}-01-02` })).body.error.code).toBe('SPANS_YEARS');
    expect((await apply('emp', { leaveTypeId: '00000000-0000-7000-8000-000000000000', startDate: wk(4), endDate: wk(4) })).body.error.code).toBe('LEAVE_TYPE_NOT_FOUND');
    expect((await apply('emp', { startDate: wk(4), endDate: wk(4), employeeId: ids.e_emp2 })).status).toBe(403); // employees cannot file for others
    expect((await apply('emp', { startDate: wk(4), endDate: wk(4), unknown: 1 })).status).toBe(400);
    expect((await apply('emp', { startDate: lastWeekday, endDate: lastWeekday })).body.error.code).toBe('PAST_DATE'); // employees cannot backdate
    const early = await newEmployee({ hireDate: addDays(wk(5), 3), userId: undefined });
    expect((await (await as('hrmgr')).post('/leave/requests', { leaveTypeId: ids.type_ANN, employeeId: early.id, startDate: wk(5), endDate: wk(5) })).body.error.code).toBe('BEFORE_HIRE');
  });
});

// ================================================================== balances and races
describe('balances', () => {
  it('stop requests that exceed what is available, counting pending requests too', async () => {
    const big = await apply('emp3', { startDate: wk(6), endDate: fri(7) }); // 10 days of 14 (minus the 0.5 already used above)
    expect(big.status).toBe(201);
    const avail = Number((await balanceOf('emp3')).available);
    const tooMany = await apply('emp3', { startDate: wk(8), endDate: fri(9) }); // another 10
    expect(tooMany.status).toBe(422);
    expect(tooMany.body.error.code).toBe('INSUFFICIENT_BALANCE');
    expect(tooMany.body.message).toContain(avail.toFixed(2));
  });

  it('cannot be oversubscribed by simultaneous requests', async () => {
    const [a, b] = await Promise.all([
      apply('emp2', { startDate: wk(6), endDate: fri(6) }),
      apply('emp2', { startDate: wk(8), endDate: fri(8) }),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([201, 422]); // 9 days available (5 already pending), 5 + 5 requested: exactly one fits
    const loser = a.status === 422 ? a : b;
    expect(loser.body.error.code).toBe('INSUFFICIENT_BALANCE');
  });

  it('cannot be double-booked by simultaneous identical requests (database exclusion constraint)', async () => {
    const results = await Promise.all([
      apply('emp', { startDate: wk(7), endDate: wk(7) }),
      apply('emp', { startDate: wk(7), endDate: wk(7) }),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)!.body.error.code).toBe('OVERLAP');
    expect(await owner.leaveRequest.count({ where: { employeeId: ids.e_emp, startDate: new Date(`${wk(7)}T00:00:00Z`), status: 'pending' } })).toBe(1);
  });

  it('re-check at approval time, so a balance that shrank in the meantime blocks the approval', async () => {
    // e_leaver: apply for 5 days, then HR removes entitlement before the manager approves
    const r = (await apply('leaver', { startDate: wk(6), endDate: fri(6) })).body.data;
    const hr = await as('hrmgr');
    expect((await hr.post('/leave/adjustments', { employeeId: ids.e_leaver, leaveTypeId: ids.type_ANN, year: baseYear, days: -12, reason: 'Correction after audit' })).status).toBe(201);
    const blocked = await decide('mgr', r.workflowInstanceId, 'approve');
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.code).toBe('INSUFFICIENT_BALANCE');
    expect((await (await as('leaver')).get(`/leave/requests/${r.id}`)).body.data.status).toBe('pending'); // untouched, still decidable
    expect(await owner.leaveLedger.count({ where: { leaveRequestId: r.id } })).toBe(0);
    await hr.post('/leave/adjustments', { employeeId: ids.e_leaver, leaveTypeId: ids.type_ANN, year: baseYear, days: 12, reason: 'Reversal of correction' });
    expect((await decide('mgr', r.workflowInstanceId, 'approve')).status).toBe(200);
  });
});

// ================================================================== special flows
describe('approval-free leave, missing approvers and filing on behalf', () => {
  it('approves instantly when the leave type needs no approval', async () => {
    const r = await apply('emp', { leaveTypeId: ids.type_SICK, startDate: wk(8), endDate: wk(8) });
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({ status: 'approved', workflowInstanceId: null, days: '1.00' });
    expect(await balanceOf('emp', 'SICK')).toMatchObject({ used: '1.00', balance: '6.00' });
  });

  it('fails cleanly, leaving nothing behind, when no approver exists', async () => {
    const before = await owner.leaveRequest.count({ where: { companyId: A } });
    const seqBefore = (await owner.numberSequence.findFirstOrThrow({ where: { companyId: A, key: 'leave_request' } })).nextValue;
    const res = await apply('orphan', { startDate: wk(0), endDate: wk(0) });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('NO_APPROVER');
    expect(await owner.leaveRequest.count({ where: { companyId: A } })).toBe(before);
    expect((await owner.numberSequence.findFirstOrThrow({ where: { companyId: A, key: 'leave_request' } })).nextValue).toBe(seqBefore); // number not consumed
  });

  it('refuses requests that need approval when no workflow is configured', async () => {
    const admin = await as('admin');
    const list = (await admin.get('/workflows/definitions?entityType=leave_request')).body.data as { id: string }[];
    for (const d of list) await admin.post(`/workflows/definitions/${d.id}/deactivate`);
    const res = await apply('emp', { startDate: wk(9), endDate: wk(9) });
    expect(res.body.error.code).toBe('NO_WORKFLOW');
    const def = await admin.post('/workflows/definitions', { entityType: 'leave_request', name: 'Leave approval v2', steps: [{ name: 'Line manager', approverType: 'manager' }] });
    expect(def.status).toBe(201); // restored
  });

  it('lets HR file on behalf: approval goes to the EMPLOYEE\'s manager and the employee sees it', async () => {
    const officer = await as('officer');
    expect((await officer.post('/leave/requests', { leaveTypeId: ids.type_ANN, startDate: wk(9), endDate: wk(9) })).status).toBe(403); // HR Officer has no leave.apply for themselves
    const res = await officer.post('/leave/requests', { leaveTypeId: ids.type_ANN, employeeId: ids.e_emp3, startDate: wk(9), endDate: wk(9), reason: 'Booked by HR' });
    expect(res.status).toBe(201);
    expect(res.body.data.employee.id).toBe(ids.e_emp3);
    const instance = res.body.data.workflowInstanceId as string;
    expect((await (await as('mgr')).get('/workflows/inbox')).body.data.map((i: { id: string }) => i.id)).toContain(instance);
    expect((await (await as('officer')).get('/workflows/inbox')).body.data).toEqual([]); // not the officer's manager
    expect((await (await as('emp3')).get(`/leave/requests/${res.body.data.id}`)).status).toBe(200);
    expect((await (await as('emp2')).get(`/leave/requests/${res.body.data.id}`)).status).toBe(404);
    expect((await officer.post('/leave/requests', { leaveTypeId: ids.type_ANN, employeeId: '00000000-0000-7000-8000-000000000000', startDate: wk(9), endDate: wk(9) })).status).toBe(404);
  });

  it('lets HR record past leave, which employees cannot do themselves', async () => {
    const hr = await as('hrmgr');
    const res = await hr.post('/leave/requests', { leaveTypeId: ids.type_SICK, employeeId: ids.e_emp2, startDate: lastWeekday, endDate: lastWeekday });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('approved'); // SICK needs no approval
  });

  it('stops departed employees from applying', async () => {
    const hr = await as('hrmgr');
    const e = (await hr.get(`/employees/${ids.e_leaver}`)).body.data;
    expect((await hr.post(`/employees/${ids.e_leaver}/terminate`, { version: e.version, type: 'resigned', terminationDate: todayIso, reason: 'Relocating', revokeAccess: false })).status).toBe(200);
    expect((await hr.post('/leave/requests', { leaveTypeId: ids.type_ANN, employeeId: ids.e_leaver, startDate: wk(0), endDate: wk(0) })).body.error.code).toBe('EMPLOYEE_INACTIVE');
  });
});

// ======================================================================== cancelling
describe('cancelling leave', () => {
  it('cancels a pending request through its approval and frees the held days', async () => {
    const r = (await apply('emp3', { startDate: wk(4), endDate: wk(4) })).body.data;
    expect((await balanceOf('emp3')).pending).not.toBe('0.00');
    expect((await (await as('emp2')).post(`/leave/requests/${r.id}/cancel`, {})).status).toBe(404); // not theirs, and not visible
    const done = await (await as('emp3')).post(`/leave/requests/${r.id}/cancel`, { comment: 'Plans changed' });
    expect(done.status).toBe(200);
    expect(done.body.data.status).toBe('cancelled');
    const wf = await owner.workflowInstance.findUniqueOrThrow({ where: { id: r.workflowInstanceId } });
    expect(wf.status).toBe('cancelled');
    expect((await (await as('emp3')).post(`/leave/requests/${r.id}/cancel`, {})).status).toBe(409);
  });

  it('reverses an approved future leave in the ledger', async () => {
    const r = (await apply('emp', { startDate: wk(3), endDate: addDays(wk(3), 1) })).body.data;
    await decide('mgr', r.workflowInstanceId, 'approve');
    const before = await balanceOf('emp');
    const done = await (await as('emp')).post(`/leave/requests/${r.id}/cancel`, {});
    expect(done.body.data.status).toBe('cancelled');
    const after = await balanceOf('emp');
    expect(Number(after.balance)).toBe(Number(before.balance) + 2);
    const entries = await owner.leaveLedger.findMany({ where: { leaveRequestId: r.id }, orderBy: { seq: 'asc' } });
    expect(entries.map((e) => [e.entryType, e.days.toFixed(2)])).toEqual([['usage', '-2.00'], ['reversal', '2.00']]); // history kept, never edited
    expect((await (await as('emp')).post(`/leave/requests/${r.id}/cancel`, {})).status).toBe(409);
    expect((await apply('emp', { startDate: wk(3), endDate: addDays(wk(3), 1) })).status).toBe(201); // dates are free again
  });

  it('lets only HR cancel leave that has already started', async () => {
    const r = (await (await as('hrmgr')).post('/leave/requests', { leaveTypeId: ids.type_SICK, employeeId: ids.e_emp2, startDate: prevWeekday, endDate: prevWeekday })).body.data;
    expect(r.status).toBe('approved');
    const own = await (await as('emp2')).post(`/leave/requests/${r.id}/cancel`, {});
    expect(own.status).toBe(422);
    expect(own.body.error.code).toBe('ALREADY_STARTED');
    expect((await (await as('hrmgr')).post(`/leave/requests/${r.id}/cancel`, {})).body.data.status).toBe('cancelled');
  });
});

// ========================================================================== HR ledger
describe('adjustments, rollover and the ledger', () => {
  it('records adjustments with reasons and refuses to go below zero', async () => {
    const hr = await as('hrmgr');
    const before = Number((await balanceOf('emp2')).balance);
    const grant = await hr.post('/leave/adjustments', { employeeId: ids.e_emp2, leaveTypeId: ids.type_ANN, year: baseYear, days: 3, reason: 'Long service award' });
    expect(grant.status).toBe(201);
    expect(Number(grant.body.data.balance)).toBe(before + 3);
    expect((await hr.post('/leave/adjustments', { employeeId: ids.e_emp2, leaveTypeId: ids.type_ANN, year: baseYear, days: -100, reason: 'Too much' })).body.error.code).toBe('NEGATIVE_BALANCE');
    expect((await hr.post('/leave/adjustments', { employeeId: ids.e_emp2, leaveTypeId: ids.type_ANN, year: baseYear, days: 0, reason: 'Nothing' })).status).toBe(422);
    expect((await hr.post('/leave/adjustments', { employeeId: ids.e_emp2, leaveTypeId: ids.type_ANN, year: baseYear, days: 1, reason: 'x' })).status).toBe(400);
    expect((await (await as('emp')).post('/leave/adjustments', { employeeId: ids.e_emp, leaveTypeId: ids.type_ANN, year: baseYear, days: 5, reason: 'Giving myself days' })).status).toBe(403);
  });

  it('rolls a finished year over once: carry forward up to the limit, forfeit the rest', async () => {
    const hr = await as('hrmgr');
    const prev = currentYear - 1;
    const t = await owner.leaveType.findFirstOrThrow({ where: { companyId: A, code: 'ANN' } });
    // In the first days of January the setup has already accrued last year (see planningYears)
    if ((await ledgerSum(ids.e_orphan!, 'ANN', prev)) === 0) await owner.leaveLedger.create({ data: { companyId: A, employeeId: ids.e_orphan!, leaveTypeId: t.id, year: prev, entryType: 'accrual', days: 14, effectiveDate: new Date(`${prev}-01-01T00:00:00Z`), note: 'test data' } });
    await owner.leaveLedger.create({ data: { companyId: A, employeeId: ids.e_orphan!, leaveTypeId: t.id, year: prev, entryType: 'usage', days: -6, effectiveDate: new Date(`${prev}-06-01T00:00:00Z`), note: 'test data' } }); // 8 left

    expect((await hr.post('/leave/entitlements/rollover', { fromYear: currentYear })).body.error.code).toBe('YEAR_NOT_ENDED');
    const res = await hr.post('/leave/entitlements/rollover', { fromYear: prev });
    expect(res.status).toBe(200);
    expect(await ledgerSum(ids.e_orphan!, 'ANN', prev)).toBe(0); // last year is closed
    const entries = await owner.leaveLedger.findMany({ where: { employeeId: ids.e_orphan, leaveTypeId: t.id, period: `rollover:${prev}` }, orderBy: { seq: 'asc' } });
    expect(entries.map((e) => [e.entryType, e.year, e.days.toFixed(2)])).toEqual([['expiry', prev, '-8.00'], ['carry_forward', currentYear, '5.00']]); // 8 left, limit 5: carry 5, forfeit 3

    const again = await hr.post('/leave/entitlements/rollover', { fromYear: prev });
    expect(again.status).toBe(200);
    expect(await owner.leaveLedger.count({ where: { employeeId: ids.e_orphan, leaveTypeId: t.id, period: `rollover:${prev}` } })).toBe(2); // idempotent: nothing new
    expect(Number(again.body.data.carriedForward)).toBe(0);
  });

  it('keeps the ledger append-only', async () => {
    const entry = await owner.leaveLedger.findFirstOrThrow({ where: { companyId: A } });
    await expect(owner.leaveLedger.update({ where: { id: entry.id }, data: { days: 99 } })).rejects.toThrow(/append-only/);
    const prisma = (await import('../src/database/prisma.service')).PrismaService;
    const svc = app.get(prisma);
    await expect(svc.withTenant({ companyId: A }, (tx) => tx.leaveLedger.delete({ where: { id: entry.id } }))).rejects.toThrow();
    await expect(svc.withTenant({ companyId: A }, (tx) => tx.leaveLedger.update({ where: { id: entry.id }, data: { days: 99 } }))).rejects.toThrow();
  });

  it('always shows a balance equal to the sum of the ledger', async () => {
    for (const who of ['emp', 'emp2', 'emp3', 'leaver'] as const) {
      const employeeId = ids[`e_${who}`]!;
      for (const code of ['ANN', 'SICK']) {
        const shown = await balanceOf(who, code);
        const sum = await ledgerSum(employeeId, code);
        expect([who, code, Number(shown.balance)]).toEqual([who, code, sum]);
      }
    }
  });
});

// =================================================================== visibility
describe('who can see what', () => {
  it('shows employees their own requests and balances only', async () => {
    const mine = await (await as('emp')).get('/leave/requests?pageSize=100');
    expect(mine.body.data.length).toBeGreaterThan(0);
    expect(mine.body.data.every((r: { employee: { id: string } }) => r.employee.id === ids.e_emp)).toBe(true);
    expect((await (await as('emp')).get(`/leave/balances?employeeId=${ids.e_emp2}`)).status).toBe(403);
    const other = (await (await as('emp2')).get('/leave/requests?pageSize=100')).body.data as { employee: { id: string } }[];
    expect(other.every((r) => r.employee.id === ids.e_emp2)).toBe(true);
    expect((await (await as('mgr')).get('/leave/requests?pageSize=100')).body.data.every((r: { employee: { id: string } }) => r.employee.id === ids.empMgr)).toBe(true); // managers act via their approvals inbox
    const noLink = await (await as('officer')).get('/leave/balances');
    expect(noLink.body.error.code).toBe('NO_EMPLOYEE_RECORD');
  });

  it('lets HR search everyone and look at anyone\'s balance', async () => {
    const hr = await as('hrmgr');
    const all = await hr.get('/leave/requests?pageSize=100');
    expect(new Set(all.body.data.map((r: { employee: { id: string } }) => r.employee.id)).size).toBeGreaterThan(2);
    expect((await hr.get(`/leave/requests?status=pending&employeeId=${ids.e_emp2}`)).body.data.every((r: { status: string }) => r.status === 'pending')).toBe(true);
    expect((await hr.get(`/leave/requests?from=${wk(0)}&to=${fri(0)}`)).body.data.every((r: { startDate: string; endDate: string }) => r.startDate <= fri(0) && r.endDate >= wk(0))).toBe(true);
    expect((await hr.get('/leave/requests?status=bogus')).status).toBe(400);
    expect((await hr.get('/leave/requests?sort=days')).status).toBe(400);
    expect((await hr.get(`/leave/balances?employeeId=${ids.e_emp}`)).body.data.employeeId).toBe(ids.e_emp);
    const page = await hr.get('/leave/requests?pageSize=2&sort=requestNo');
    expect(page.body.data).toHaveLength(2);
  });

  it('keeps other companies out entirely', async () => {
    const outsider = await as('outsider');
    expect((await outsider.get('/leave/requests')).body.data).toEqual([]);
    const someRequest = await owner.leaveRequest.findFirstOrThrow({ where: { companyId: A } });
    expect((await outsider.get(`/leave/requests/${someRequest.id}`)).status).toBe(404);
    expect((await outsider.post(`/leave/requests/${someRequest.id}/cancel`, {})).status).toBe(404);
    expect((await outsider.get('/leave-types')).body.data).toEqual([]);
    expect((await outsider.post('/leave/adjustments', { employeeId: ids.e_emp, leaveTypeId: ids.type_ANN, year: baseYear, days: 1, reason: 'cross-company' })).status).toBe(404); // another company's employee does not exist for them
  });
});

describe('audit integrity', () => {
  it('keeps the tamper-evident chain valid after all leave activity', async () => {
    const v = await app.get(AuditService).verifyChain(A);
    expect(v.ok).toBe(true);
    expect(v.checked).toBeGreaterThan(60);
  });
});
