import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/database/prisma.service';
import { createOwnerClient } from '../src/database/owner-client';
import { AttendanceService } from '../src/modules/attendance/attendance.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { PasswordService } from '../src/modules/auth/password.service';
import { OutboxDispatcher } from '../src/modules/outbox/outbox.dispatcher';
import { seedPermissionsAndRoles } from '../src/modules/rbac/seed';
import { asOwner, triggersOff } from './trigger-tools';

const PASSWORD = 'Correct-Horse-Battery-9';
const owner = createOwnerClient();
const passwords = new PasswordService();
const email = (n: string) => `${n}@attendance.invalid`;

// ----------------------------------------------------------------------------- dates relative to "today" (company time zone: Asia/Colombo, UTC+05:30, no DST)
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => iso(new Date(new Date(`${s}T00:00:00Z`).getTime() + n * 86_400_000));
const dow = (s: string) => new Date(`${s}T00:00:00Z`).getUTCDay();
const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const isWorkday = (s: string) => dow(s) >= 1 && dow(s) <= 5;
/** w[0] is the most recent weekday before today, w[1] the one before that, ... (all inside the 31 day correction window). */
const w: string[] = [];
for (let d = addDays(todayIso, -1); w.length < 14; d = addDays(d, -1)) if (isWorkday(d)) w.push(d);
const W = (i: number) => w[i]!;
const ts = (date: string, hhmm: string) => `${date}T${hhmm}:00+05:30`;
const years = [...new Set([todayIso, W(13)].map((d) => Number(d.slice(0, 4))))];

let app: INestApplication;
let dispatcher: OutboxDispatcher;
let A: string;
let B: string;
let roles: Map<string, string>;
const ids: Record<string, string> = {};
let seqN = 0;

async function cleanup() {
  const users = await owner.user.findMany({ where: { email: { endsWith: '@attendance.invalid' } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const cids = (await owner.company.findMany({ where: { name: { startsWith: 'AttTest' } }, select: { id: true } })).map((c) => c.id);
  await owner.outboxEvent.deleteMany({ where: { companyId: { in: cids } } });
  await owner.attendanceCorrection.deleteMany({ where: { companyId: { in: cids } } });
  await owner.attendanceRecord.deleteMany({ where: { companyId: { in: cids } } });
  const restorePunches = await triggersOff(['attendance_punches']); // raw punches are append-only; teardown drops the guard briefly
  try {
    await asOwner('attendance_punches', () => owner.attendancePunch.deleteMany({ where: { companyId: { in: cids } } }));
  } finally {
    await restorePunches();
  }
  await owner.shiftAssignment.deleteMany({ where: { companyId: { in: cids } } });
  await owner.shift.deleteMany({ where: { companyId: { in: cids } } });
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

async function mkUser(name: string, role: string, company = A, branchId?: string) {
  const u = await owner.user.create({ data: { email: email(name), fullName: name, passwordHash: await passwords.hash(PASSWORD) } });
  await owner.userRoleAssignment.create({ data: { userId: u.id, roleId: roles.get(role)!, companyId: company, branchId: branchId ?? null } });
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
    del: (u: string) => agent.delete(`/api/v1${u}`).set('x-csrf-token', csrf),
  };
}

const drain = async () => { for (let i = 0; i < 6; i++) if ((await dispatcher.processPending(50)).done === 0) break; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function newEmployee(over: Record<string, unknown> = {}) {
  const n = ++seqN;
  const res = await (await as('hrmgr')).post('/employees', {
    firstName: 'Att', lastName: `Tester${n}`, dateOfBirth: '1990-05-17', employmentType: 'permanent', hireDate: '2024-01-15',
    departmentId: ids.dept, designationId: ids.desig, branchId: ids.branch, ...over,
  });
  expect(res.status).toBe(201);
  return res.body.data as { id: string; employeeNo: string; version: number };
}

const manual = async (who: string, employeeId: string, date: string, hhmm: string, direction: 'in' | 'out', reason = 'Forgot to punch') =>
  (await as(who)).post('/attendance/punches/manual', { employeeId, timestamp: ts(date, hhmm), direction, reason });
const recordOf = async (employeeId: string, date: string) => owner.attendanceRecord.findUnique({ where: { employeeId_date: { employeeId, date: new Date(`${date}T00:00:00Z`) } } });
const recordsOf = (who: string, q: string) => as(who).then((c) => c.get(`/attendance/records?${q}`));

beforeAll(async () => {
  await cleanup();
  roles = await seedPermissionsAndRoles(owner);
  A = (await owner.company.create({ data: { name: 'AttTest A', timezone: 'Asia/Colombo' } })).id;
  B = (await owner.company.create({ data: { name: 'AttTest B', timezone: 'Asia/Colombo' } })).id;
  ids.branch = (await owner.branch.create({ data: { companyId: A, code: 'HO', name: 'Head Office' } })).id;
  ids.branchB1 = (await owner.branch.create({ data: { companyId: A, code: 'B1', name: 'Branch One' } })).id;
  ids.branchB = (await owner.branch.create({ data: { companyId: B, code: 'HO', name: 'B Head Office' } })).id;
  ids.dept = (await owner.department.create({ data: { companyId: A, code: 'OPS', name: 'Operations' } })).id;
  ids.desig = (await owner.designation.create({ data: { companyId: A, code: 'STAFF', name: 'Staff' } })).id;
  await mkUser('admin', 'Company Admin');
  await mkUser('hrmgr', 'HR Manager');
  await mkUser('officer', 'HR Officer');
  await mkUser('branchhr', 'HR Officer', A, ids.branchB1);
  for (const n of ['mgr', 'emp', 'emp2', 'selfer', 'racer', 'noemp']) await mkUser(n, 'Employee');
  await mkUser('outsider', 'Company Admin', B);

  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  configureApp(app, ['http://localhost:3000']);
  await app.init();
  dispatcher = app.get(OutboxDispatcher);

  const hr = await as('hrmgr');
  const sick = await hr.post('/leave-types', { code: 'SICK', name: 'Medical', annualDays: 7, requiresApproval: false });
  expect(sick.status).toBe(201);
  ids.typeSick = sick.body.data.id;

  const mgr = await newEmployee({ firstName: 'Boss', userId: ids.mgr });
  ids.eMgr = mgr.id;
  for (const n of ['emp', 'emp2', 'selfer', 'racer']) ids[`e_${n}`] = (await newEmployee({ userId: ids[n], managerId: mgr.id })).id;
  const b1 = await newEmployee({ branchId: ids.branchB1 });
  ids.e_b1 = b1.id;
  ids.no_b1 = b1.employeeNo;
  const bulk = await newEmployee();
  ids.e_bulk = bulk.id;
  ids.no_bulk = bulk.employeeNo;
  const junior = await newEmployee({ hireDate: todayIso });
  ids.e_junior = junior.id;
  ids.no_junior = junior.employeeNo;
  ids.e_shifty = (await newEmployee()).id;
  // an employee of another company, to prove an import cannot reach it
  const eb = await owner.employee.create({
    data: {
      companyId: B, employeeNo: 'B-ONLY-1', firstName: 'Bee', lastName: 'Other', dateOfBirth: new Date('1990-01-01T00:00:00Z'), departmentId: (await owner.department.create({ data: { companyId: B, code: 'D', name: 'D' } })).id,
      designationId: (await owner.designation.create({ data: { companyId: B, code: 'S', name: 'S' } })).id, branchId: ids.branchB!, employmentType: 'permanent', hireDate: new Date('2024-01-01T00:00:00Z'),
    },
  });
  ids.e_b = eb.id;
  await drain();
  for (const y of years) expect((await hr.post('/leave/entitlements/accrue', { year: y })).status).toBe(200);

  // the working pattern used by most tests: 09:00-17:00, 60 minute break, 10 minute graces, overtime after 7 worked hours in blocks of 30, Mon-Fri
  const shift = await hr.post('/attendance/shifts', {
    name: 'Day', startTime: '09:00', endTime: '17:00', breakMinutes: 60, lateGraceMinutes: 10, earlyGraceMinutes: 10,
    overtimeAfterMinutes: 420, minOvertimeMinutes: 30, halfDayBelowMinutes: 240, workingDays: [1, 2, 3, 4, 5],
  });
  expect(shift.status).toBe(201);
  ids.shift = shift.body.data.id;
  for (const n of ['emp', 'emp2']) {
    expect((await hr.post('/attendance/shift-assignments', { employeeId: ids[`e_${n}`], shiftId: ids.shift, validFrom: '2024-01-01' })).status).toBe(201);
  }
  // a holiday inside the window
  expect((await hr.post('/holidays', { date: W(10), name: 'Attendance test holiday' })).status).toBe(201);
}, 120_000);

afterAll(async () => {
  await cleanup();
  await app.close();
  await owner.$disconnect();
});

// ===================================================================== shifts
describe('shifts', () => {
  const base = { name: 'Late', startTime: '12:00', endTime: '20:00', workingDays: [1, 2, 3] };

  it('validates shift rules', async () => {
    const hr = await as('hrmgr');
    for (const bad of [
      { startTime: '9:00' }, { endTime: '25:00' }, { endTime: '11:00' }, { endTime: '12:00' }, { breakMinutes: 480 }, { breakMinutes: -1 },
      { workingDays: [] }, { workingDays: [1, 1] }, { workingDays: [7] }, { workingDays: [1.5] }, { name: 'x' }, { overtimeAfterMinutes: -5 },
    ]) {
      const r = await hr.post('/attendance/shifts', { ...base, ...bad });
      expect([JSON.stringify(bad), r.status]).toEqual([JSON.stringify(bad), 400]);
    }
  });

  it('creates, lists, reads and updates with optimistic locking', async () => {
    const hr = await as('hrmgr');
    const r = await hr.post('/attendance/shifts', { ...base, breakMinutes: 30 });
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({ name: 'Late', startTime: '12:00', endTime: '20:00', breakMinutes: 30, workingDays: [1, 2, 3], overtimeAfterMinutes: null, isActive: true, version: 1 });
    expect((await hr.post('/attendance/shifts', base)).status).toBe(409); // names are unique per company
    const id = r.body.data.id as string;
    expect((await hr.get(`/attendance/shifts/${id}`)).body.data.name).toBe('Late');
    const u = await hr.patch(`/attendance/shifts/${id}`, { version: 1, lateGraceMinutes: 15, overtimeAfterMinutes: 450 });
    expect(u.body.data).toMatchObject({ lateGraceMinutes: 15, overtimeAfterMinutes: 450, version: 2 });
    expect((await hr.patch(`/attendance/shifts/${id}`, { version: 1, name: 'stale' })).body.error.code).toBe('VERSION_MISMATCH');
    expect((await hr.patch(`/attendance/shifts/${id}`, { version: 2, endTime: '11:00' })).status).toBe(400); // merged result must still be valid
    expect((await hr.patch(`/attendance/shifts/${id}`, { version: 2, overtimeAfterMinutes: null })).body.data.overtimeAfterMinutes).toBeNull();
    ids.lateShift = id;
    expect((await hr.get('/attendance/shifts')).body.data.map((s: { name: string }) => s.name)).toEqual(expect.arrayContaining(['Day', 'Late']));
  });

  it('is protected by permissions', async () => {
    expect((await (await as('emp')).post('/attendance/shifts', base)).status).toBe(403);
    expect((await (await as('emp')).get('/attendance/shifts')).status).toBe(403);
    expect((await (await as('emp')).patch(`/attendance/shifts/${ids.shift}`, { version: 1, name: 'Hacked' })).status).toBe(403);
    expect((await request(app.getHttpServer()).get('/api/v1/attendance/shifts')).status).toBe(401);
    expect((await (await as('officer')).get('/attendance/shifts')).status).toBe(200);
  });

  it('is invisible to other companies', async () => {
    const out = await as('outsider');
    expect((await out.get('/attendance/shifts')).body.data).toEqual([]);
    expect((await out.get(`/attendance/shifts/${ids.shift}`)).status).toBe(404);
    expect((await out.patch(`/attendance/shifts/${ids.shift}`, { version: 1, name: 'Mine now' })).status).toBe(404);
  });
});

// ===================================================================== assignments
describe('shift assignments', () => {
  it('refuses overlapping periods, allows back-to-back ones and enforces it in the database too', async () => {
    const hr = await as('hrmgr');
    const mk = (validFrom: string, validTo?: string) => hr.post('/attendance/shift-assignments', { employeeId: ids.e_shifty, shiftId: ids.shift, validFrom, validTo });
    const first = await mk('2026-01-01', '2026-01-31');
    expect(first.status).toBe(201);
    expect(first.body.data).toMatchObject({ validFrom: '2026-01-01', validTo: '2026-01-31', version: 1 });
    expect((await mk('2026-01-31', '2026-02-10')).body.error.code).toBe('ASSIGNMENT_OVERLAP'); // shares 31 January
    expect((await mk('2025-12-01')).body.error.code).toBe('ASSIGNMENT_OVERLAP'); // open ended runs into January
    expect((await mk('2026-02-01', '2026-02-28')).status).toBe(201); // adjacent is fine
    expect((await mk('2026-03-01')).status).toBe(201); // open ended
    expect((await mk('2026-06-01', '2026-06-30')).body.error.code).toBe('ASSIGNMENT_OVERLAP'); // inside the open ended one
    expect((await mk('2026-05-01', '2026-04-01')).body.error.code).toBe('INVALID_RANGE');
    expect((await mk('2026-02-30')).status).toBe(400);

    // bypass the application: the exclusion constraint still refuses
    await expect(owner.shiftAssignment.create({
      data: { companyId: A, employeeId: ids.e_shifty!, shiftId: ids.shift!, validFrom: new Date('2026-01-15T00:00:00Z'), validTo: new Date('2026-01-20T00:00:00Z'), createdBy: ids.admin! },
    })).rejects.toThrow(/shift_assignments_no_overlap|exclusion|conflict/i);
  });

  it('lets only one of two simultaneous overlapping requests win', async () => {
    const hr = await as('hrmgr');
    const e = await newEmployee();
    const body = { employeeId: e.id, shiftId: ids.shift, validFrom: '2027-01-01', validTo: '2027-12-31' };
    const res = await Promise.all([hr.post('/attendance/shift-assignments', body), hr.post('/attendance/shift-assignments', { ...body, validFrom: '2027-06-01', validTo: '2028-01-31' })]);
    expect(res.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await owner.shiftAssignment.count({ where: { employeeId: e.id } })).toBe(1);
  });

  it('validates targets, scope and inactive shifts', async () => {
    const hr = await as('hrmgr');
    const body = { employeeId: ids.e_shifty, shiftId: ids.shift, validFrom: '2030-01-01' };
    expect((await (await as('emp')).post('/attendance/shift-assignments', body)).status).toBe(403);
    expect((await hr.post('/attendance/shift-assignments', { ...body, employeeId: ids.e_b })).status).toBe(404); // another company's employee
    expect((await hr.post('/attendance/shift-assignments', { ...body, shiftId: ids.e_b })).status).toBe(422); // not a shift of this company
    expect((await (await as('branchhr')).post('/attendance/shift-assignments', { ...body, employeeId: ids.e_emp })).status).toBe(404); // head-office employee, B1 manager
    const night = (await hr.post('/attendance/shifts', { name: 'Retired', startTime: '06:00', endTime: '10:00', workingDays: [1] })).body.data;
    await hr.patch(`/attendance/shifts/${night.id}`, { version: 1, isActive: false });
    expect((await hr.post('/attendance/shift-assignments', { ...body, shiftId: night.id })).body.error.code).toBe('SHIFT_INACTIVE');
    expect((await hr.get('/attendance/shifts')).body.data.map((s: { name: string }) => s.name)).not.toContain('Retired');
    expect((await hr.get('/attendance/shifts?includeInactive=true')).body.data.map((s: { name: string }) => s.name)).toContain('Retired');
  });

  it('updates with optimistic locking, lists, filters and deletes', async () => {
    const hr = await as('hrmgr');
    const list = await hr.get(`/attendance/shift-assignments?employeeId=${ids.e_shifty}&sort=validFrom`);
    expect(list.status).toBe(200);
    const first = list.body.data[0] as { id: string; version: number; validTo: string };
    expect(first.validTo).toBe('2026-01-31');
    expect((await hr.patch(`/attendance/shift-assignments/${first.id}`, { version: 1, validTo: '2026-01-20' })).body.data).toMatchObject({ validTo: '2026-01-20', version: 2 });
    expect((await hr.patch(`/attendance/shift-assignments/${first.id}`, { version: 1, validTo: '2026-01-25' })).body.error.code).toBe('VERSION_MISMATCH');
    expect((await hr.patch(`/attendance/shift-assignments/${first.id}`, { version: 2, validTo: '2026-02-15' })).body.error.code).toBe('ASSIGNMENT_OVERLAP'); // would run into the next one
    expect((await hr.get(`/attendance/shift-assignments?activeOn=2026-02-10`)).body.data.map((a: { employee: { id: string } }) => a.employee.id)).toContain(ids.e_shifty);
    expect((await hr.get('/attendance/shift-assignments?sort=bogus')).status).toBe(400);
    expect((await hr.del(`/attendance/shift-assignments/${first.id}`)).status).toBe(200);
    expect((await hr.del(`/attendance/shift-assignments/${first.id}`)).status).toBe(404);
    expect((await (await as('outsider')).get('/attendance/shift-assignments')).body.data).toEqual([]);
  });
});

// ===================================================================== manual entry and the daily computation
describe('manual entry and computed records', () => {
  it('computes late, early, overtime, half day, several sessions and an open session from the assigned shift', async () => {
    const e = ids.e_emp!;
    const hr = 'hrmgr';
    // w0: punctual
    expect((await manual(hr, e, W(0), '09:00', 'in')).status).toBe(201);
    expect((await manual(hr, e, W(0), '17:00', 'out')).status).toBe(201);
    // w1: 30 minutes late and 30 early
    await manual(hr, e, W(1), '09:30', 'in'); await manual(hr, e, W(1), '16:30', 'out');
    // w2: stays late: 90 minutes of overtime
    await manual(hr, e, W(2), '09:00', 'in'); await manual(hr, e, W(2), '18:30', 'out');
    // w3: leaves at noon: half day
    await manual(hr, e, W(3), '09:00', 'in'); await manual(hr, e, W(3), '12:00', 'out');
    // w4: two sessions (a real lunch break instead of the fixed one)
    for (const [t, d] of [['09:00', 'in'], ['12:00', 'out'], ['13:00', 'in'], ['17:30', 'out']] as const) await manual(hr, e, W(4), t, d);
    // w5: checked in and never out
    await manual(hr, e, W(5), '09:00', 'in');

    const rec = async (i: number) => (await recordOf(e, W(i)))!;
    expect(await rec(0)).toMatchObject({ status: 'present', workedMinutes: 420, lateMinutes: 0, earlyLeaveMinutes: 0, overtimeMinutes: 0, source: 'punches', version: 2 });
    expect(await rec(1)).toMatchObject({ status: 'late', workedMinutes: 360, lateMinutes: 30, earlyLeaveMinutes: 30, overtimeMinutes: 0 });
    expect(await rec(2)).toMatchObject({ status: 'present', workedMinutes: 510, overtimeMinutes: 90, lateMinutes: 0 });
    expect(await rec(3)).toMatchObject({ status: 'half_day', workedMinutes: 120, earlyLeaveMinutes: 300 });
    expect(await rec(4)).toMatchObject({ status: 'present', workedMinutes: 450, overtimeMinutes: 30 });
    expect(await rec(5)).toMatchObject({ status: 'present', workedMinutes: 0, lastOut: null });
    expect((await rec(0)).shiftId).toBe(ids.shift);
  });

  it('exposes the computed record through the API with minutes and times', async () => {
    const r = await recordsOf('hrmgr', `employeeId=${ids.e_emp}&from=${W(1)}&to=${W(1)}`);
    expect(r.status).toBe(200);
    expect(r.body.data).toHaveLength(1);
    expect(r.body.data[0]).toMatchObject({ date: W(1), status: 'late', lateMinutes: 30, earlyLeaveMinutes: 30, workedMinutes: 360, firstIn: new Date(ts(W(1), '09:30')).toISOString() });
    expect(r.body.data[0].employee).toMatchObject({ id: ids.e_emp });
  });

  it('requires a reason and a valid timestamp, and audits every manual entry', async () => {
    const hr = await as('hrmgr');
    const body = { employeeId: ids.e_emp, timestamp: ts(W(6), '09:00'), direction: 'in' };
    expect((await hr.post('/attendance/punches/manual', body)).status).toBe(400); // no reason
    expect((await hr.post('/attendance/punches/manual', { ...body, reason: '  ' })).status).toBe(400);
    expect((await hr.post('/attendance/punches/manual', { ...body, reason: 'ok!', timestamp: '2026-03-02 09:00' })).status).toBe(400); // no offset
    expect((await hr.post('/attendance/punches/manual', { ...body, reason: 'ok!', timestamp: 'tomorrow' })).status).toBe(400);
    expect((await hr.post('/attendance/punches/manual', { ...body, reason: 'ok!', direction: 'sideways' })).status).toBe(400);
    expect((await hr.post('/attendance/punches/manual', { ...body, reason: 'ok!', employeeId: 'nope' })).status).toBe(400);
    const row = await owner.auditLog.findFirst({ where: { companyId: A, module: 'attendance', action: 'manual_punch' }, orderBy: { createdAt: 'desc' } });
    expect(row?.entityType).toBe('attendance_punch');
    expect(JSON.stringify(row?.after)).toContain('Forgot to punch');
    expect(await owner.attendancePunch.count({ where: { employeeId: ids.e_emp, workDate: new Date(`${W(6)}T00:00:00Z`) } })).toBe(0); // nothing leaked in
  });

  it('refuses future, out-of-order, duplicate, pre-hire and out-of-scope entries', async () => {
    const e = ids.e_emp!;
    expect((await manual('hrmgr', e, addDays(todayIso, 2), '09:00', 'in')).body.error.code).toBe('FUTURE_TIMESTAMP');
    expect((await manual('hrmgr', e, W(0), '09:30', 'in')).body.error.code).toBe('ALREADY_CHECKED_IN'); // already in at 09:00, out at 17:00; 09:30 'in' lands between them
    expect((await manual('hrmgr', e, W(0), '18:00', 'out')).body.error.code).toBe('NOT_CHECKED_IN'); // last punch is already an out
    expect((await manual('hrmgr', e, W(0), '17:00', 'out')).body.error.code).toBe('DUPLICATE_PUNCH');
    expect((await manual('hrmgr', e, W(0), '08:00', 'out')).body.error.code).toBe('NOT_CHECKED_IN'); // an out before any in
    expect((await manual('hrmgr', ids.e_junior!, W(0), '09:00', 'in')).body.error.code).toBe('BEFORE_HIRE');
    expect((await manual('branchhr', e, W(7), '09:00', 'in')).status).toBe(404); // outside the branch scope
    expect((await manual('outsider', e, W(7), '09:00', 'in')).status).toBe(404); // another company
    expect((await manual('emp', e, W(7), '09:00', 'in')).status).toBe(403);
    expect(await owner.attendancePunch.count({ where: { employeeId: e, workDate: new Date(`${W(0)}T00:00:00Z`) } })).toBe(2);
  });

  it('accepts a back-dated punch that fills a gap in the sequence and recomputes the day', async () => {
    const e = ids.e_emp!;
    expect((await manual('hrmgr', e, W(5), '17:00', 'out')).status).toBe(201); // closes the open session of w5
    expect(await recordOf(e, W(5))).toMatchObject({ workedMinutes: 420, status: 'present' });
  });

  it('keeps raw punches append-only for everyone, including the application role', async () => {
    const punch = await owner.attendancePunch.findFirstOrThrow({ where: { companyId: A, source: 'manual' } });
    await expect(owner.attendancePunch.update({ where: { id: punch.id }, data: { direction: 'out' } })).rejects.toThrow(/append-only/);
    const svc = app.get(PrismaService);
    await expect(svc.withTenant({ companyId: A }, (tx) => tx.attendancePunch.delete({ where: { id: punch.id } }))).rejects.toThrow();
    await expect(svc.withTenant({ companyId: A }, (tx) => tx.attendancePunch.update({ where: { id: punch.id }, data: { reason: 'edited' } }))).rejects.toThrow();
    await expect(owner.attendancePunch.create({ data: { companyId: A, employeeId: ids.e_emp!, punchedAt: new Date(), workDate: new Date(`${todayIso}T00:00:00Z`), direction: 'in', source: 'manual' } })).rejects.toThrow(); // a manual punch without a reason is refused by a CHECK
  });

  it('applies shift rules that are data: changing the grace and recomputing changes the minutes', async () => {
    const hr = await as('hrmgr');
    const shift = (await hr.get(`/attendance/shifts/${ids.shift}`)).body.data;
    expect((await hr.patch(`/attendance/shifts/${ids.shift}`, { version: shift.version, lateGraceMinutes: 40 })).status).toBe(200);
    expect((await recordOf(ids.e_emp!, W(1)))!.lateMinutes).toBe(30); // history does not move by itself
    const first = await hr.post('/attendance/recompute', { employeeId: ids.e_emp, from: W(5), to: W(0) });
    expect(first.status).toBe(200);
    expect(first.body.data.updated).toBeGreaterThan(0);
    expect(await recordOf(ids.e_emp!, W(1))).toMatchObject({ lateMinutes: 0, status: 'present' }); // 30 <= 40 minutes of grace
    const again = await hr.post('/attendance/recompute', { employeeId: ids.e_emp, from: W(5), to: W(0) });
    expect(again.body.data).toMatchObject({ created: 0, updated: 0, deleted: 0 }); // idempotent
    const v = (await hr.get(`/attendance/shifts/${ids.shift}`)).body.data.version;
    expect((await hr.patch(`/attendance/shifts/${ids.shift}`, { version: v, lateGraceMinutes: 10 })).status).toBe(200);
    expect((await hr.post('/attendance/recompute', { employeeId: ids.e_emp, from: W(5), to: W(0) })).body.data.updated).toBeGreaterThan(0);
    expect(await recordOf(ids.e_emp!, W(1))).toMatchObject({ lateMinutes: 30, status: 'late' });
  });

  it('validates and protects the recompute endpoint', async () => {
    const hr = await as('hrmgr');
    expect((await hr.post('/attendance/recompute', { from: W(0), to: W(5) })).body.error.code).toBe('INVALID_RANGE');
    expect((await hr.post('/attendance/recompute', { from: addDays(W(0), -200), to: W(0) })).body.error.code).toBe('RANGE_TOO_LARGE');
    expect((await hr.post('/attendance/recompute', { from: '2026-02-30', to: W(0) })).status).toBe(400);
    expect((await hr.post('/attendance/recompute', { employeeId: ids.e_b, from: W(5), to: W(0) })).status).toBe(404);
    expect((await (await as('emp')).post('/attendance/recompute', { from: W(5), to: W(0) })).status).toBe(403);
    expect((await (await as('branchhr')).post('/attendance/recompute', { employeeId: ids.e_emp, from: W(5), to: W(0) })).status).toBe(404);
    expect((await (await as('officer')).post('/attendance/recompute', { from: W(1), to: W(0) })).status).toBe(200);
  });
});

// ===================================================================== self check-in / check-out
describe('self check-in and check-out', () => {
  it('records web punches, rejects double check-in and check-out without check-in', async () => {
    const me = await as('selfer');
    expect((await me.get('/attendance/me/today')).body.data).toMatchObject({ state: 'not_started', date: todayIso, punches: [] });
    expect((await me.post('/attendance/check-out')).body.error.code).toBe('NOT_CHECKED_IN');
    const inn = await me.post('/attendance/check-in');
    expect(inn.status).toBe(201);
    expect(inn.body.data).toMatchObject({ state: 'checked_in', punch: { direction: 'in', source: 'web' } });
    expect((await me.post('/attendance/check-in')).body.error.code).toBe('ALREADY_CHECKED_IN');
    await sleep(1100); // timestamps have whole-second resolution
    const out = await me.post('/attendance/check-out');
    expect(out.status).toBe(201);
    expect(out.body.data.state).toBe('checked_out');
    expect(out.body.data.record).toMatchObject({ firstIn: expect.any(String), lastOut: expect.any(String), source: 'punches' });
    expect((await me.post('/attendance/check-out')).body.error.code).toBe('NOT_CHECKED_IN');
    expect(await owner.attendancePunch.count({ where: { employeeId: ids.e_selfer } })).toBe(2);
    expect((await owner.auditLog.count({ where: { companyId: A, module: 'attendance', action: { in: ['check_in', 'check_out'] }, userId: ids.selfer } }))).toBe(2);
    await sleep(1100);
    expect((await me.post('/attendance/check-in')).status).toBe(201); // a second session the same day is fine
  });

  it('needs a linked employee record and a login', async () => {
    expect((await (await as('noemp')).post('/attendance/check-in')).body.error.code).toBe('NO_EMPLOYEE_RECORD');
    expect((await (await as('noemp')).get('/attendance/me/today')).status).toBe(404);
    expect((await request(app.getHttpServer()).post('/api/v1/attendance/check-in')).status).toBe(401);
  });

  it('lets exactly one of several simultaneous check-ins through', async () => {
    const me = await as('racer');
    const res = await Promise.all(Array.from({ length: 6 }, () => me.post('/attendance/check-in')));
    expect(res.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409, 409]);
    expect(await owner.attendancePunch.count({ where: { employeeId: ids.e_racer } })).toBe(1);
    expect(await owner.attendanceRecord.count({ where: { employeeId: ids.e_racer } })).toBe(1);
  });
});

// ===================================================================== biometric import
describe('biometric import', () => {
  const row = (employeeNo: string, date: string, hhmm: string, direction: string, deviceId = 'DEV-1') => ({ employeeNo, timestamp: ts(date, hhmm), direction, deviceId });

  it('imports 1000 punches in one call, idempotently, and builds the records', async () => {
    const hr = await as('hrmgr');
    const first = addDays(todayIso, -300);
    const punches: object[] = [];
    for (let i = 0; i < 250; i++) {
      const d = addDays(first, i);
      punches.push(row(ids.no_bulk!, d, '08:00', 'in'), row(ids.no_bulk!, d, '12:00', 'out'), row(ids.no_bulk!, d, '13:00', 'in'), row(ids.no_bulk!, d, '17:00', 'out'));
    }
    expect(punches).toHaveLength(1000);
    expect(JSON.stringify({ punches }).length).toBeGreaterThan(100 * 1024); // bigger than the default body limit on purpose
    const res = await hr.post('/attendance/import', { punches });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ received: 1000, created: 1000, duplicate: 0, rejected: 0 });
    expect(res.body.data.results).toHaveLength(1000);
    expect(await owner.attendancePunch.count({ where: { employeeId: ids.e_bulk, source: 'biometric' } })).toBe(1000);
    expect(await owner.attendanceRecord.count({ where: { employeeId: ids.e_bulk } })).toBe(250);
    expect(await recordOf(ids.e_bulk!, first)).toMatchObject({ workedMinutes: 480, status: 'present', source: 'punches' });

    const again = await hr.post('/attendance/import', { punches });
    expect(again.body.data).toMatchObject({ received: 1000, created: 0, duplicate: 1000, rejected: 0 });
    expect(await owner.attendancePunch.count({ where: { employeeId: ids.e_bulk } })).toBe(1000);
  }, 120_000);

  it('judges each row on its own with a reason for every rejection', async () => {
    const hr = await as('hrmgr');
    const d = addDays(todayIso, -400);
    const dup = row(ids.no_bulk!, d, '08:30', 'in', 'DEV-9');
    const res = await hr.post('/attendance/import', {
      punches: [
        dup, // created
        dup, // the same row again in the same batch: duplicate
        row(ids.no_bulk!, d, '08:30', 'in', 'DEV-8'), // same instant from another device is a different punch
        row('NO-SUCH-1', d, '09:00', 'in'),
        row('B-ONLY-1', d, '09:00', 'in'), // exists, but in another company
        row(ids.no_bulk!, addDays(todayIso, 3), '09:00', 'in'), // future
        row(ids.no_bulk!, d, '09:00', 'sideways'),
        { employeeNo: ids.no_bulk, timestamp: '03/04/2026 09:00', direction: 'in' },
        { employeeNo: ids.no_bulk, timestamp: '2026-03-04T09:00:00', direction: 'in' }, // no offset: ambiguous
        row(ids.no_junior!, addDays(todayIso, -1), '09:00', 'in'), // before the hire date
        row(ids.no_b1!, d, '09:15', 'in', ''), // no device
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ received: 11, created: 3, duplicate: 1, rejected: 7 });
    const by = (i: number) => res.body.data.results[i];
    expect([by(0).status, by(1).status, by(2).status]).toEqual(['created', 'duplicate', 'created']);
    expect(by(3)).toMatchObject({ row: 4, status: 'rejected', code: 'UNKNOWN_EMPLOYEE', reason: expect.stringContaining('NO-SUCH-1') });
    expect(by(4).code).toBe('UNKNOWN_EMPLOYEE');
    expect(by(5).code).toBe('FUTURE_TIMESTAMP');
    expect(by(6).code).toBe('INVALID_DIRECTION');
    expect(by(7).code).toBe('INVALID_TIMESTAMP');
    expect(by(8).code).toBe('INVALID_TIMESTAMP');
    expect(by(9).code).toBe('BEFORE_HIRE');
    expect(by(10).status).toBe('created');
  });

  it('is safe when the same file is sent twice at the same moment', async () => {
    const hr = await as('hrmgr');
    const d = addDays(todayIso, -420);
    const punches = Array.from({ length: 40 }, (_, i) => row(ids.no_bulk!, d, `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`, i % 2 ? 'out' : 'in', 'DEV-RACE'));
    const res = await Promise.all([hr.post('/attendance/import', { punches }), hr.post('/attendance/import', { punches })]);
    expect(res.map((r) => r.status)).toEqual([200, 200]);
    const created = res.reduce((n, r) => n + (r.body.data.created as number), 0);
    expect(created).toBe(40); // each punch was stored by exactly one of them
    expect(await owner.attendancePunch.count({ where: { employeeId: ids.e_bulk, deviceId: 'DEV-RACE' } })).toBe(40);
  });

  it('validates the request, enforces permissions and respects branch scope', async () => {
    const hr = await as('hrmgr');
    expect((await hr.post('/attendance/import', { punches: [] })).status).toBe(400);
    expect((await hr.post('/attendance/import', { punches: Array.from({ length: 1001 }, () => row(ids.no_bulk!, W(0), '09:00', 'in')) })).status).toBe(400);
    expect((await hr.post('/attendance/import', { punches: [{ employeeNo: ids.no_bulk }] })).status).toBe(400);
    expect((await hr.post('/attendance/import', {})).status).toBe(400);
    expect((await (await as('emp')).post('/attendance/import', { punches: [row(ids.no_bulk!, W(0), '09:00', 'in')] })).status).toBe(403);
    expect((await request(app.getHttpServer()).post('/api/v1/attendance/import').send({})).status).toBe(401);
    // a branch manager cannot import for another branch: the number simply does not exist for them
    const b = await (await as('branchhr')).post('/attendance/import', { punches: [row(ids.no_bulk!, addDays(todayIso, -410), '09:00', 'in'), row(ids.no_b1!, addDays(todayIso, -410), '09:00', 'in', 'DEV-B1')] });
    expect(b.body.data.results.map((r: { status: string; code?: string }) => r.code ?? r.status)).toEqual(['UNKNOWN_EMPLOYEE', 'created']);
    // another company's admin cannot reach this company's employees
    const o = await (await as('outsider')).post('/attendance/import', { punches: [row(ids.no_bulk!, W(9), '09:00', 'in')] });
    expect(o.body.data.results[0].code).toBe('UNKNOWN_EMPLOYEE');
    const audit = await owner.auditLog.findFirst({ where: { companyId: A, module: 'attendance', action: 'import' }, orderBy: { createdAt: 'asc' } });
    expect(audit?.after).toMatchObject({ received: 1000, created: 1000 });
  });
});

// ===================================================================== leave integration
describe('leave integration (outbox)', () => {
  const leave = async (who: string, body: object) => (await as(who)).post('/leave/requests', { leaveTypeId: ids.typeSick, ...body });

  it('marks covered working days on_leave when leave is approved and unmarks them when it is cancelled', async () => {
    const e2 = ids.e_emp2!;
    const start = W(7); // two weekdays, possibly with a weekend between them
    const end = W(7).slice(0, 4) === W(6).slice(0, 4) ? W(6) : W(7); // a request cannot span two calendar years
    const r = await leave('hrmgr', { employeeId: e2, startDate: start, endDate: end });
    expect(r.status).toBe(201);
    expect(r.body.data.status).toBe('approved');
    expect(await recordOf(e2, start)).toBeNull(); // the event has not been delivered yet
    await drain();
    const rows = await owner.attendanceRecord.findMany({ where: { employeeId: e2, leaveRequestId: r.body.data.id }, orderBy: { date: 'asc' } });
    const expectedDays = [...new Set([start, end])].sort();
    expect(rows.map((x) => x.date.toISOString().slice(0, 10))).toEqual(expectedDays);
    expect(rows.every((x) => x.status === 'on_leave' && x.source === 'leave' && isWorkday(x.date.toISOString().slice(0, 10)))).toBe(true); // weekends in between are not marked

    // replaying the event changes nothing (idempotent)
    const evt = await owner.outboxEvent.findFirstOrThrow({ where: { companyId: A, type: 'leave.approved' }, orderBy: { createdAt: 'desc' } });
    const before = await owner.attendanceRecord.findMany({ where: { employeeId: e2, leaveRequestId: r.body.data.id }, orderBy: { date: 'asc' } });
    await app.get(PrismaService).withTenant({ companyId: A }, (tx) => app.get(AttendanceService).onLeaveApproved(tx, { id: evt.id, companyId: A, type: evt.type, payload: evt.payload }));
    const after = await owner.attendanceRecord.findMany({ where: { employeeId: e2, leaveRequestId: r.body.data.id }, orderBy: { date: 'asc' } });
    expect(after.map((x) => [x.id, x.version])).toEqual(before.map((x) => [x.id, x.version]));

    // cancelling brings the days back to "no record"
    expect((await (await as('hrmgr')).post(`/leave/requests/${r.body.data.id}/cancel`, {})).status).toBe(200);
    await drain();
    expect(await owner.attendanceRecord.count({ where: { employeeId: e2, leaveRequestId: r.body.data.id } })).toBe(0);
    expect(await recordOf(e2, start)).toBeNull();
    expect(await recordOf(e2, end)).toBeNull();
  });

  it('keeps the punch-based status on a leave day with punches and drops only the marker on cancel', async () => {
    const e = ids.e_emp!;
    const day = W(0); // emp worked 09:00-17:00 that day
    const r = await leave('hrmgr', { employeeId: e, startDate: day, endDate: day });
    expect(r.status).toBe(201);
    await drain();
    expect(await recordOf(e, day)).toMatchObject({ status: 'present', leaveRequestId: r.body.data.id, leaveHalfDay: false, workedMinutes: 420 });
    await (await as('hrmgr')).post(`/leave/requests/${r.body.data.id}/cancel`, {});
    await drain();
    expect(await recordOf(e, day)).toMatchObject({ status: 'present', leaveRequestId: null, workedMinutes: 420 });
  });

  it('treats a half day of leave as a half day, not a full day away', async () => {
    const e2 = ids.e_emp2!;
    const day = W(8);
    const r = await leave('hrmgr', { employeeId: e2, startDate: day, endDate: day, halfDay: 'morning' });
    expect(r.status).toBe(201);
    await drain();
    expect(await recordOf(e2, day)).toMatchObject({ status: 'half_day', source: 'leave', leaveHalfDay: true });
    await (await as('hrmgr')).post(`/leave/requests/${r.body.data.id}/cancel`, {});
    await drain();
    expect(await recordOf(e2, day)).toBeNull();
  });

  it('ignores leave events for days that are weekends of the assigned shift or unknown employees', async () => {
    const svc = app.get(AttendanceService);
    const prisma = app.get(PrismaService);
    await prisma.withTenant({ companyId: A }, async (tx) => {
      await svc.onLeaveApproved(tx, { id: 'x', companyId: A, type: 'leave.approved', payload: { requestId: ids.e_emp, employeeId: ids.e_b, startDate: W(0), endDate: W(0) } }); // other company's employee: invisible
      await svc.onLeaveApproved(tx, { id: 'x', companyId: A, type: 'leave.approved', payload: { garbage: true } });
    });
    expect(await owner.attendanceRecord.count({ where: { employeeId: ids.e_b } })).toBe(0);
  });
});

// ===================================================================== corrections
describe('attendance corrections', () => {
  const correct = async (who: string, body: object) => (await as(who)).post('/attendance/corrections', { reason: 'Device was down', ...body });
  const decide = async (who: string, instanceId: string, decision: 'approve' | 'reject', comment?: string) => (await as(who)).post(`/workflows/instances/${instanceId}/act`, { decision, comment });

  it('fails cleanly, leaving nothing behind, while no approval workflow is defined', async () => {
    const r = await correct('emp2', { date: W(3), proposedIn: ts(W(3), '09:05'), proposedOut: ts(W(3), '17:05') });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe('NO_WORKFLOW');
    expect(await owner.attendanceCorrection.count({ where: { companyId: A } })).toBe(0);
    expect(await owner.numberSequence.count({ where: { companyId: A, key: 'attendance_correction' } })).toBe(0); // the number was not burnt either
    const def = await (await as('admin')).post('/workflows/definitions', { entityType: 'attendance_correction', name: 'Attendance correction', steps: [{ name: 'Line manager', approverType: 'manager' }] });
    expect(def.status).toBe(201);
  });

  it('validates the request', async () => {
    const day = W(3);
    const cases: [object, number, string?][] = [
      [{ date: day }, 400], // nothing proposed
      [{ date: '2026-02-30', proposedIn: ts(day, '09:00') }, 400],
      [{ date: day, proposedIn: '09:00' }, 400],
      [{ date: day, proposedIn: ts(day, '09:00'), reason: 'x' }, 400],
      [{ date: day, proposedIn: ts(day, '17:00'), proposedOut: ts(day, '09:00') }, 422, 'INVALID_RANGE'],
      [{ date: day, proposedIn: ts(addDays(day, 1), '09:00') }, 422, 'PROPOSAL_OUTSIDE_DAY'],
      [{ date: addDays(todayIso, 1), proposedIn: ts(addDays(todayIso, 1), '09:00') }, 422, 'FUTURE_DATE'],
      [{ date: addDays(todayIso, -60), proposedIn: ts(addDays(todayIso, -60), '09:00') }, 422, 'OUTSIDE_WINDOW'],
      [{ date: '2023-01-02', proposedIn: ts('2023-01-02', '09:00'), employeeId: ids.e_emp }, 403], // employees cannot file for someone else
    ];
    for (const [body, status, code] of cases) {
      const r = await correct('emp2', body);
      expect([JSON.stringify(body), r.status, code ? r.body.error.code : undefined]).toEqual([JSON.stringify(body), status, code]);
    }
    expect((await correct('noemp', { date: day, proposedIn: ts(day, '09:00') })).body.error.code).toBe('NO_EMPLOYEE_RECORD');
    // HR may reach beyond the window and before the hire date is still refused
    expect((await correct('hrmgr', { date: '2023-01-02', employeeId: ids.e_emp2, proposedIn: ts('2023-01-02', '09:00') })).body.error.code).toBe('BEFORE_HIRE');
  });

  it('routes to the line manager; approving recomputes the day from the proposal and keeps the original punches', async () => {
    const e2 = ids.e_emp2!;
    const day = W(3);
    expect(await owner.attendancePunch.count({ where: { employeeId: e2 } })).toBe(0);
    const r = await correct('emp2', { date: day, proposedIn: ts(day, '09:05'), proposedOut: ts(day, '17:05') });
    expect(r.status).toBe(201);
    const c = r.body.data;
    expect(c).toMatchObject({ status: 'pending', date: day, reason: 'Device was down', version: 1 });
    expect(c.correctionNo).toBe('ATC-00001');
    expect(c.workflowInstanceId).toBeTruthy();
    expect(await recordOf(e2, day)).toBeNull(); // nothing changes until it is approved

    expect((await correct('emp2', { date: day, proposedIn: ts(day, '09:00') })).body.error.code).toBe('CORRECTION_PENDING');
    expect((await (await as('mgr')).get('/workflows/inbox')).body.data.map((i: { id: string }) => i.id)).toContain(c.workflowInstanceId);
    expect((await decide('emp2', c.workflowInstanceId, 'approve')).status).toBe(403); // not your own
    expect((await decide('emp', c.workflowInstanceId, 'approve')).status).toBe(403); // not the manager
    expect((await decide('mgr', c.workflowInstanceId, 'approve', 'ok')).status).toBe(200);

    expect((await (await as('emp2')).get(`/attendance/corrections/${c.id}`)).body.data).toMatchObject({ status: 'approved', version: 2 });
    expect(await recordOf(e2, day)).toMatchObject({ status: 'present', source: 'correction', workedMinutes: 420, lateMinutes: 0, earlyLeaveMinutes: 0, firstIn: new Date(ts(day, '09:05')), lastOut: new Date(ts(day, '17:05')) });
    expect(await owner.attendancePunch.count({ where: { employeeId: e2 } })).toBe(0);
    const ev = await owner.outboxEvent.findFirst({ where: { companyId: A, type: 'attendance.corrected' }, orderBy: { createdAt: 'desc' } });
    expect(ev?.payload).toMatchObject({ correctionNo: 'ATC-00001', employeeId: e2, date: day, status: 'present', workedMinutes: 420 });
    expect((await owner.notification.findFirstOrThrow({ where: { userId: ids.emp2, type: 'attendance.correction_decided' } })).title).toContain('approved');
    expect(await owner.auditLog.count({ where: { companyId: A, module: 'attendance', action: 'correction_approved', entityId: c.id } })).toBe(1);
    // a decided correction cannot be decided or cancelled again
    expect((await decide('mgr', c.workflowInstanceId, 'approve')).status).toBe(409);
    expect((await (await as('emp2')).post(`/attendance/corrections/${c.id}/cancel`, {})).body.error.code).toBe('INVALID_STATE');
    await drain(); // delivering attendance.corrected has no consumer yet and must not fail
    expect((await owner.outboxEvent.findFirstOrThrow({ where: { id: ev!.id } })).status).toBe('done');
  });

  it('overrides only the proposed side: the original punches stay and the other side still comes from them', async () => {
    const e = ids.e_emp!;
    const day = W(1); // punches: 09:30 in, 16:30 out
    const r = await correct('emp', { date: day, proposedIn: ts(day, '08:55') });
    expect(r.status).toBe(201);
    await decide('mgr', r.body.data.workflowInstanceId, 'approve');
    expect(await recordOf(e, day)).toMatchObject({ source: 'correction', firstIn: new Date(ts(day, '08:55')), lastOut: new Date(ts(day, '16:30')), lateMinutes: 0, earlyLeaveMinutes: 30, workedMinutes: 395 });
    expect(await owner.attendancePunch.count({ where: { employeeId: e, workDate: new Date(`${day}T00:00:00Z`) } })).toBe(2); // append-only: still the two originals
    // and a recompute keeps honouring the approved correction
    await (await as('hrmgr')).post('/attendance/recompute', { employeeId: e, from: day, to: day });
    expect(await recordOf(e, day)).toMatchObject({ source: 'correction', lateMinutes: 0 });
  });

  it('records a rejection without touching attendance and allows a new request for the day', async () => {
    const e2 = ids.e_emp2!;
    const day = W(4);
    const r = await correct('emp2', { date: day, proposedIn: ts(day, '09:00'), proposedOut: ts(day, '17:00') });
    expect((await decide('mgr', r.body.data.workflowInstanceId, 'reject')).status).toBe(400); // a reason is mandatory
    expect((await decide('mgr', r.body.data.workflowInstanceId, 'reject', 'No evidence')).status).toBe(200);
    expect((await (await as('emp2')).get(`/attendance/corrections/${r.body.data.id}`)).body.data.status).toBe('rejected');
    expect(await recordOf(e2, day)).toBeNull();
    expect((await owner.notification.findFirstOrThrow({ where: { userId: ids.emp2, type: 'attendance.correction_decided', body: { contains: 'rejected' } } })).title).toContain('rejected');
    expect((await correct('emp2', { date: day, proposedIn: ts(day, '09:00') })).status).toBe(201);
  });

  it('can be cancelled by its owner (or HR) while pending, and by nobody else', async () => {
    const day = W(5);
    const r = await correct('emp2', { date: day, proposedIn: ts(day, '09:00') });
    const id = r.body.data.id as string;
    expect((await (await as('emp')).post(`/attendance/corrections/${id}/cancel`, {})).status).toBe(404); // colleagues cannot even see it
    const done = await (await as('emp2')).post(`/attendance/corrections/${id}/cancel`, { comment: 'Mistake' });
    expect(done.status).toBe(200);
    expect(done.body.data.status).toBe('cancelled');
    expect((await (await as('emp2')).post(`/attendance/corrections/${id}/cancel`, {})).body.error.code).toBe('INVALID_STATE');
    expect((await correct('emp2', { date: day, proposedIn: ts(day, '09:10') })).status).toBe(201); // free again
  });

  it('lets HR file on behalf of an employee, subject to branch scope', async () => {
    const day = W(9);
    const ok = await correct('hrmgr', { employeeId: ids.e_emp, date: day, proposedIn: ts(day, '09:00'), proposedOut: ts(day, '17:00') });
    expect(ok.status).toBe(201);
    expect(ok.body.data.employee.id).toBe(ids.e_emp);
    expect((await correct('branchhr', { employeeId: ids.e_emp, date: W(11), proposedIn: ts(W(11), '09:00') })).status).toBe(404);
    expect((await correct('outsider', { employeeId: ids.e_emp, date: W(11), proposedIn: ts(W(11), '09:00') })).status).toBe(404);
  });

  it('allows only one of two simultaneous requests for the same day', async () => {
    const day = W(12);
    const res = await Promise.all([correct('emp', { date: day, proposedIn: ts(day, '09:00') }), correct('emp', { date: day, proposedIn: ts(day, '09:01') })]);
    expect(res.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await owner.attendanceCorrection.count({ where: { employeeId: ids.e_emp, date: new Date(`${day}T00:00:00Z`), status: 'pending' } })).toBe(1);
  });

  it('shows corrections only to their owner and to people with attendance.view/approve in scope', async () => {
    const mine = await (await as('emp2')).get('/attendance/corrections');
    expect(mine.status).toBe(200);
    expect(mine.body.data.length).toBeGreaterThan(0);
    expect(mine.body.data.every((c: { employee: { id: string } }) => c.employee.id === ids.e_emp2)).toBe(true);
    const all = await (await as('hrmgr')).get('/attendance/corrections?status=pending');
    expect(all.body.data.every((c: { status: string }) => c.status === 'pending')).toBe(true);
    expect(new Set(all.body.data.map((c: { employee: { id: string } }) => c.employee.id)).size).toBeGreaterThan(1);
    expect((await (await as('branchhr')).get('/attendance/corrections')).body.data).toEqual([]); // nobody from branch B1 has any
    expect((await (await as('outsider')).get('/attendance/corrections')).body.data).toEqual([]);
    const someone = mine.body.data[0].id as string;
    expect((await (await as('outsider')).get(`/attendance/corrections/${someone}`)).status).toBe(404);
    expect((await (await as('emp')).get(`/attendance/corrections/${someone}`)).status).toBe(404);
    expect((await (await as('hrmgr')).get(`/attendance/corrections/${someone}`)).status).toBe(200);
    expect((await (await as('noemp')).get('/attendance/corrections')).status).toBe(403);
    expect((await (await as('hrmgr')).get('/attendance/corrections?sort=bogus')).status).toBe(400);
  });
});

// ===================================================================== visibility
describe('who sees which attendance', () => {
  it('shows employees only their own records and punches', async () => {
    const mine = await recordsOf('emp', '');
    expect(mine.status).toBe(200);
    expect(mine.body.data.length).toBeGreaterThan(3);
    expect(mine.body.data.every((x: { employee: { id: string } }) => x.employee.id === ids.e_emp)).toBe(true);
    expect((await recordsOf('emp', `employeeId=${ids.e_emp2}`)).status).toBe(403);
    expect((await recordsOf('noemp', '')).status).toBe(403);
    const punches = await (await as('emp')).get('/attendance/punches?source=manual');
    expect(punches.body.data.length).toBeGreaterThan(5);
    expect(punches.body.data.every((p: { employeeId: string; source: string }) => p.employeeId === ids.e_emp && p.source === 'manual')).toBe(true);
    expect((await (await as('emp')).get(`/attendance/punches?employeeId=${ids.e_emp2}`)).status).toBe(403);
    expect((await (await as('emp')).get('/attendance/punches?sort=bogus')).status).toBe(400);
    expect((await request(app.getHttpServer()).get('/api/v1/attendance/records')).status).toBe(401);
  });

  it('shows HR everyone, filtered, sorted and paginated on the server', async () => {
    const all = await recordsOf('hrmgr', 'pageSize=5&sort=-workedMinutes');
    expect(all.body.data).toHaveLength(5);
    expect(all.body.meta.total).toBeGreaterThan(250);
    const worked = all.body.data.map((x: { workedMinutes: number }) => x.workedMinutes);
    expect(worked).toEqual([...worked].sort((a: number, b: number) => b - a));
    expect((await recordsOf('hrmgr', `status=half_day&employeeId=${ids.e_emp}`)).body.data.map((x: { date: string }) => x.date)).toEqual([W(3)]);
    expect((await recordsOf('hrmgr', 'status=nonsense')).status).toBe(400);
    expect((await recordsOf('hrmgr', 'sort=password')).status).toBe(400);
    expect((await recordsOf('hrmgr', 'from=2026-02-30')).status).toBe(400);
    expect((await recordsOf('hrmgr', `from=${W(2)}&to=${W(0)}&employeeId=${ids.e_emp}`)).body.data).toHaveLength(3);
  });

  it('limits a branch manager to their branch and hides everything from other companies', async () => {
    expect((await manual('branchhr', ids.e_b1!, W(2), '09:00', 'in')).status).toBe(201);
    const r = await recordsOf('branchhr', '');
    expect(r.body.data.length).toBeGreaterThan(0);
    expect(r.body.data.every((x: { employee: { id: string } }) => x.employee.id === ids.e_b1)).toBe(true);
    expect((await (await as('branchhr')).get('/attendance/daily-summary')).body.data.employees).toBe(1);
    const out = await recordsOf('outsider', '');
    expect(out.body.data).toEqual([]);
    expect(out.body.meta.total).toBe(0);
    expect((await (await as('outsider')).get(`/attendance/punches?employeeId=${ids.e_emp}`)).body.data).toEqual([]);
  });

  it('is enforced by the tenant scope underneath the controllers too', async () => {
    const svc = app.get(PrismaService);
    // (PostgreSQL also hid every row from a connection with no tenant context; MySQL cannot, so only scoped access is asserted.)
    expect(await svc.withTenant({ companyId: B }, (tx) => tx.attendancePunch.count())).toBe(0);
    expect(await svc.withTenant({ companyId: B }, (tx) => tx.attendanceRecord.count())).toBe(0);
    expect(await svc.withTenant({ companyId: B }, (tx) => tx.shift.count())).toBe(0);
    expect(await svc.withTenant({ companyId: A }, (tx) => tx.attendanceRecord.count())).toBeGreaterThan(250);
    await expect(svc.withTenant({ companyId: B }, (tx) => tx.shift.create({ data: { companyId: A, name: 'smuggled', startTime: '09:00', endTime: '10:00', workingDays: [1] } }))).rejects.toThrow();
  });
});

// ===================================================================== summaries, missing attendance
describe('summaries and missing attendance', () => {
  it('summarises one day for everyone in scope', async () => {
    const hr = await as('hrmgr');
    const total = await owner.employee.count({ where: { companyId: A, hireDate: { lte: new Date(`${W(0)}T00:00:00Z`) } } });
    const d0 = (await hr.get(`/attendance/daily-summary?date=${W(0)}`)).body.data;
    expect(d0).toMatchObject({ date: W(0), employees: total, present: 1, late: 0, workedMinutes: 420, working: total });
    expect(d0.missing).toBe(total - 1 - (await owner.attendanceRecord.count({ where: { companyId: A, date: new Date(`${W(0)}T00:00:00Z`), employeeId: { not: ids.e_emp } } })));
    const d1 = (await hr.get(`/attendance/daily-summary?date=${W(1)}`)).body.data;
    expect(d1).toMatchObject({ present: 1, late: 0 }); // the approved correction removed the lateness
    const d2 = (await hr.get(`/attendance/daily-summary?date=${W(2)}`)).body.data;
    expect(d2.overtimeMinutes).toBe(90);
    const hol = (await hr.get(`/attendance/daily-summary?date=${W(10)}`)).body.data;
    expect(hol).toMatchObject({ holiday: hol.employees, missing: 0 }); // a holiday is not "missing"
    const todaySum = (await hr.get('/attendance/daily-summary')).body.data;
    expect(todaySum.date).toBe(todayIso);
    expect(todaySum.missing).toBe(0); // today is not over, so nobody is missing yet
    expect((await hr.get('/attendance/daily-summary?date=2026-13-01')).status).toBe(400);
    expect((await (await as('emp')).get('/attendance/daily-summary')).status).toBe(403);
  });

  it('gives each employee a monthly summary that matches the stored records and the exported service method', async () => {
    const e = ids.e_emp!;
    const y = Number(W(0).slice(0, 4));
    const m = Number(W(0).slice(5, 7));
    const month = `${y}-${String(m).padStart(2, '0')}`;
    const rows = (await owner.attendanceRecord.findMany({ where: { employeeId: e, date: { gte: new Date(`${month}-01T00:00:00Z`), lt: new Date(Date.UTC(y, m, 1)) } } }));
    const expected = {
      workedMinutes: rows.reduce((n, r) => n + r.workedMinutes, 0), lateMinutes: rows.reduce((n, r) => n + r.lateMinutes, 0),
      earlyLeaveMinutes: rows.reduce((n, r) => n + r.earlyLeaveMinutes, 0), overtimeMinutes: rows.reduce((n, r) => n + r.overtimeMinutes, 0),
      presentDays: rows.filter((r) => r.status === 'present').length, halfDays: rows.filter((r) => r.status === 'half_day').length,
    };
    const res = await (await as('hrmgr')).get(`/attendance/monthly-summary?year=${y}&month=${m}&employeeId=${e}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({ year: y, month: m, ...expected, employee: { id: e } });
    expect(res.body.data[0].workingDays).toBeGreaterThanOrEqual(res.body.data[0].attendedDays);

    const viaService = await app.get(PrismaService).withTenant({ companyId: A }, (tx) => app.get(AttendanceService).monthlySummary(tx, e, y, m));
    expect(viaService).toMatchObject({ employeeId: e, year: y, month: m, ...expected });
    expect(viaService.from).toBe(`${month}-01`);
    await expect(app.get(PrismaService).withTenant({ companyId: A }, (tx) => app.get(AttendanceService).monthlySummary(tx, e, y, 13))).rejects.toMatchObject({ response: { code: 'INVALID_PERIOD' } });
    await expect(app.get(PrismaService).withTenant({ companyId: B }, (tx) => app.get(AttendanceService).monthlySummary(tx, e, y, m))).rejects.toThrow(/not found/i); // another company's employee
  });

  it('shows employees their own month only and HR everyone', async () => {
    const mine = await (await as('emp')).get('/attendance/monthly-summary');
    expect(mine.status).toBe(200);
    expect(mine.body.data.map((x: { employee: { id: string } }) => x.employee.id)).toEqual([ids.e_emp]);
    expect((await (await as('emp')).get(`/attendance/monthly-summary?employeeId=${ids.e_emp2}`)).status).toBe(403);
    expect((await (await as('emp')).get('/attendance/monthly-summary?month=13')).status).toBe(400);
    const everyone = await (await as('hrmgr')).get('/attendance/monthly-summary?pageSize=3');
    expect(everyone.body.data).toHaveLength(3);
    expect(everyone.body.meta.total).toBeGreaterThan(5);
    expect((await (await as('branchhr')).get('/attendance/monthly-summary')).body.data.map((x: { employee: { id: string } }) => x.employee.id)).toEqual([ids.e_b1]);
    expect((await (await as('outsider')).get(`/attendance/monthly-summary?employeeId=${ids.e_emp}`)).body.data).toEqual([]);
  });

  it('detects working days with no record, never counting holidays, weekends, leave or today', async () => {
    const hr = await as('hrmgr');
    const from = W(10);
    const r = await hr.get(`/attendance/missing?from=${from}&to=${todayIso}`);
    expect(r.status).toBe(200);
    const mine = (r.body.data.rows as { employeeId: string; date: string }[]).filter((x) => x.employeeId === ids.e_emp2).map((x) => x.date);
    // emp2 has a record only on w3 (approved correction); the rejected and cancelled corrections of w4/w5 left nothing, the leave was cancelled
    expect(mine).toEqual(w.filter((d) => d >= from && d !== W(10) && d !== W(3)).sort());
    expect(mine).not.toContain(todayIso);
    expect((r.body.data.rows as { date: string }[]).every((x) => isWorkday(x.date) && x.date !== W(10))).toBe(true);
    expect((await hr.get(`/attendance/missing?from=${todayIso}&to=${todayIso}`)).body.data.rows).toEqual([]);
    expect((await hr.get(`/attendance/missing?from=${W(0)}&to=${W(5)}`)).body.error.code).toBe('INVALID_RANGE');
    expect((await hr.get(`/attendance/missing?from=${addDays(todayIso, -100)}&to=${todayIso}`)).body.error.code).toBe('RANGE_TOO_LARGE');
    expect((await (await as('emp')).get(`/attendance/missing?from=${from}&to=${todayIso}`)).status).toBe(403);
    const theirs = (await (await as('outsider')).get(`/attendance/missing?from=${from}&to=${todayIso}`)).body.data.rows as { employeeId: string }[];
    expect(theirs.length).toBeGreaterThan(0);
    expect(theirs.every((x) => x.employeeId === ids.e_b)).toBe(true); // only their own company's employee

    // the same detection is available to a scheduled job without a request
    const job = await app.get(AttendanceService).detectMissingForCompany(A, from, todayIso);
    expect(job.rows.filter((x) => x.employeeId === ids.e_emp2).map((x) => x.date)).toEqual(mine);
  });

  it('turns the gaps of one day into explicit absences, idempotently and within scope', async () => {
    const day = W(13);
    const hr = await as('hrmgr');
    const before = (await hr.get(`/attendance/missing?from=${day}&to=${day}`)).body.data.rows.length;
    expect(before).toBeGreaterThan(5);
    expect((await (await as('emp')).post('/attendance/missing/mark-absent', { from: day, to: day })).status).toBe(403);
    const r = await hr.post('/attendance/missing/mark-absent', { from: day, to: day });
    expect(r.body.data).toMatchObject({ marked: before, truncated: false });
    expect((await hr.post('/attendance/missing/mark-absent', { from: day, to: day })).body.data.marked).toBe(0);
    expect((await hr.get(`/attendance/missing?from=${day}&to=${day}`)).body.data.rows).toEqual([]);
    expect(await recordOf(ids.e_emp!, day)).toMatchObject({ status: 'absent', source: 'system', workedMinutes: 0 });
    expect((await hr.get(`/attendance/daily-summary?date=${day}`)).body.data.absent).toBe(before);
    // a late punch for that day replaces the absence with the real thing
    expect((await manual('hrmgr', ids.e_emp!, day, '09:00', 'in')).status).toBe(201);
    expect(await recordOf(ids.e_emp!, day)).toMatchObject({ status: 'present', source: 'punches' });
    // a recompute keeps the remaining explicit absences as they are
    await hr.post('/attendance/recompute', { from: day, to: day });
    expect(await recordOf(ids.e_emp2!, day)).toMatchObject({ status: 'absent', source: 'system' });
  });
});

// ===================================================================== CSV export
describe('CSV export', () => {
  it('exports records for people with reports.export and attendance.view, neutralising formulas', async () => {
    await owner.employee.update({ where: { id: ids.e_b1! }, data: { firstName: '=SUM(1+1)' } });
    const res = await (await as('hrmgr')).get(`/attendance/records/export?from=${W(5)}&to=${W(0)}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain(`attendance_${W(5)}_${W(0)}.csv`);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    const lines = res.text.trim().split('\r\n');
    expect(lines[0]).toBe('employee_no,employee_name,date,status,first_in,last_out,worked_minutes,late_minutes,early_leave_minutes,overtime_minutes,source');
    const emp = await owner.employee.findUniqueOrThrow({ where: { id: ids.e_emp! } });
    expect(lines).toContain(`${emp.employeeNo},${emp.firstName} ${emp.lastName},${W(2)},present,09:00,18:30,510,0,0,90,punches`);
    expect(lines.some((l) => l.includes("'=SUM(1+1)"))).toBe(true); // no cell can start with = + - @
    expect(lines.every((l) => !/(^|,)[=+@]/.test(l))).toBe(true);
    expect(await owner.auditLog.count({ where: { companyId: A, module: 'attendance', action: 'export' } })).toBe(1);
  });

  it('is permission checked and validated', async () => {
    const q = `from=${W(5)}&to=${W(0)}`;
    expect((await (await as('emp')).get(`/attendance/records/export?${q}`)).status).toBe(403);
    expect((await (await as('officer')).get(`/attendance/records/export?${q}`)).status).toBe(403); // attendance.view but no reports.export
    expect((await (await as('admin')).get(`/attendance/records/export?${q}`)).status).toBe(200);
    expect((await (await as('hrmgr')).get(`/attendance/records/export?from=${W(0)}&to=${W(5)}`)).body.error.code).toBe('INVALID_RANGE');
    expect((await (await as('hrmgr')).get(`/attendance/records/export?from=${addDays(todayIso, -200)}&to=${todayIso}`)).body.error.code).toBe('RANGE_TOO_LARGE');
    expect((await (await as('hrmgr')).get('/attendance/records/export?from=2026-02-30&to=2026-03-01')).status).toBe(400);
    expect((await (await as('hrmgr')).get('/attendance/records/export')).status).toBe(400);
    const other = await (await as('outsider')).get(`/attendance/records/export?${q}`);
    expect(other.text.trim().split('\r\n')).toHaveLength(1); // header only: nothing of company A
    expect((await request(app.getHttpServer()).get(`/api/v1/attendance/records/export?${q}`)).status).toBe(401);
  });
});

// ===================================================================== integrity
describe('integrity', () => {
  it('keeps the tamper-evident audit chain valid after all attendance activity', async () => {
    const v = await app.get(AuditService).verifyChain(A);
    expect(v.ok).toBe(true);
    expect(v.checked).toBeGreaterThan(60);
  });

  it('never stores a record without its employee, and keeps one record per employee and day', async () => {
    await expect(owner.attendanceRecord.create({ data: { companyId: A, employeeId: ids.e_emp!, date: new Date(`${W(0)}T00:00:00Z`), status: 'present', source: 'punches' } })).rejects.toThrow(); // unique (employee, date)
    await expect(owner.attendanceRecord.create({ data: { companyId: A, employeeId: ids.e_emp!, date: new Date('2020-01-01T00:00:00Z'), status: 'sleeping', source: 'punches' } })).rejects.toThrow(); // CHECK on status
    await expect(owner.attendancePunch.create({ data: { companyId: A, employeeId: ids.e_emp!, punchedAt: new Date(), workDate: new Date(`${todayIso}T00:00:00Z`), direction: 'sideways', source: 'web' } })).rejects.toThrow(); // CHECK on direction
    await expect(owner.attendanceCorrection.create({ data: { companyId: A, correctionNo: 'ATC-X', employeeId: ids.e_emp!, date: new Date(`${W(0)}T00:00:00Z`), reason: 'no proposal', createdBy: ids.admin! } })).rejects.toThrow(); // CHECK: a proposal is required
  });
});
