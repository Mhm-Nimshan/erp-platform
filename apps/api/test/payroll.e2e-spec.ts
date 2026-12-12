import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createOwnerClient } from '../src/database/owner-client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/database/prisma.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { PasswordService } from '../src/modules/auth/password.service';
import { PayrollModule } from '../src/modules/payroll/payroll.module';
import { seedPermissionsAndRoles } from '../src/modules/rbac/seed';
import { asOwner, triggersOff } from './trigger-tools';

const PASSWORD = 'Correct-Horse-Battery-9';
const owner = createOwnerClient();
const passwords = new PasswordService();
const email = (n: string) => `${n}@payroll.invalid`;

// Dates relative to "today" in Asia/Colombo so tests pass on any calendar date
const iso = (d: Date) => d.toISOString().slice(0, 10);
const todayIso = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Colombo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());
const todayYear = Number(todayIso.slice(0, 4));
const todayMonth = Number(todayIso.slice(5, 7));

// Use 2 months ago as the primary completed past month (safe for punches and unpaid leave)
const prevMonthDate = new Date(Date.UTC(todayYear, todayMonth - 3, 1));
const RUN_YEAR = prevMonthDate.getUTCFullYear();
const RUN_MONTH = prevMonthDate.getUTCMonth() + 1;
const runMm = String(RUN_MONTH).padStart(2, '0');
const RUN_PAY_DATE = `${RUN_YEAR}-${runMm}-25`;

// Find two weekdays in RUN_YEAR/RUN_MONTH for attendance punches & unpaid leave
const weekdaysInRunMonth: string[] = [];
for (let day = 1; day <= 20; day++) {
  const dt = new Date(Date.UTC(RUN_YEAR, RUN_MONTH - 1, day));
  const dow = dt.getUTCDay();
  if (dow >= 1 && dow <= 5) weekdaysInRunMonth.push(iso(dt));
}
const OT_DAY = weekdaysInRunMonth[0]!;
const UNPAID_DAY = weekdaysInRunMonth[1]!;

// Next completed month (1 month ago) for workflow approval test
const wfMonthDate = new Date(Date.UTC(todayYear, todayMonth - 2, 1));
const WF_YEAR = wfMonthDate.getUTCFullYear();
const WF_MONTH = wfMonthDate.getUTCMonth() + 1;
const wfMm = String(WF_MONTH).padStart(2, '0');
const WF_PAY_DATE = `${WF_YEAR}-${wfMm}-25`;

// Third month (3 months ago) for workflow rejection / cancel test
const rejMonthDate = new Date(Date.UTC(todayYear, todayMonth - 4, 1));
const REJ_YEAR = rejMonthDate.getUTCFullYear();
const REJ_MONTH = rejMonthDate.getUTCMonth() + 1;
const rejMm = String(REJ_MONTH).padStart(2, '0');
const REJ_PAY_DATE = `${REJ_YEAR}-${rejMm}-25`;

let app: INestApplication;
let A: string;
let B: string;
let roles: Map<string, string>;
const ids: Record<string, string> = {};
let seqN = 0;

async function cleanup() {
  const users = await owner.user.findMany({ where: { email: { endsWith: '@payroll.invalid' } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const cids = (await owner.company.findMany({ where: { name: { startsWith: 'PayTest' } }, select: { id: true } })).map((c) => c.id);

  // Unfreeze approved/paid payroll runs for test companies so cleanup can delete test fixtures
  if (cids.length > 0) {
    await owner.payrollRun.updateMany({ where: { companyId: { in: cids } }, data: { status: 'draft' } });
  }
  await owner.payrollItem.deleteMany({ where: { companyId: { in: cids } } });
  await owner.payrollRun.deleteMany({ where: { companyId: { in: cids } } });
  await owner.statutoryRule.deleteMany({ where: { companyId: { in: cids } } });
  await owner.employeeSalary.deleteMany({ where: { companyId: { in: cids } } });
  await owner.salaryStructureLine.deleteMany({ where: { companyId: { in: cids } } });
  await owner.salaryStructure.deleteMany({ where: { companyId: { in: cids } } });
  await owner.salaryComponent.deleteMany({ where: { companyId: { in: cids } } });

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
    del: (u: string) => agent.delete(`/api/v1${u}`).set('x-csrf-token', csrf),
  };
}

async function newEmployee(over: Record<string, unknown> = {}) {
  const n = ++seqN;
  const res = await (await as('hrmgr')).post('/employees', {
    firstName: 'Pay',
    lastName: `Worker${n}`,
    dateOfBirth: '1992-04-12',
    employmentType: 'permanent',
    hireDate: '2022-01-01',
    departmentId: ids.dept,
    designationId: ids.desig,
    branchId: ids.branchHO,
    ...over,
  });
  expect(res.status).toBe(201);
  return res.body.data as { id: string; employeeNo: string; version: number };
}

beforeAll(async () => {
  await cleanup();
  roles = await seedPermissionsAndRoles(owner);
  A = (await owner.company.create({ data: { name: 'PayTest A', baseCurrency: 'LKR', timezone: 'Asia/Colombo' } })).id;
  B = (await owner.company.create({ data: { name: 'PayTest B', baseCurrency: 'LKR', timezone: 'Asia/Colombo' } })).id;

  ids.branchHO = (await owner.branch.create({ data: { companyId: A, code: 'HO', name: 'Head Office' } })).id;
  ids.branchB1 = (await owner.branch.create({ data: { companyId: A, code: 'B1', name: 'Branch One' } })).id;
  ids.branchB = (await owner.branch.create({ data: { companyId: B, code: 'HO', name: 'B Head Office' } })).id;
  ids.dept = (await owner.department.create({ data: { companyId: A, code: 'ENG', name: 'Engineering' } })).id;
  ids.desig = (await owner.designation.create({ data: { companyId: A, code: 'DEV', name: 'Developer' } })).id;

  await mkUser('admin', 'Company Admin');
  await mkUser('hrmgr', 'HR Manager');
  await mkUser('approver', 'HR Manager');
  await mkUser('branchmgr', 'HR Manager', A, ids.branchB1);
  await mkUser('finmgr', 'Finance Manager'); // has payroll.view only, no payroll.process/approve/post
  await mkUser('emp1', 'Employee');
  await mkUser('emp2', 'Employee');
  await mkUser('noemp', 'Employee');
  await mkUser('outsider', 'Company Admin', B);

  const mod = await Test.createTestingModule({ imports: [AppModule, PayrollModule] }).compile();
  app = mod.createNestApplication();
  configureApp(app, ['http://localhost:3000']);
  await app.init();

  const e1 = await newEmployee({ firstName: 'Alice', lastName: 'HO', userId: ids.emp1, branchId: ids.branchHO });
  const e2 = await newEmployee({ firstName: 'Bob', lastName: 'HO', userId: ids.emp2, branchId: ids.branchHO });
  const eB1 = await newEmployee({ firstName: 'Carol', lastName: 'Branch1', branchId: ids.branchB1 });
  ids.e1 = e1.id;
  ids.e2 = e2.id;
  ids.eB1 = eB1.id;

  // Set up an unpaid leave type (isPaid: false, requiresApproval: false)
  const hr = await as('hrmgr');
  const unpaidType = await hr.post('/leave-types', {
    code: 'UNPAID',
    name: 'No-Pay Leave',
    isPaid: false,
    annualDays: 0,
    requiresApproval: false,
  });
  expect(unpaidType.status).toBe(201);
  ids.unpaidLeaveType = unpaidType.body.data.id;

  // Set up an attendance shift with overtime after 480 minutes (8 hours)
  const shift = await hr.post('/attendance/shifts', {
    name: 'PayTest Standard Shift',
    startTime: '09:00',
    endTime: '17:00',
    breakMinutes: 0,
    overtimeAfterMinutes: 480,
    minOvertimeMinutes: 30,
    workingDays: [1, 2, 3, 4, 5],
  });
  expect(shift.status).toBe(201);
  ids.shift = shift.body.data.id;

  const assign = await hr.post('/attendance/shift-assignments', {
    employeeId: ids.e1,
    shiftId: ids.shift,
    validFrom: '2022-01-01',
  });
  expect(assign.status).toBe(201);

  // Record 10 hours worked on OT_DAY for e1 => 120 minutes (2 hours) of overtime!
  const pIn = await hr.post('/attendance/punches/manual', {
    employeeId: ids.e1,
    timestamp: `${OT_DAY}T09:00:00+05:30`,
    direction: 'in',
    reason: 'Payroll OT test check-in',
  });
  expect(pIn.status).toBe(201);
  const pOut = await hr.post('/attendance/punches/manual', {
    employeeId: ids.e1,
    timestamp: `${OT_DAY}T19:00:00+05:30`,
    direction: 'out',
    reason: 'Payroll OT test check-out',
  });
  expect(pOut.status).toBe(201);

  // Record 1 day of approved unpaid leave on UNPAID_DAY for e2
  const ul = await hr.post('/leave/requests', {
    employeeId: ids.e2,
    leaveTypeId: ids.unpaidLeaveType,
    startDate: UNPAID_DAY,
    endDate: UNPAID_DAY,
    reason: 'Personal unpaid day',
  });
  expect(ul.status).toBe(201);
  expect(ul.body.data.status).toBe('approved');
});

afterAll(async () => {
  await app.close();
  await cleanup();
  await owner.$disconnect();
});

describe('HRM Payroll E2E (HR-05, HR-06, HR-07)', () => {
  describe('Authorization & validation', () => {
    it('rejects unauthenticated requests (401) and unauthorized roles (403)', async () => {
      const unauth = await request(app.getHttpServer()).get('/api/v1/payroll/components');
      expect(unauth.status).toBe(401);

      const emp = await as('emp1');
      expect((await emp.get('/payroll/components')).status).toBe(403);
      expect((await emp.get('/payroll/runs')).status).toBe(403);
      expect((await emp.post('/payroll/runs', {})).status).toBe(403);

      const fin = await as('finmgr');
      expect((await fin.get('/payroll/components')).status).toBe(200);
      expect((await fin.post('/payroll/components', { code: 'X1', name: 'X', kind: 'earning' })).status).toBe(403);
    });

    it('rejects unknown sort fields with 400', async () => {
      const hr = await as('hrmgr');
      const res = await hr.get('/payroll/components?sort=nonexistent');
      expect(res.status).toBe(400);
    });
  });

  describe('Salary components & structures (HR-05)', () => {
    it('creates fixed & percent_of_basic components, enforces unique code & optimistic locking', async () => {
      const hr = await as('hrmgr');

      const trans = await hr.post('/payroll/components', {
        code: 'TRANS',
        name: 'Transport Allowance',
        kind: 'earning',
        calcType: 'fixed',
        defaultValue: '15000.00',
        isTaxable: true,
        isStatutoryBase: false,
      });
      expect(trans.status).toBe(201);
      expect(trans.body.data.defaultValue).toBe('15000.00');
      ids.compTrans = trans.body.data.id;

      const cola = await hr.post('/payroll/components', {
        code: 'COLA',
        name: 'Cost of Living Allowance',
        kind: 'earning',
        calcType: 'percent_of_basic',
        defaultValue: '10.00',
        isTaxable: true,
        isStatutoryBase: true,
      });
      expect(cola.status).toBe(201);
      ids.compCola = cola.body.data.id;

      const welfare = await hr.post('/payroll/components', {
        code: 'WELFARE',
        name: 'Staff Welfare',
        kind: 'deduction',
        calcType: 'fixed',
        defaultValue: '1000.00',
        isTaxable: false,
        isStatutoryBase: false,
      });
      expect(welfare.status).toBe(201);
      ids.compWelfare = welfare.body.data.id;

      // Duplicate code -> 409
      const dup = await hr.post('/payroll/components', {
        code: 'TRANS',
        name: 'Dup',
        kind: 'earning',
      });
      expect(dup.status).toBe(409);
      expect(dup.body.error.code).toBe('DUPLICATE_CODE');

      // Update with correct version -> 200, stale version -> 409
      const upd = await hr.patch(`/payroll/components/${ids.compTrans}`, { version: 1, name: 'Transport & Travel' });
      expect(upd.status).toBe(200);
      expect(upd.body.data.version).toBe(2);

      const stale = await hr.patch(`/payroll/components/${ids.compTrans}`, { version: 1, name: 'Stale' });
      expect(stale.status).toBe(409);
      expect(stale.body.error.code).toBe('VERSION_MISMATCH');
    });

    it('creates and updates salary structures with lines', async () => {
      const hr = await as('hrmgr');
      const dupLine = await hr.post('/payroll/structures', {
        code: 'BAD',
        name: 'Bad',
        lines: [
          { componentId: ids.compTrans, amount: '10000' },
          { componentId: ids.compTrans, amount: '5000' },
        ],
      });
      expect(dupLine.status).toBe(422);
      expect(dupLine.body.error.code).toBe('DUPLICATE_COMPONENT');

      const st = await hr.post('/payroll/structures', {
        code: 'STD_ENG',
        name: 'Standard Engineering',
        lines: [
          { componentId: ids.compTrans, amount: '15000.00' },
          { componentId: ids.compCola, amount: '10.00' },
          { componentId: ids.compWelfare, amount: '1000.00' },
        ],
      });
      expect(st.status).toBe(201);
      expect(st.body.data.lines).toHaveLength(3);
      ids.struct = st.body.data.id;

      const stale = await hr.patch(`/payroll/structures/${ids.struct}`, { version: 99, name: 'Nope' });
      expect(stale.status).toBe(409);
    });
  });

  describe('Effective-dated employee salaries & audit privacy (HR-05)', () => {
    it('assigns salaries, auto-closes prior open record on revision, rejects overlaps, and excludes amounts from audit', async () => {
      const hr = await as('hrmgr');

      // Initial open-ended salary for e1 from 2024-01-01
      const s1Old = await hr.post('/payroll/employee-salaries', {
        employeeId: ids.e1,
        structureId: ids.struct,
        basicSalary: '150000.00',
        currency: 'LKR',
        effectiveFrom: '2024-01-01',
        reason: 'Initial appointment',
      });
      expect(s1Old.status).toBe(201);
      ids.sal1Old = s1Old.body.data.id;

      // Revision from 2025-01-01 auto-closes prior open record to 2024-12-31
      const s1Rev = await hr.post('/payroll/employee-salaries', {
        employeeId: ids.e1,
        structureId: ids.struct,
        basicSalary: '176000.00',
        currency: 'LKR',
        effectiveFrom: '2025-01-01',
        overrides: [{ componentId: ids.compTrans, amount: '20000.00' }],
        reason: 'Annual increment',
      });
      expect(s1Rev.status).toBe(201);
      expect(s1Rev.body.data.basicSalary).toBe('176000.00');
      ids.sal1Rev = s1Rev.body.data.id;

      // Verify prior record was auto-closed
      const oldCheck = await hr.get(`/payroll/employee-salaries/${ids.sal1Old}`);
      expect(oldCheck.status).toBe(200);
      expect(oldCheck.body.data.effectiveTo).toBe('2024-12-31');

      // Overlapping date rejected (409 SALARY_OVERLAP)
      const overlap = await hr.post('/payroll/employee-salaries', {
        employeeId: ids.e1,
        structureId: ids.struct,
        basicSalary: '180000.00',
        currency: 'LKR',
        effectiveFrom: '2024-06-01',
        effectiveTo: '2024-08-01',
      });
      expect(overlap.status).toBe(409);
      expect(overlap.body.error.code).toBe('SALARY_OVERLAP');

      // Verify sensitive salary amount is NOT stored in audit_logs
      const logs = await owner.auditLog.findMany({
        where: { companyId: A, entityType: 'employee_salary', entityId: ids.sal1Rev },
      });
      expect(logs.length).toBeGreaterThan(0);
      const serialized = JSON.stringify(logs);
      expect(serialized).not.toContain('176000');
      expect(serialized).not.toContain('20000');

      // Assign salaries for e2 (HO) and eB1 (Branch 1)
      const s2 = await hr.post('/payroll/employee-salaries', {
        employeeId: ids.e2,
        structureId: ids.struct,
        basicSalary: '110000.00',
        currency: 'LKR',
        effectiveFrom: '2024-01-01',
      });
      expect(s2.status).toBe(201);

      const sB1 = await hr.post('/payroll/employee-salaries', {
        employeeId: ids.eB1,
        structureId: ids.struct,
        basicSalary: '100000.00',
        currency: 'LKR',
        effectiveFrom: '2024-01-01',
      });
      expect(sB1.status).toBe(201);
      ids.salB1 = sB1.body.data.id;

      // Branch-scoped manager cannot see HO employee's salary (404), can see Branch 1 employee's salary
      const bmgr = await as('branchmgr');
      expect((await bmgr.get(`/payroll/employee-salaries/${ids.sal1Rev}`)).status).toBe(404);
      expect((await bmgr.get(`/payroll/employee-salaries/${ids.salB1}`)).status).toBe(200);
    });
  });

  describe('Effective-dated statutory rules (HR-06, zero hardcoded rates)', () => {
    it('configures EPF employee/employer, ETF employer, and progressive PAYE/APIT brackets with overlap & bracket validation', async () => {
      const hr = await as('hrmgr');

      // EPF Employee 8%
      const epfEmp = await hr.post('/payroll/statutory-rules', {
        code: 'EPF_EMP',
        name: 'EPF Employee Contribution',
        ruleType: 'percentage_employee',
        ratePercent: '8.000000',
        baseType: 'statutory_base',
        effectiveFrom: '2024-01-01',
      });
      expect(epfEmp.status).toBe(201);
      ids.ruleEpfEmp = epfEmp.body.data.id;

      // Overlapping active EPF_EMP rejected (409)
      const epfOverlap = await hr.post('/payroll/statutory-rules', {
        code: 'EPF_EMP',
        name: 'EPF Dup',
        ruleType: 'percentage_employee',
        ratePercent: '8',
        baseType: 'statutory_base',
        effectiveFrom: '2025-01-01',
      });
      expect(epfOverlap.status).toBe(409);
      expect(epfOverlap.body.error.code).toBe('STATUTORY_RULE_OVERLAP');

      // EPF Employer 12%
      const epfEr = await hr.post('/payroll/statutory-rules', {
        code: 'EPF_ER',
        name: 'EPF Employer Contribution',
        ruleType: 'percentage_employer',
        ratePercent: '12',
        baseType: 'statutory_base',
        effectiveFrom: '2024-01-01',
      });
      expect(epfEr.status).toBe(201);

      // ETF Employer 3%
      const etfEr = await hr.post('/payroll/statutory-rules', {
        code: 'ETF_ER',
        name: 'ETF Employer Contribution',
        ruleType: 'percentage_employer',
        ratePercent: '3',
        baseType: 'statutory_base',
        effectiveFrom: '2024-01-01',
      });
      expect(etfEr.status).toBe(201);

      // Non-contiguous progressive brackets rejected (422)
      const badTax = await hr.post('/payroll/statutory-rules', {
        code: 'APIT',
        name: 'Bad APIT',
        ruleType: 'progressive_tax',
        baseType: 'taxable',
        effectiveFrom: '2024-01-01',
        brackets: [
          { min: '0', max: '100000', ratePercent: '0' },
          { min: '120000', max: null, ratePercent: '10' },
        ],
      });
      expect(badTax.status).toBe(422);
      expect(badTax.body.error.code).toBe('INVALID_TAX_BRACKETS');

      // Valid progressive PAYE/APIT brackets
      const apit = await hr.post('/payroll/statutory-rules', {
        code: 'APIT',
        name: 'APIT Progressive Tax',
        ruleType: 'progressive_tax',
        baseType: 'taxable',
        effectiveFrom: '2024-01-01',
        brackets: [
          { min: '0', max: '100000', ratePercent: '0' },
          { min: '100000', max: '200000', ratePercent: '6' },
          { min: '200000', max: null, ratePercent: '12' },
        ],
      });
      expect(apit.status).toBe(201);
      expect(apit.body.data.brackets).toHaveLength(3);
    });
  });

  describe('Payroll run processing, attendance OT (I3), unpaid leave, recalculation & direct approval (HR-07)', () => {
    it('processes a branch payroll run with attendance overtime, unpaid leave, bonus, and recalculates draft', async () => {
      const hr = await as('hrmgr');

      const created = await hr.post('/payroll/runs', {
        year: RUN_YEAR,
        month: RUN_MONTH,
        payDate: RUN_PAY_DATE,
        branchId: ids.branchHO,
        bonuses: [{ employeeId: ids.e1, amount: '5000.00', note: 'Sprint delivery' }],
      });
      expect(created.status).toBe(201);
      const run = created.body.data;
      expect(run.runNo).toMatch(/^PRUN-/);
      expect(run.status).toBe('draft');
      expect(run.postingStatus).toBe('none');
      expect(run.items).toHaveLength(2);
      ids.runHO = run.id;

      // Verify e1 payslip math (exact match with unit test: basic 176k, TRANS override 20k, COLA 10% = 17.6k, 120m OT = 3k, bonus 5k)
      const item1 = run.items.find((i: { employeeId: string }) => i.employeeId === ids.e1);
      expect(item1).toBeDefined();
      expect(item1.payslipNo).toMatch(/^PS-/);
      expect(item1.overtimeMinutes).toBe(120);
      expect(item1.overtimePay).toBe('3000.00');
      expect(item1.bonusPay).toBe('5000.00');
      expect(item1.grossPay).toBe('221600.00');
      expect(item1.totalDeductions).toBe('25080.00');
      expect(item1.netPay).toBe('196520.00');
      expect(item1.employerContrib).toBe('29040.00');
      ids.payslip1 = item1.id;
      const origPayslipNo1 = item1.payslipNo;

      // Verify e2 payslip has 1.00 unpaid leave day deducted (110,000 / 22 = 5,000.00)
      const item2 = run.items.find((i: { employeeId: string }) => i.employeeId === ids.e2);
      expect(item2).toBeDefined();
      expect(item2.unpaidLeaveDays).toBe('1.00');
      expect(item2.unpaidLeaveDeduction).toBe('5000.00');
      ids.payslip2 = item2.id;

      // Duplicate run for same period & branch -> 409 PAYROLL_RUN_EXISTS
      const dup = await hr.post('/payroll/runs', {
        year: RUN_YEAR,
        month: RUN_MONTH,
        payDate: RUN_PAY_DATE,
        branchId: ids.branchHO,
      });
      expect(dup.status).toBe(409);
      expect(dup.body.error.code).toBe('PAYROLL_RUN_EXISTS');

      // Employee CANNOT see draft payslips in self-service
      const emp1 = await as('emp1');
      const myDrafts = await emp1.get('/payroll/my-payslips');
      expect(myDrafts.status).toBe(200);
      expect(myDrafts.body.data).toHaveLength(0);
      expect((await emp1.get(`/payroll/my-payslips/${ids.payslip1}`)).status).toBe(404);

      // Recalculate draft run with updated bonus preserves payslip number and bumps version
      const recalc = await hr.post(`/payroll/runs/${ids.runHO}/recalculate`, {
        version: run.version,
        bonuses: [{ employeeId: ids.e1, amount: '7000.00' }],
      });
      expect(recalc.status).toBe(200);
      expect(recalc.body.data.version).toBe(2);
      const item1After = recalc.body.data.items.find((i: { employeeId: string }) => i.employeeId === ids.e1);
      expect(item1After.payslipNo).toBe(origPayslipNo1);
      expect(item1After.bonusPay).toBe('7000.00');
      ids.payslip1 = item1After.id;
      ids.payslip2 = recalc.body.data.items.find((i: { employeeId: string }) => i.employeeId === ids.e2).id;

      // Stale version recalculate -> 409
      const staleRecalc = await hr.post(`/payroll/runs/${ids.runHO}/recalculate`, { version: 1 });
      expect(staleRecalc.status).toBe(409);
      expect(staleRecalc.body.error.code).toBe('VERSION_MISMATCH');
    });

    it('refuses self-approval, approves via second approver, freezes payroll_items via DB trigger, publishes payroll.approved outbox (I4), and marks paid', async () => {
      const hr = await as('hrmgr');
      const approver = await as('approver');

      // Self-approval refused (403 SELF_APPROVAL)
      const selfApp = await hr.post(`/payroll/runs/${ids.runHO}/approve`, { version: 2 });
      expect(selfApp.status).toBe(403);
      expect(selfApp.body.error.code).toBe('SELF_APPROVAL');

      // Second approver approves
      const approved = await approver.post(`/payroll/runs/${ids.runHO}/approve`, {
        version: 2,
        comment: 'Verified totals',
      });
      expect(approved.status).toBe(200);
      expect(approved.body.data.status).toBe('approved');
      expect(approved.body.data.postingStatus).toBe('pending');
      expect(approved.body.data.approvedBy).toBe(ids.approver);
      expect(approved.body.data.approvedAt).toBeTruthy();

      // Recalculating an approved run is rejected (409 RUN_NOT_DRAFT)
      const recalcApproved = await hr.post(`/payroll/runs/${ids.runHO}/recalculate`, {
        version: approved.body.data.version,
      });
      expect(recalcApproved.status).toBe(409);
      expect(recalcApproved.body.error.code).toBe('RUN_NOT_DRAFT');

      // DB trigger `payroll_items_frozen_upd` MUST reject direct UPDATE and DELETE on approved payslips!
      await expect(
        owner.$executeRaw`UPDATE payroll_items SET bonus_pay = 999999 WHERE id = ${ids.payslip1}`,
      ).rejects.toThrow(/immutable once the payroll run is approved or paid/i);

      await expect(
        owner.$executeRaw`DELETE FROM payroll_items WHERE id = ${ids.payslip1}`,
      ).rejects.toThrow(/immutable once the payroll run is approved or paid/i);

      // Verify `payroll.approved` outbox event (Integration I4) was published atomically
      const outboxEvents = await owner.outboxEvent.findMany({
        where: { companyId: A, type: 'payroll.approved' },
        orderBy: { createdAt: 'desc' },
      });
      expect(outboxEvents.length).toBeGreaterThanOrEqual(1);
      const evPayload = outboxEvents[0]!.payload as Record<string, unknown>;
      expect(evPayload.runId).toBe(ids.runHO);
      expect(evPayload.runNo).toBe(approved.body.data.runNo);
      expect(evPayload.year).toBe(RUN_YEAR);
      expect(evPayload.month).toBe(RUN_MONTH);
      expect(evPayload.payDate).toBe(RUN_PAY_DATE);
      expect(evPayload.totalGross).toBe(approved.body.data.totalGross);
      expect(evPayload.totalDeductions).toBe(approved.body.data.totalDeductions);
      expect(evPayload.totalNet).toBe(approved.body.data.totalNet);
      expect(evPayload.totalEmployerContrib).toBe(approved.body.data.totalEmployerContrib);
      expect(evPayload.currency).toBe('LKR');

      // Finance Manager lacks `payroll.post` -> 403; HR Manager has `payroll.post` -> 200
      const fin = await as('finmgr');
      expect((await fin.post(`/payroll/runs/${ids.runHO}/mark-paid`, { version: approved.body.data.version })).status).toBe(403);

      const paid = await hr.post(`/payroll/runs/${ids.runHO}/mark-paid`, {
        version: approved.body.data.version,
        paymentReference: 'BANK-BATCH-001',
      });
      expect(paid.status).toBe(200);
      expect(paid.body.data.status).toBe('paid');
    });
  });

  describe('Self-service my-payslips visibility', () => {
    it('shows employee ONLY their own approved/paid payslips and hides others (404)', async () => {
      const emp1 = await as('emp1');
      const list = await emp1.get('/payroll/my-payslips');
      expect(list.status).toBe(200);
      expect(list.body.data).toHaveLength(1);
      expect(list.body.data[0].id).toBe(ids.payslip1);

      const own = await emp1.get(`/payroll/my-payslips/${ids.payslip1}`);
      expect(own.status).toBe(200);
      expect(own.body.data.employeeId).toBe(ids.e1);

      // Cannot view e2's payslip -> 404
      expect((await emp1.get(`/payroll/my-payslips/${ids.payslip2}`)).status).toBe(404);

      // User with no linked employee record -> 404 NO_EMPLOYEE_RECORD
      const noemp = await as('noemp');
      const noRes = await noemp.get('/payroll/my-payslips');
      expect(noRes.status).toBe(404);
      expect(noRes.body.error.code).toBe('NO_EMPLOYEE_RECORD');
    });
  });

  describe('Workflow approval & rejection flow', () => {
    it('submits payroll run to workflow engine, blocks direct approve while pending, and approves via workflow inbox', async () => {
      const admin = await as('admin');
      const hr = await as('hrmgr');
      const approver = await as('approver');

      // Define a 1-step workflow for `payroll_run`
      const wfDef = await admin.post('/workflows/definitions', {
        entityType: 'payroll_run',
        name: 'Payroll Run Sign-off',
        steps: [{ name: 'HR Approver', approverType: 'user', approverId: ids.approver }],
      });
      expect(wfDef.status).toBe(201);

      // Create draft run for WF_YEAR/WF_MONTH
      const created = await hr.post('/payroll/runs', {
        year: WF_YEAR,
        month: WF_MONTH,
        payDate: WF_PAY_DATE,
        branchId: ids.branchHO,
      });
      expect(created.status).toBe(201);
      const runId = created.body.data.id as string;

      // Submit to workflow -> pending_approval
      const sub = await hr.post(`/payroll/runs/${runId}/submit`, { version: 1, comment: 'Ready for review' });
      expect(sub.status).toBe(200);
      expect(sub.body.data.status).toBe('pending_approval');
      expect(sub.body.data.workflowInstanceId).toBeTruthy();
      const wfInstId = sub.body.data.workflowInstanceId as string;

      // Direct approve blocked while workflow is pending (409 WORKFLOW_APPROVAL_REQUIRED)
      const directAttempt = await approver.post(`/payroll/runs/${runId}/approve`, { version: sub.body.data.version });
      expect(directAttempt.status).toBe(409);
      expect(directAttempt.body.error.code).toBe('WORKFLOW_APPROVAL_REQUIRED');

      // Approve via workflow engine
      const act = await approver.post(`/workflows/instances/${wfInstId}/act`, {
        decision: 'approve',
        comment: 'Approved in workflow',
      });
      expect(act.status).toBe(200);

      // Run is now approved & postingStatus is pending
      const after = await hr.get(`/payroll/runs/${runId}`);
      expect(after.status).toBe(200);
      expect(after.body.data.status).toBe('approved');
      expect(after.body.data.postingStatus).toBe('pending');
      expect(after.body.data.approvedBy).toBe(ids.approver);

      // Rejection flow: create run for REJ_YEAR/REJ_MONTH, submit, reject -> returns to draft -> cancel
      const rejCreated = await hr.post('/payroll/runs', {
        year: REJ_YEAR,
        month: REJ_MONTH,
        payDate: REJ_PAY_DATE,
        branchId: ids.branchHO,
      });
      expect(rejCreated.status).toBe(201);
      const rejRunId = rejCreated.body.data.id as string;

      const rejSub = await hr.post(`/payroll/runs/${rejRunId}/submit`, { version: 1 });
      expect(rejSub.status).toBe(200);
      const rejAct = await approver.post(`/workflows/instances/${rejSub.body.data.workflowInstanceId}/act`, {
        decision: 'reject',
        comment: 'Needs adjustment',
      });
      expect(rejAct.status).toBe(200);

      const afterRej = await hr.get(`/payroll/runs/${rejRunId}`);
      expect(afterRej.status).toBe(200);
      expect(afterRej.body.data.status).toBe('draft');

      const cancelled = await hr.post(`/payroll/runs/${rejRunId}/cancel`, {
        version: afterRej.body.data.version,
        reason: 'Superseded',
      });
      expect(cancelled.status).toBe(200);
      expect(cancelled.body.data.status).toBe('cancelled');
    });
  });

  describe('Branch scoping, cross-company isolation & audit chain', () => {
    it('enforces branch scoping on runs and payslips', async () => {
      const bmgr = await as('branchmgr');

      // Cannot see HO run or HO payslip (404)
      expect((await bmgr.get(`/payroll/runs/${ids.runHO}`)).status).toBe(404);
      expect((await bmgr.get(`/payroll/payslips/${ids.payslip1}`)).status).toBe(404);

      // Can create and view run for own Branch 1
      const bRun = await bmgr.post('/payroll/runs', {
        year: RUN_YEAR,
        month: RUN_MONTH,
        payDate: RUN_PAY_DATE,
        branchId: ids.branchB1,
      });
      expect(bRun.status).toBe(201);
      expect(bRun.body.data.items).toHaveLength(1);
      expect(bRun.body.data.items[0].employeeId).toBe(ids.eB1);

      // Cannot create a run for HO branch (404)
      const forbiddenBranch = await bmgr.post('/payroll/runs', {
        year: RUN_YEAR,
        month: RUN_MONTH,
        payDate: RUN_PAY_DATE,
        branchId: ids.branchHO,
      });
      expect(forbiddenBranch.status).toBe(404);
    });

    it('isolates companies via tenant context and PostgreSQL RLS', async () => {
      const outsider = await as('outsider');

      expect((await outsider.get('/payroll/components')).body.data).toHaveLength(0);
      expect((await outsider.get('/payroll/structures')).body.data).toHaveLength(0);
      expect((await outsider.get('/payroll/statutory-rules')).body.data).toHaveLength(0);
      expect((await outsider.get('/payroll/runs')).body.data).toHaveLength(0);
      expect((await outsider.get(`/payroll/runs/${ids.runHO}`)).status).toBe(404);
      expect((await outsider.get(`/payroll/payslips/${ids.payslip1}`)).status).toBe(404);

      // Verify PostgreSQL RLS directly via PrismaService.withTenant
      const prisma = app.get(PrismaService);
      const countInB = await prisma.withTenant({ companyId: B }, (tx) => tx.payrollRun.count());
      expect(countInB).toBe(0);
    });

    it('maintains a valid tamper-evident audit hash chain', async () => {
      const audit = app.get(AuditService);
      const verify = await audit.verifyChain(A);
      expect(verify.ok).toBe(true);
    });
  });
});
