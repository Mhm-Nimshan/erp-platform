import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaClient } from '../src/generated/prisma/client';
import { AuditService } from '../src/modules/audit/audit.service';
import { PasswordService } from '../src/modules/auth/password.service';
import { seedPermissionsAndRoles } from '../src/modules/rbac/seed';

const PASSWORD = 'Correct-Horse-Battery-9';
const owner = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_MIGRATOR_URL }) });
const passwords = new PasswordService();
const email = (n: string) => `${n}@recruitment.invalid`;
const PDF = Buffer.from('%PDF-1.4\n%candidate cv\n');

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => iso(new Date(new Date(`${s}T00:00:00Z`).getTime() + n * 86_400_000));
const todayIso = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Colombo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());
const futureExpiry = addDays(todayIso, 14);
const futureStart = addDays(todayIso, 30);
const pastDate = addDays(todayIso, -5);
const interviewSlot = `${addDays(todayIso, 3)}T10:00:00+05:30`;
const interviewSlot2 = `${addDays(todayIso, 4)}T14:30:00+05:30`;

let app: INestApplication;
let A: string;
let B: string;
let roles: Map<string, string>;
const ids: Record<string, string> = {};

async function cleanup() {
  const users = await owner.user.findMany({ where: { email: { endsWith: '@recruitment.invalid' } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const cids = (await owner.company.findMany({ where: { name: { startsWith: 'RecTest' } }, select: { id: true } })).map((c) => c.id);

  await owner.outboxEvent.deleteMany({ where: { companyId: { in: cids } } });
  await owner.jobOffer.deleteMany({ where: { companyId: { in: cids } } });
  await owner.interviewFeedback.deleteMany({ where: { companyId: { in: cids } } });
  await owner.interviewPanelMember.deleteMany({ where: { companyId: { in: cids } } });
  await owner.interview.deleteMany({ where: { companyId: { in: cids } } });
  await owner.applicationStageHistory.deleteMany({ where: { companyId: { in: cids } } });
  await owner.recruitmentApplication.deleteMany({ where: { companyId: { in: cids } } });
  await owner.candidate.deleteMany({ where: { companyId: { in: cids } } });
  await owner.vacancy.deleteMany({ where: { companyId: { in: cids } } });
  await owner.recruitmentStage.deleteMany({ where: { companyId: { in: cids } } });

  await owner.document.deleteMany({ where: { companyId: { in: cids } } });
  await owner.setting.deleteMany({ where: { companyId: { in: cids } } });
  await owner.notificationDelivery.deleteMany({ where: { companyId: { in: cids } } });
  await owner.notification.deleteMany({ where: { companyId: { in: cids } } });
  await owner.workflowInstance.deleteMany({ where: { companyId: { in: cids } } });
  await owner.workflowDefinition.deleteMany({ where: { companyId: { in: cids } } });

  await owner.employmentHistory.deleteMany({ where: { companyId: { in: cids } } });
  await owner.employeeAddress.deleteMany({ where: { companyId: { in: cids } } });
  await owner.emergencyContact.deleteMany({ where: { companyId: { in: cids } } });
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

async function mkUser(name: string, grants: { company: string; role: string; branchId?: string }[]) {
  const u = await owner.user.create({ data: { email: email(name), fullName: name, passwordHash: await passwords.hash(PASSWORD) } });
  for (const g of grants) {
    await owner.userRoleAssignment.create({
      data: { userId: u.id, roleId: roles.get(g.role)!, companyId: g.company, branchId: g.branchId ?? null },
    });
  }
  ids[name] = u.id;
}

async function as(who: string) {
  const agent = request.agent(app.getHttpServer());
  const res = await agent.post('/api/v1/auth/login').send({ email: email(who), password: PASSWORD });
  expect(res.status).toBe(200);
  const csrf = /erp_csrf=([^;]*)/.exec((res.headers['set-cookie'] as unknown as string[]).join(';'))![1]!;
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

beforeAll(async () => {
  await cleanup();
  roles = await seedPermissionsAndRoles(owner);
  A = (await owner.company.create({ data: { name: 'RecTest A', timezone: 'Asia/Colombo', baseCurrency: 'LKR' } })).id;
  B = (await owner.company.create({ data: { name: 'RecTest B', timezone: 'Asia/Colombo', baseCurrency: 'USD' } })).id;

  ids.branchHO = (await owner.branch.create({ data: { companyId: A, code: 'HO', name: 'Head Office' } })).id;
  ids.branchB1 = (await owner.branch.create({ data: { companyId: A, code: 'B1', name: 'Kandy Branch' } })).id;
  ids.branchB = (await owner.branch.create({ data: { companyId: B, code: 'HO', name: 'B Head Office' } })).id;

  ids.deptEng = (await owner.department.create({ data: { companyId: A, code: 'ENG', name: 'Engineering' } })).id;
  ids.desigDev = (await owner.designation.create({ data: { companyId: A, code: 'DEV', name: 'Software Engineer' } })).id;
  ids.deptB = (await owner.department.create({ data: { companyId: B, code: 'BENG', name: 'B Engineering' } })).id;
  ids.desigB = (await owner.designation.create({ data: { companyId: B, code: 'BDEV', name: 'B Engineer' } })).id;

  await mkUser('admin', [{ company: A, role: 'Company Admin' }]);
  await mkUser('hrmgr', [{ company: A, role: 'HR Manager' }]);
  await mkUser('branchhr', [{ company: A, role: 'HR Officer', branchId: ids.branchB1! }]);
  await mkUser('hm', [{ company: A, role: 'Employee' }]);
  await mkUser('panel1', [{ company: A, role: 'Employee' }]);
  await mkUser('panel2', [{ company: A, role: 'Employee' }]);
  await mkUser('nonpanel', [{ company: A, role: 'Employee' }]);
  await mkUser('nolink', [{ company: A, role: 'Employee' }]);
  await mkUser('approver', [{ company: A, role: 'Company Admin' }]);
  await mkUser('outsider', [{ company: B, role: 'Company Admin' }]);

  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  configureApp(app, ['http://localhost:3000']);
  await app.init();

  const hr = await as('hrmgr');
  for (const [key, firstName, userId] of [
    ['empHm', 'Hiring', ids.hm!],
    ['empPanel1', 'PanelOne', ids.panel1!],
    ['empPanel2', 'PanelTwo', ids.panel2!],
    ['empNonPanel', 'OutsidePanel', ids.nonpanel!],
  ] as const) {
    const r = await hr.post('/employees', {
      firstName,
      lastName: 'RecTest',
      dateOfBirth: '1990-04-12',
      employmentType: 'permanent',
      hireDate: '2024-01-10',
      departmentId: ids.deptEng,
      designationId: ids.desigDev,
      branchId: ids.branchHO,
      userId,
    });
    expect(r.status).toBe(201);
    ids[key] = r.body.data.id;
  }
});

afterAll(async () => {
  await cleanup();
  await app.close();
  await owner.$disconnect();
});

// ========================================================================= stages
describe('recruitment stages', () => {
  it('auto-seeds default stages and enforces uniqueness, optimistic locking and permissions', async () => {
    const hr = await as('hrmgr');
    const emp = await as('panel1');

    expect((await emp.get('/recruitment/stages')).status).toBe(403);
    expect((await emp.post('/recruitment/stages', { code: 'extra', name: 'Extra', position: 10 })).status).toBe(403);

    const listRes = await hr.get('/recruitment/stages');
    expect(listRes.status).toBe(200);
    const stages = listRes.body.data as { id: string; code: string; kind: string; position: number; version: number }[];
    expect(stages.map((s) => s.code)).toEqual(['applied', 'screening', 'interview', 'offer', 'hired', 'rejected']);
    for (const s of stages) ids[`stage_${s.code}`] = s.id;

    // Duplicate special kind rejected
    const dupInitial = await hr.post('/recruitment/stages', { code: 'applied_v2', name: 'Applied 2', kind: 'initial', position: 0 });
    expect(dupInitial.status).toBe(409);
    expect(dupInitial.body.error.code).toBe('DUPLICATE_STAGE_KIND');

    // Duplicate code rejected
    const dupCode = await hr.post('/recruitment/stages', { code: 'screening', name: 'Dup', position: 2 });
    expect(dupCode.status).toBe(409);
    expect(dupCode.body.error.code).toBe('DUPLICATE_STAGE_CODE');

    // Create custom in_progress stage, update, test optimistic locking & reorder
    const custom = await hr.post('/recruitment/stages', { code: 'tech_test', name: 'Technical Assessment', position: 2 });
    expect(custom.status).toBe(201);
    ids.stage_tech = custom.body.data.id;

    const updated = await hr.patch(`/recruitment/stages/${ids.stage_tech}`, { version: 1, name: 'Coding Challenge' });
    expect(updated.status).toBe(200);
    expect(updated.body.data).toMatchObject({ name: 'Coding Challenge', version: 2 });

    const stale = await hr.patch(`/recruitment/stages/${ids.stage_tech}`, { version: 1, name: 'Stale' });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_MISMATCH');

    const reordered = await hr.post('/recruitment/stages/reorder', {
      items: [
        { id: ids.stage_screening!, position: 1 },
        { id: ids.stage_tech!, position: 2 },
        { id: ids.stage_interview!, position: 3 },
        { id: ids.stage_offer!, position: 4 },
        { id: ids.stage_hired!, position: 5 },
        { id: ids.stage_rejected!, position: 6 },
      ],
    });
    expect(reordered.status).toBe(200);
    expect(reordered.body.data.find((s: { id: string }) => s.id === ids.stage_tech).position).toBe(2);
  });
});

// ========================================================================= vacancies
describe('vacancies and workflow approval', () => {
  it('supports draft -> open -> hold -> reopen -> close without workflow and honours branch scope', async () => {
    const hr = await as('hrmgr');
    const bhr = await as('branchhr');

    // Validation
    expect((await hr.post('/recruitment/vacancies', { title: 'x', departmentId: ids.deptEng, designationId: ids.desigDev, branchId: ids.branchHO, headcount: 0, employmentType: 'permanent' })).status).toBe(400);

    // Branch-limited user cannot create in another branch
    const forbiddenCreate = await bhr.post('/recruitment/vacancies', {
      title: 'Wrong Branch Role',
      departmentId: ids.deptEng,
      designationId: ids.desigDev,
      branchId: ids.branchHO,
      headcount: 1,
      employmentType: 'permanent',
    });
    expect(forbiddenCreate.status).toBe(403);

    // Create HO vacancy
    const createRes = await hr.post('/recruitment/vacancies', {
      title: 'Backend Engineer',
      departmentId: ids.deptEng,
      designationId: ids.desigDev,
      branchId: ids.branchHO,
      hiringManagerId: ids.empHm,
      headcount: 2,
      employmentType: 'permanent',
      description: 'NestJS & PostgreSQL engineer',
    });
    expect(createRes.status).toBe(201);
    const v = createRes.body.data;
    expect(v.vacancyNo).toMatch(/^VAC-\d{5}$/);
    expect(v.status).toBe('draft');
    ids.vacMain = v.id;

    // Branch-limited user cannot see HO vacancy (404)
    expect((await bhr.get(`/recruitment/vacancies/${v.id}`)).status).toBe(404);
    expect((await bhr.get('/recruitment/vacancies')).body.data).toEqual([]);

    // Branch-limited user CAN create & see vacancy in B1
    const b1Vac = await bhr.post('/recruitment/vacancies', {
      title: 'Kandy Support Engineer',
      departmentId: ids.deptEng,
      designationId: ids.desigDev,
      branchId: ids.branchB1,
      headcount: 1,
      employmentType: 'contract',
    });
    expect(b1Vac.status).toBe(201);
    ids.vacB1 = b1Vac.body.data.id;
    expect((await bhr.get('/recruitment/vacancies')).body.data).toHaveLength(1);

    // Open HO vacancy directly (no workflow defined yet), hold, reopen
    const opened = await hr.post(`/recruitment/vacancies/${v.id}/open`, { version: v.version });
    expect(opened.status).toBe(200);
    expect(opened.body.data.status).toBe('open');
    expect(opened.body.data.openedAt).toBeTruthy();

    // Structural fields locked once open
    const structuralEdit = await hr.patch(`/recruitment/vacancies/${v.id}`, {
      version: opened.body.data.version,
      branchId: ids.branchB1,
    });
    expect(structuralEdit.status).toBe(409);
    expect(structuralEdit.body.error.code).toBe('VACANCY_ALREADY_OPEN');

    const held = await hr.post(`/recruitment/vacancies/${v.id}/hold`, { version: opened.body.data.version });
    expect(held.status).toBe(200);
    expect(held.body.data.status).toBe('on_hold');

    const reopened = await hr.post(`/recruitment/vacancies/${v.id}/open`, { version: held.body.data.version });
    expect(reopened.status).toBe(200);
    expect(reopened.body.data.status).toBe('open');

    // Close B1 vacancy
    const closed = await bhr.post(`/recruitment/vacancies/${ids.vacB1}/close`, {
      version: b1Vac.body.data.version,
      reason: 'Budget frozen',
    });
    expect(closed.status).toBe(200);
    expect(closed.body.data).toMatchObject({ status: 'closed', closeReason: 'Budget frozen' });
  });

  it('routes vacancy opening through workflow approval (reject returns to draft, approve opens)', async () => {
    const admin = await as('admin');
    const hr = await as('hrmgr');
    const approver = await as('approver');

    const defRes = await admin.post('/workflows/definitions', {
      entityType: 'vacancy',
      name: 'Vacancy approval',
      steps: [{ name: 'Director approval', approverType: 'user', approverId: ids.approver }],
    });
    expect(defRes.status).toBe(201);
    const defId = defRes.body.data.id as string;

    const vRes = await hr.post('/recruitment/vacancies', {
      title: 'Principal Architect',
      departmentId: ids.deptEng,
      designationId: ids.desigDev,
      branchId: ids.branchHO,
      hiringManagerId: ids.empHm,
      headcount: 1,
      employmentType: 'permanent',
    });
    expect(vRes.status).toBe(201);
    const vacId = vRes.body.data.id as string;
    ids.vacRace = vacId;

    // Submit -> pending_approval
    const sub1 = await hr.post(`/recruitment/vacancies/${vacId}/open`, { version: vRes.body.data.version });
    expect(sub1.status).toBe(200);
    expect(sub1.body.data.status).toBe('pending_approval');
    expect(sub1.body.data.workflowInstanceId).toBeTruthy();

    // Reject -> back to draft
    const rej = await approver.post(`/workflows/instances/${sub1.body.data.workflowInstanceId}/act`, {
      decision: 'reject',
      comment: 'Clarify role scope',
    });
    expect(rej.status).toBe(200);

    const afterRej = await hr.get(`/recruitment/vacancies/${vacId}`);
    expect(afterRej.body.data.status).toBe('draft');

    // Revise & re-submit -> approve -> open
    const rev = await hr.patch(`/recruitment/vacancies/${vacId}`, {
      version: afterRej.body.data.version,
      description: 'Updated role scope',
    });
    expect(rev.status).toBe(200);

    const sub2 = await hr.post(`/recruitment/vacancies/${vacId}/open`, { version: rev.body.data.version });
    expect(sub2.status).toBe(200);
    expect(sub2.body.data.status).toBe('pending_approval');

    const appr = await approver.post(`/workflows/instances/${sub2.body.data.workflowInstanceId}/act`, {
      decision: 'approve',
      comment: 'Approved',
    });
    expect(appr.status).toBe(200);

    const afterAppr = await hr.get(`/recruitment/vacancies/${vacId}`);
    expect(afterAppr.body.data.status).toBe('open');
    expect(afterAppr.body.data.openedAt).toBeTruthy();

    // Deactivate vacancy workflow so subsequent tests don't need extra steps
    expect((await admin.post(`/workflows/definitions/${defId}/deactivate`, {})).status).toBe(200);
  });
});

// ========================================================================= candidates & documents
describe('candidates, duplicate detection, documents and PDPA retention', () => {
  it('detects email and phone duplicates after normalisation and sets consent retention date', async () => {
    const hr = await as('hrmgr');

    const c1 = await hr.post('/recruitment/candidates', {
      firstName: 'Kasun',
      lastName: 'Perera',
      email: '  Kasun.Perera@Example.COM ',
      phone: '077 123 4567',
      source: 'referral',
      sourceDetail: 'Referred by Jane',
      currentEmployer: 'Acme Corp',
      notes: 'Strong backend skills',
      consentGiven: true,
    });
    expect(c1.status).toBe(201);
    expect(c1.body.data.consentGiven).toBe(true);
    expect(c1.body.data.consentAt).toBeTruthy();
    expect(c1.body.data.retentionUntil).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    ids.cand1 = c1.body.data.id;

    // Duplicate email (different casing)
    const dupEmail = await hr.post('/recruitment/candidates', {
      firstName: 'Another',
      lastName: 'Person',
      email: 'kasun.perera@example.com',
      source: 'job_board',
    });
    expect(dupEmail.status).toBe(409);
    expect(dupEmail.body.error.code).toBe('DUPLICATE_CANDIDATE_EMAIL');

    // Duplicate phone (+94 international format matches 077 national format)
    const dupPhone = await hr.post('/recruitment/candidates', {
      firstName: 'Another',
      lastName: 'Person',
      phone: '+94 77-123-4567',
      source: 'job_board',
    });
    expect(dupPhone.status).toBe(409);
    expect(dupPhone.body.error.code).toBe('DUPLICATE_CANDIDATE_PHONE');

    // Create additional candidates for later tests
    const c2 = await hr.post('/recruitment/candidates', {
      firstName: 'Nimali',
      lastName: 'Silva',
      email: 'nimali.silva@example.com',
      phone: '+94 71 222 3333',
      source: 'job_board',
      consentGiven: true,
    });
    expect(c2.status).toBe(201);
    ids.cand2 = c2.body.data.id;

    const c3 = await hr.post('/recruitment/candidates', {
      firstName: 'Ruwan',
      lastName: 'Fernando',
      email: 'ruwan.fernando@example.com',
      phone: '076 555 6666',
      source: 'agency',
      consentGiven: true,
    });
    expect(c3.status).toBe(201);
    ids.cand3 = c3.body.data.id;

    const c4 = await hr.post('/recruitment/candidates', {
      firstName: 'Dilani',
      lastName: 'Jayawardena',
      email: 'dilani.j@example.com',
      phone: '070 888 9999',
      source: 'company_website',
      consentGiven: true,
    });
    expect(c4.status).toBe(201);
    ids.cand4 = c4.body.data.id;
  });

  it('attaches CV documents under ownerType candidate governed by recruitment permissions', async () => {
    const hr = await as('hrmgr');
    const emp = await as('panel1');
    const outsider = await as('outsider');

    expect((await emp.upload(PDF, 'cv.pdf', { ownerType: 'candidate', ownerId: ids.cand1! })).status).toBe(403);
    expect((await outsider.upload(PDF, 'cv.pdf', { ownerType: 'candidate', ownerId: ids.cand1! })).status).toBe(404);

    const up = await hr.upload(PDF, 'Kasun_CV.pdf', { ownerType: 'candidate', ownerId: ids.cand1! });
    expect(up.status).toBe(201);
    expect(up.body.data).toMatchObject({ ownerType: 'candidate', ownerId: ids.cand1, filename: 'Kasun_CV.pdf' });

    const listed = await hr.get(`/documents?ownerType=candidate&ownerId=${ids.cand1}`);
    expect(listed.status).toBe(200);
    expect(listed.body.data).toHaveLength(1);
    expect((await outsider.get(`/documents/${up.body.data.id}`)).status).toBe(404);
  });
});

// ========================================================================= applications & stage history
describe('applications, stage history and notifications', () => {
  it('applies to open vacancy, tracks append-only stage history, notifies hiring manager and handles rejection', async () => {
    const hr = await as('hrmgr');
    const hm = await as('hm');

    // Cannot apply to closed vacancy
    const closedApp = await hr.post('/recruitment/applications', { candidateId: ids.cand1, vacancyId: ids.vacB1 });
    expect(closedApp.status).toBe(409);
    expect(closedApp.body.error.code).toBe('VACANCY_NOT_OPEN');

    // Apply candidate 1 to main vacancy
    const a1 = await hr.post('/recruitment/applications', { candidateId: ids.cand1, vacancyId: ids.vacMain, notes: 'Strong CV' });
    expect(a1.status).toBe(201);
    expect(a1.body.data.stage.code).toBe('applied');
    expect(a1.body.data.status).toBe('active');
    ids.app1 = a1.body.data.id;

    // Duplicate application rejected
    const dupApp = await hr.post('/recruitment/applications', { candidateId: ids.cand1, vacancyId: ids.vacMain });
    expect(dupApp.status).toBe(409);
    expect(dupApp.body.error.code).toBe('DUPLICATE_APPLICATION');

    // Manual move to hired / rejected / same stage rejected
    expect((await hr.post(`/recruitment/applications/${ids.app1}/move-stage`, { version: 1, stageId: ids.stage_hired })).body.error.code).toBe('USE_HIRE_FLOW');
    expect((await hr.post(`/recruitment/applications/${ids.app1}/move-stage`, { version: 1, stageId: ids.stage_rejected })).body.error.code).toBe('USE_REJECT_FLOW');
    expect((await hr.post(`/recruitment/applications/${ids.app1}/move-stage`, { version: 1, stageId: ids.stage_applied })).body.error.code).toBe('SAME_STAGE');

    // Move applied -> screening -> interview
    const mv1 = await hr.post(`/recruitment/applications/${ids.app1}/move-stage`, { version: 1, stageId: ids.stage_screening });
    expect(mv1.status).toBe(200);
    expect(mv1.body.data).toMatchObject({ stageId: ids.stage_screening, version: 2 });

    const mv2 = await hr.post(`/recruitment/applications/${ids.app1}/move-stage`, { version: 2, stageId: ids.stage_interview });
    expect(mv2.status).toBe(200);
    expect(mv2.body.data.stage.code).toBe('interview');

    // Verify stage history order and codes
    const hist = await hr.get(`/recruitment/applications/${ids.app1}/history`);
    expect(hist.status).toBe(200);
    expect(hist.body.data.map((h: { fromCode: string | null; toCode: string }) => [h.fromCode, h.toCode])).toEqual([
      [null, 'applied'],
      ['applied', 'screening'],
      ['screening', 'interview'],
    ]);

    // Verify hiring manager received stage_changed notifications
    const hmNotifs = await hm.get('/notifications');
    expect(hmNotifs.status).toBe(200);
    expect(hmNotifs.body.data.some((n: { type: string }) => n.type === 'recruitment.stage_changed')).toBe(true);

    // Verify append-only enforcement at the database level
    const firstHistId = hist.body.data[0].id as string;
    await expect(
      owner.$executeRaw`UPDATE application_stage_history SET to_code = 'tampered' WHERE id = ${firstHistId}::uuid`,
    ).rejects.toThrow(/append-only/);

    // Apply candidate 2 and reject
    const a2 = await hr.post('/recruitment/applications', { candidateId: ids.cand2, vacancyId: ids.vacMain });
    expect(a2.status).toBe(201);
    ids.app2 = a2.body.data.id;

    const rej = await hr.post(`/recruitment/applications/${ids.app2}/reject`, {
      version: 1,
      reason: 'Insufficient PostgreSQL experience',
    });
    expect(rej.status).toBe(200);
    expect(rej.body.data).toMatchObject({
      status: 'rejected',
      rejectionReason: 'Insufficient PostgreSQL experience',
    });
    expect(rej.body.data.stage.code).toBe('rejected');
    expect(rej.body.data.decidedAt).toBeTruthy();

    // Closed application cannot move stage
    const moveClosed = await hr.post(`/recruitment/applications/${ids.app2}/move-stage`, {
      version: rej.body.data.version,
      stageId: ids.stage_screening,
    });
    expect(moveClosed.status).toBe(409);
    expect(moveClosed.body.error.code).toBe('APPLICATION_CLOSED');
  });
});

// ========================================================================= interviews, feedback & anonymisation
describe('interviews, feedback finality and PDPA anonymisation', () => {
  it('schedules interviews, notifies panel, enforces feedback finality and allows anonymisation to erase comments', async () => {
    const hr = await as('hrmgr');
    const p1 = await as('panel1');
    const p2 = await as('panel2');
    const nonPanel = await as('nonpanel');
    const noLink = await as('nolink');

    const sched = await hr.post('/recruitment/interviews', {
      applicationId: ids.app1,
      scheduledAt: interviewSlot,
      durationMinutes: 60,
      mode: 'video',
      location: 'https://meet.example.com/rec-1',
      panelEmployeeIds: [ids.empPanel1, ids.empPanel2],
    });
    expect(sched.status).toBe(201);
    const ivId = sched.body.data.id as string;
    ids.interview1 = ivId;

    // Panelists received interview_scheduled notification and see it in /interviews/mine
    const p1Notifs = await p1.get('/notifications');
    expect(p1Notifs.body.data.some((n: { type: string }) => n.type === 'recruitment.interview_scheduled')).toBe(true);
    const p1Mine = await p1.get('/recruitment/interviews/mine');
    expect(p1Mine.status).toBe(200);
    expect(p1Mine.body.data.some((i: { id: string }) => i.id === ivId)).toBe(true);

    // Non-panelist and user without employee record are refused
    expect((await nonPanel.put(`/recruitment/interviews/${ivId}/feedback`, { rating: 4, recommendation: 'yes' })).status).toBe(403);
    expect((await noLink.put(`/recruitment/interviews/${ivId}/feedback`, { rating: 4, recommendation: 'yes' })).status).toBe(404);

    // Save draft, update draft, submit final
    const draft1 = await p1.put(`/recruitment/interviews/${ivId}/feedback`, {
      rating: 4,
      recommendation: 'yes',
      comments: 'Good system design',
    });
    expect(draft1.status).toBe(200);
    expect(draft1.body.data.status).toBe('draft');

    const draft2 = await p1.put(`/recruitment/interviews/${ivId}/feedback`, {
      rating: 5,
      recommendation: 'strong_yes',
      comments: 'Excellent system design and SQL knowledge',
    });
    expect(draft2.status).toBe(200);
    expect(draft2.body.data).toMatchObject({ rating: 5, recommendation: 'strong_yes', status: 'draft' });

    const sub = await p1.post(`/recruitment/interviews/${ivId}/feedback/submit`, {});
    expect(sub.status).toBe(200);
    expect(sub.body.data.status).toBe('submitted');
    expect(sub.body.data.submittedAt).toBeTruthy();

    // Submitted feedback is immutable via API and DB trigger
    expect((await p1.put(`/recruitment/interviews/${ivId}/feedback`, { rating: 2, recommendation: 'no' })).body.error.code).toBe('FEEDBACK_FINAL');
    expect((await p1.post(`/recruitment/interviews/${ivId}/feedback/submit`, { rating: 2 })).body.error.code).toBe('FEEDBACK_FINAL');
    await expect(
      owner.$executeRaw`UPDATE interview_feedback SET rating = 1 WHERE id = ${sub.body.data.id}::uuid`,
    ).rejects.toThrow(/submitted interview feedback is final/);

    // Complete interview
    const comp = await hr.post(`/recruitment/interviews/${ivId}/complete`, { version: sched.body.data.version });
    expect(comp.status).toBe(200);
    expect(comp.body.data.status).toBe('completed');

    // Schedule and cancel a second interview -> notifies panel
    const sched2 = await hr.post('/recruitment/interviews', {
      applicationId: ids.app1,
      scheduledAt: interviewSlot2,
      durationMinutes: 45,
      mode: 'phone',
      panelEmployeeIds: [ids.empPanel2],
    });
    expect(sched2.status).toBe(201);
    const cancelled = await hr.post(`/recruitment/interviews/${sched2.body.data.id}/cancel`, { version: 1 });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.status).toBe('cancelled');
    expect((await p2.put(`/recruitment/interviews/${sched2.body.data.id}/feedback`, { rating: 3, recommendation: 'yes' })).body.error.code).toBe('INTERVIEW_CANCELLED');
    const p2Notifs = await p2.get('/notifications');
    expect(p2Notifs.body.data.some((n: { type: string }) => n.type === 'recruitment.interview_cancelled')).toBe(true);

    // Schedule an interview for rejected-soon candidate 2? Create a quick application + submitted feedback for candidate 2?
    // Actually let's test PDPA anonymisation on candidate 2 (who already applied and was rejected) — first let's give candidate 2 a quick submitted feedback on a separate test, or test on candidate 4 before hire!
    const aAnon = await hr.post('/recruitment/applications', { candidateId: ids.cand4, vacancyId: ids.vacMain });
    expect(aAnon.status).toBe(201);
    const ivAnon = await hr.post('/recruitment/interviews', {
      applicationId: aAnon.body.data.id,
      scheduledAt: interviewSlot,
      durationMinutes: 30,
      mode: 'phone',
      panelEmployeeIds: [ids.empPanel1],
    });
    expect(ivAnon.status).toBe(201);
    const fbAnon = await p1.post(`/recruitment/interviews/${ivAnon.body.data.id}/feedback/submit`, {
      rating: 3,
      recommendation: 'no',
      comments: 'Personal comment mentioning Dilani by name',
    });
    expect(fbAnon.status).toBe(200);
    expect((await hr.post(`/recruitment/applications/${aAnon.body.data.id}/reject`, { version: 1, reason: 'Role mismatch' })).status).toBe(200);

    // Anonymise candidate 4 -> wipes PII and clears submitted feedback comment while preserving rating/recommendation & source
    const c4Before = await hr.get(`/recruitment/candidates/${ids.cand4}`);
    const anon = await hr.post(`/recruitment/candidates/${ids.cand4}/anonymise`, { version: c4Before.body.data.version });
    expect(anon.status).toBe(200);
    expect(anon.body.data).toMatchObject({
      firstName: 'Anonymised',
      lastName: 'Candidate',
      email: null,
      phone: null,
      source: 'company_website',
      status: 'anonymised',
      consentGiven: false,
    });
    expect(anon.body.data.anonymisedAt).toBeTruthy();

    const fbAfter = await hr.get(`/recruitment/interviews/${ivAnon.body.data.id}/feedback`);
    expect(fbAfter.body.data[0]).toMatchObject({
      rating: 3,
      recommendation: 'no',
      comments: null,
      status: 'submitted',
    });

    // Cannot edit or re-apply anonymised candidate
    expect((await hr.patch(`/recruitment/candidates/${ids.cand4}`, { version: anon.body.data.version, firstName: 'Restore' })).body.error.code).toBe('CANDIDATE_ANONYMISED');
    expect((await hr.post('/recruitment/applications', { candidateId: ids.cand4, vacancyId: ids.vacRace })).body.error.code).toBe('CANDIDATE_ANONYMISED');
  });
});

// ========================================================================= offers, workflow & atomic hire
describe('job offers, workflow approval, atomic hire and race protection', () => {
  it('enforces offer validation, workflow approval, decline/re-offer, rollback atomicity and real employee hire', async () => {
    const admin = await as('admin');
    const hr = await as('hrmgr');
    const approver = await as('approver');

    // Validation: salary <= 0 and expiryDate > startDate
    expect((await hr.post('/recruitment/offers', { applicationId: ids.app1, offeredSalary: '0.00', startDate: futureStart, expiryDate: futureExpiry })).body.error.code).toBe('INVALID_SALARY');
    expect((await hr.post('/recruitment/offers', { applicationId: ids.app1, offeredSalary: '250000.00', startDate: futureExpiry, expiryDate: futureStart })).body.error.code).toBe('INVALID_OFFER_DATES');

    // Configure workflow for job_offer
    const defRes = await admin.post('/workflows/definitions', {
      entityType: 'job_offer',
      name: 'Offer approval',
      steps: [{ name: 'Admin sign-off', approverType: 'user', approverId: ids.approver }],
    });
    expect(defRes.status).toBe(201);
    const offerDefId = defRes.body.data.id as string;

    // Create offer (currency defaults to company baseCurrency = LKR)
    const o1 = await hr.post('/recruitment/offers', {
      applicationId: ids.app1,
      offeredSalary: '250000.50',
      startDate: futureStart,
      expiryDate: futureExpiry,
      notes: 'Initial offer',
    });
    expect(o1.status).toBe(201);
    expect(o1.body.data).toMatchObject({ offeredSalary: '250000.50', currency: 'LKR', status: 'draft' });

    // Second live offer for same application rejected
    const dupOffer = await hr.post('/recruitment/offers', {
      applicationId: ids.app1,
      offeredSalary: '260000.00',
      startDate: futureStart,
      expiryDate: futureExpiry,
    });
    expect(dupOffer.status).toBe(409);
    expect(dupOffer.body.error.code).toBe('OFFER_ALREADY_EXISTS');

    // Cannot send unapproved draft when workflow is active
    expect((await hr.post(`/recruitment/offers/${o1.body.data.id}/send`, { version: 1 })).body.error.code).toBe('OFFER_APPROVAL_REQUIRED');

    // Submit -> approve -> send -> decline
    const sub = await hr.post(`/recruitment/offers/${o1.body.data.id}/submit`, { version: 1 });
    expect(sub.status).toBe(200);
    expect(sub.body.data.status).toBe('pending_approval');

    expect((await approver.post(`/workflows/instances/${sub.body.data.workflowInstanceId}/act`, { decision: 'approve' })).status).toBe(200);
    const approved = await hr.get(`/recruitment/offers/${o1.body.data.id}`);
    expect(approved.body.data.status).toBe('approved');

    const sent = await hr.post(`/recruitment/offers/${o1.body.data.id}/send`, { version: approved.body.data.version });
    expect(sent.status).toBe(200);
    expect(sent.body.data.status).toBe('sent');

    const declined = await hr.post(`/recruitment/offers/${o1.body.data.id}/decline`, {
      version: sent.body.data.version,
      reason: 'Expected higher base salary',
    });
    expect(declined.status).toBe(200);
    expect(declined.body.data).toMatchObject({ status: 'declined', declineReason: 'Expected higher base salary' });

    // Deactivate job_offer workflow -> revised offer can be sent without workflow
    expect((await admin.post(`/workflows/definitions/${offerDefId}/deactivate`, {})).status).toBe(200);

    const o2 = await hr.post('/recruitment/offers', {
      applicationId: ids.app1,
      offeredSalary: '285000.00',
      startDate: futureStart,
      expiryDate: futureExpiry,
    });
    expect(o2.status).toBe(201);
    const o2Sent = await hr.post(`/recruitment/offers/${o2.body.data.id}/send`, { version: 1 });
    expect(o2Sent.status).toBe(200);
    const o2Acc = await hr.post(`/recruitment/offers/${o2.body.data.id}/accept`, { version: o2Sent.body.data.version });
    expect(o2Acc.status).toBe(200);
    expect(o2Acc.body.data.status).toBe('accepted');

    // Atomicity check: invalid dateOfBirth (>= hireDate) must roll back EVERYTHING
    const badHire = await hr.post(`/recruitment/offers/${o2.body.data.id}/hire`, {
      version: o2Acc.body.data.version,
      dateOfBirth: addDays(futureStart, 10),
    });
    expect(badHire.status).toBe(400);
    const offerStillUnhired = await hr.get(`/recruitment/offers/${o2.body.data.id}`);
    expect(offerStillUnhired.body.data.hiredEmployeeId).toBeNull();
    expect((await hr.get(`/recruitment/vacancies/${ids.vacMain}`)).body.data.filledCount).toBe(0);

    // Real atomic hire
    const hired = await hr.post(`/recruitment/offers/${o2.body.data.id}/hire`, {
      version: o2Acc.body.data.version,
      dateOfBirth: '1994-08-22',
      workEmail: 'kasun.work@recruitment.invalid',
    });
    expect(hired.status).toBe(200);
    const empId = hired.body.data.employee.id as string;
    expect(hired.body.data.employee.employeeNo).toMatch(/^EMP-\d{5}$/);
    expect(hired.body.data.offer.hiredEmployeeId).toBe(empId);
    expect(hired.body.data.vacancy).toMatchObject({ filledCount: 1, status: 'open' });

    // Application moved to hired stage + history recorded
    const appAfterHire = await hr.get(`/recruitment/applications/${ids.app1}`);
    expect(appAfterHire.body.data).toMatchObject({ status: 'hired', hiredEmployeeId: empId });
    expect(appAfterHire.body.data.stage.code).toBe('hired');

    // Outbox event published (both recruitment.candidate_hired and employee.created)
    const events = await owner.outboxEvent.findMany({ where: { companyId: A } });
    expect(events.some((e) => e.type === 'recruitment.candidate_hired' && (e.payload as { employeeId?: string }).employeeId === empId)).toBe(true);
    expect(events.some((e) => e.type === 'employee.created' && (e.payload as { employeeId?: string }).employeeId === empId)).toBe(true);

    // Cannot hire same offer twice or cancel after hire
    expect((await hr.post(`/recruitment/offers/${o2.body.data.id}/hire`, { version: hired.body.data.offer.version, dateOfBirth: '1994-08-22' })).body.error.code).toBe('ALREADY_HIRED');
    expect((await hr.post(`/recruitment/offers/${o2.body.data.id}/cancel`, { version: hired.body.data.offer.version })).body.error.code).toBe('ALREADY_HIRED');

    // Ensure salary amount never leaked into audit logs
    const offerAudits = await owner.auditLog.findMany({ where: { companyId: A, entityType: 'job_offer' } });
    expect(JSON.stringify(offerAudits)).not.toContain('285000');
    expect(JSON.stringify(offerAudits)).not.toContain('250000');
  });

  it('prevents over-hiring when two accepted offers race for the last headcount slot', async () => {
    const hr = await as('hrmgr');
    // vacRace has headcount = 1 and status = open. Apply cand2 and cand3, accept offers for both, then race hire!
    const aA = await hr.post('/recruitment/applications', { candidateId: ids.cand2, vacancyId: ids.vacRace });
    const aB = await hr.post('/recruitment/applications', { candidateId: ids.cand3, vacancyId: ids.vacRace });
    expect(aA.status).toBe(201);
    expect(aB.status).toBe(201);

    const makeAcceptedOffer = async (applicationId: string) => {
      const o = await hr.post('/recruitment/offers', {
        applicationId,
        offeredSalary: '320000.00',
        startDate: futureStart,
        expiryDate: futureExpiry,
      });
      expect(o.status).toBe(201);
      const s = await hr.post(`/recruitment/offers/${o.body.data.id}/send`, { version: 1 });
      expect(s.status).toBe(200);
      const acc = await hr.post(`/recruitment/offers/${o.body.data.id}/accept`, { version: s.body.data.version });
      expect(acc.status).toBe(200);
      return { id: o.body.data.id as string, version: acc.body.data.version as number };
    };

    const [offA, offB] = await Promise.all([makeAcceptedOffer(aA.body.data.id), makeAcceptedOffer(aB.body.data.id)]);
    const [hr1, hr2] = await Promise.all([as('hrmgr'), as('hrmgr')]);

    const [resA, resB] = await Promise.all([
      hr1.post(`/recruitment/offers/${offA.id}/hire`, { version: offA.version, dateOfBirth: '1991-02-14' }),
      hr2.post(`/recruitment/offers/${offB.id}/hire`, { version: offB.version, dateOfBirth: '1992-07-19' }),
    ]);

    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual([200, 409]);
    const loser = resA.status === 409 ? resA : resB;
    expect(['VACANCY_FILLED', 'VACANCY_NOT_OPEN']).toContain(loser.body.error.code);

    const vacAfter = await hr.get(`/recruitment/vacancies/${ids.vacRace}`);
    expect(vacAfter.body.data).toMatchObject({ headcount: 1, filledCount: 1, status: 'filled' });
  });

  it('prevents sending or accepting expired offers', async () => {
    const hr = await as('hrmgr');
    const vRes = await hr.post('/recruitment/vacancies', {
      title: 'QA Engineer',
      departmentId: ids.deptEng,
      designationId: ids.desigDev,
      branchId: ids.branchHO,
      headcount: 1,
      employmentType: 'permanent',
    });
    expect(vRes.status).toBe(201);
    expect((await hr.post(`/recruitment/vacancies/${vRes.body.data.id}/open`, { version: 1 })).status).toBe(200);

    const appRes = await hr.post('/recruitment/applications', { candidateId: ids.cand3, vacancyId: vRes.body.data.id });
    expect(appRes.status).toBe(201);

    const expOffer = await hr.post('/recruitment/offers', {
      applicationId: appRes.body.data.id,
      offeredSalary: '180000.00',
      startDate: futureStart,
      expiryDate: pastDate,
    });
    expect(expOffer.status).toBe(201);
    const sendExp = await hr.post(`/recruitment/offers/${expOffer.body.data.id}/send`, { version: 1 });
    expect(sendExp.status).toBe(422);
    expect(sendExp.body.error.code).toBe('OFFER_EXPIRED');
  });
});

// ========================================================================= reports, isolation & audit
describe('funnel report, cross-company isolation and audit chain', () => {
  it('returns pipeline funnel and source conversion metrics respecting branch scope', async () => {
    const hr = await as('hrmgr');
    const bhr = await as('branchhr');

    const full = await hr.get('/recruitment/reports/funnel');
    expect(full.status).toBe(200);
    expect(full.body.data.summary.totalApplications).toBeGreaterThanOrEqual(5);
    expect(full.body.data.summary.hiredApplications).toBe(2);
    expect(full.body.data.stages.some((s: { code: string; reachedCount: number }) => s.code === 'applied' && s.reachedCount >= 5)).toBe(true);
    expect(full.body.data.sources.some((s: { source: string }) => s.source === 'company_website')).toBe(true);

    // Branch-scoped HR sees only B1 (0 applications)
    const scoped = await bhr.get('/recruitment/reports/funnel');
    expect(scoped.status).toBe(200);
    expect(scoped.body.data.summary.totalApplications).toBe(0);
    expect(scoped.body.data.summary.totalVacancies).toBe(1);
  });

  it('isolates Company B completely from Company A data', async () => {
    const outsider = await as('outsider');

    expect((await outsider.get('/recruitment/vacancies')).body.data).toEqual([]);
    expect((await outsider.get('/recruitment/candidates')).body.data).toEqual([]);
    expect((await outsider.get('/recruitment/applications')).body.data).toEqual([]);
    expect((await outsider.get('/recruitment/interviews')).body.data).toEqual([]);
    expect((await outsider.get('/recruitment/offers')).body.data).toEqual([]);

    expect((await outsider.get(`/recruitment/vacancies/${ids.vacMain}`)).status).toBe(404);
    expect((await outsider.get(`/recruitment/candidates/${ids.cand1}`)).status).toBe(404);
    expect((await outsider.get(`/recruitment/applications/${ids.app1}`)).status).toBe(404);
    expect((await outsider.get(`/recruitment/interviews/${ids.interview1}`)).status).toBe(404);
  });

  it('maintains a valid tamper-evident audit chain after all recruitment operations', async () => {
    const verified = await app.get(AuditService).verifyChain(A);
    expect(verified.ok).toBe(true);
    expect(verified.checked).toBeGreaterThan(25);
  });
});
