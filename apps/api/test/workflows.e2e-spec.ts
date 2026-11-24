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
import { EmailTransport } from '../src/modules/notifications/email.transport';
import { seedPermissionsAndRoles } from '../src/modules/rbac/seed';
import { WorkflowOutcome, WorkflowRegistry } from '../src/modules/workflows/workflow.registry';
import { WorkflowsService } from '../src/modules/workflows/workflows.service';

const PASSWORD = 'Correct-Horse-Battery-9';
const owner = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_MIGRATOR_URL }) });
const passwords = new PasswordService();
const email = (n: string) => `${n}@wf.invalid`.toLowerCase();

let app: INestApplication;
let prisma: PrismaService;
let wf: WorkflowsService;
let registry: WorkflowRegistry;
let A: string;
let B: string;
let approverRoleId: string;
const id: Record<string, string> = {};
const events: { type: string; entityId: string }[] = [];
let seq = 0;

async function cleanup() {
  const users = await owner.user.findMany({ where: { email: { endsWith: '@wf.invalid' } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const cids = (await owner.company.findMany({ where: { name: { startsWith: 'WfTest' } }, select: { id: true } })).map((c) => c.id);
  await owner.notificationDelivery.deleteMany({ where: { companyId: { in: cids } } });
  await owner.notification.deleteMany({ where: { companyId: { in: cids } } });
  await owner.workflowInstance.deleteMany({ where: { companyId: { in: cids } } }); // cascades tasks and actions
  await owner.workflowDelegation.deleteMany({ where: { companyId: { in: cids } } });
  await owner.workflowDefinition.deleteMany({ where: { companyId: { in: cids } } }); // cascades steps
  await owner.userSession.deleteMany({ where: { userId: { in: uids } } });
  await owner.userRoleAssignment.deleteMany({ where: { OR: [{ userId: { in: uids } }, { companyId: { in: cids } }] } });
  await owner.role.deleteMany({ where: { companyId: { in: cids } } });
  await owner.user.deleteMany({ where: { id: { in: uids } } });
  await owner.company.deleteMany({ where: { id: { in: cids } } });
}

async function mk(name: string, companyId: string, roleId: string) {
  const u = await owner.user.create({ data: { email: email(name), fullName: `User ${name}`, passwordHash: await passwords.hash(PASSWORD) } });
  await owner.userRoleAssignment.create({ data: { userId: u.id, roleId, companyId } });
  id[name] = u.id;
}

beforeAll(async () => {
  await cleanup();
  const sys = await seedPermissionsAndRoles(owner);
  A = (await owner.company.create({ data: { name: 'WfTest A' } })).id;
  B = (await owner.company.create({ data: { name: 'WfTest B' } })).id;
  const role = await owner.role.create({ data: { companyId: A, name: 'T-Approvers' } });
  approverRoleId = role.id;
  const emp = sys.get('Employee')!;
  await mk('admin', A, sys.get('Company Admin')!);
  await mk('requester', A, emp);
  await mk('apprA', A, approverRoleId);
  await mk('apprB', A, approverRoleId);
  await mk('apprC', A, emp);
  await mk('apprD', A, emp);
  await mk('fin', A, emp);
  await mk('ceo', A, emp);
  await mk('dual', A, approverRoleId);
  await mk('nobody', A, emp);
  await mk('outsider', B, sys.get('Company Admin')!);

  const mod = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(EmailTransport).useValue({ send: async () => undefined })
    .compile();
  app = mod.createNestApplication();
  configureApp(app, ['http://localhost:3000']);
  await app.init();
  prisma = app.get(PrismaService);
  wf = app.get(WorkflowsService);
  registry = app.get(WorkflowRegistry);

  const record = (type: string) => async (_tx: unknown, o: WorkflowOutcome) => { events.push({ type, entityId: o.entityId }); };
  for (const t of ['test.purchase', 'test.solo', 'test.sla', 'test.cancel']) {
    registry.register(t, { onApproved: record('approved'), onRejected: record('rejected'), onCancelled: record('cancelled') });
  }
  registry.register('test.explode', { onApproved: async () => { throw new Error('domain handler failed'); } });
});

afterAll(async () => {
  await cleanup();
  await app.close();
  await owner.$disconnect();
});

async function as(who: string) {
  const agent = request.agent(app.getHttpServer());
  const res = await agent.post('/api/v1/auth/login').send({ email: email(who), password: PASSWORD });
  expect(res.status).toBe(200);
  const csrf = /erp_csrf=([^;]*)/.exec((res.headers['set-cookie'] as unknown as string[]).join(';'))![1]!;
  return {
    get: (u: string) => agent.get(`/api/v1${u}`),
    post: (u: string, b: object = {}) => agent.post(`/api/v1${u}`).set('x-csrf-token', csrf).send(b),
    del: (u: string) => agent.delete(`/api/v1${u}`).set('x-csrf-token', csrf),
  };
}

const step = (name: string, approverType: 'user' | 'role', approverId: string, extra: object = {}) => ({ name, approverType, approverId, ...extra });

async function define(entityType: string, steps: object[]) {
  const admin = await as('admin');
  const res = await admin.post('/workflows/definitions', { entityType, name: `${entityType} flow`, steps });
  expect(res.status).toBe(201);
  return res.body.data;
}

/** Submits as a user the way a domain module would: inside a tenant transaction it owns. */
function submit(by: string, entityType: string, context: Record<string, unknown> = {}, label?: string) {
  const entityId = `E${++seq}`;
  return prisma
    .withTenant({ companyId: A }, (tx) => wf.submit(tx, { userId: id[by]! }, { companyId: A, entityType, entityId, entityLabel: label ?? `Item ${entityId}`, context }))
    .then((inst) => ({ inst, entityId }));
}

const actionsOf = (v: { actions: { action: string }[] }) => v.actions.map((a) => a.action);

beforeEach(() => { events.length = 0; });

describe('definitions', () => {
  it('validates, versions, and restricts management', async () => {
    const alice = await as('requester');
    expect((await alice.post('/workflows/definitions', { entityType: 'x.y', name: 'flow', steps: [step('s', 'user', id.apprA!)] })).status).toBe(403);

    const admin = await as('admin');
    const bad = await admin.post('/workflows/definitions', { entityType: 'x.y', name: 'flow', steps: [step('s', 'user', id.apprA!, { condition: { unknownOp: [1] } })] });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details[0].field).toBe('steps.0.condition');
    expect((await admin.post('/workflows/definitions', { entityType: 'x.y', name: 'flow', steps: [step('s', 'user', id.apprA!, { slaHours: 4 })] })).status).toBe(400); // sla without escalation target
    expect((await admin.post('/workflows/definitions', { entityType: 'Bad Type!', name: 'flow', steps: [step('s', 'user', id.apprA!)] })).status).toBe(400);
    expect((await admin.post('/workflows/definitions', { entityType: 'x.y', name: 'flow', steps: [] })).status).toBe(400);
    const stranger = await admin.post('/workflows/definitions', { entityType: 'x.y', name: 'flow', steps: [step('s', 'user', id.outsider!)] }); // belongs to another company
    expect(stranger.status).toBe(422);
    expect(stranger.body.error.code).toBe('APPROVER_NOT_FOUND');

    const v1 = await define('test.versioned', [step('one', 'user', id.apprA!)]);
    const v2 = await define('test.versioned', [step('one', 'user', id.apprA!), step('two', 'user', id.apprB!)]);
    expect([v1.version, v2.version]).toEqual([1, 2]);
    const list = (await admin.get('/workflows/definitions?entityType=test.versioned')).body.data as { version: number; isActive: boolean }[];
    expect(list.map((d) => [d.version, d.isActive])).toEqual([[2, true], [1, false]]);
    expect((await admin.post(`/workflows/definitions/${v2.id}/deactivate`)).body.data.isActive).toBe(false);

    const adminB = await as('outsider');
    expect((await adminB.get(`/workflows/definitions/${v1.id}`)).status).toBe(404);
    expect((await adminB.get('/workflows/definitions')).body.data).toEqual([]);
  });
});

describe('approval flow', () => {
  beforeAll(async () => {
    await define('test.purchase', [
      step('Dept approval', 'role', approverRoleId),
      step('Finance', 'user', id.fin!, { condition: { gte: [{ var: 'amount' }, '100000'] } }),
      step('Executive', 'user', id.ceo!, { condition: { gte: [{ var: 'amount' }, '1000000'] } }),
    ]);
  });

  it('skips steps whose condition is false and completes after the first step for small amounts', async () => {
    const { inst, entityId } = await submit('requester', 'test.purchase', { amount: '50000' }, 'PO-1');
    expect(inst).toMatchObject({ status: 'pending', currentStep: { order: 1 } });
    expect(inst.tasks.map((t) => t.userId).sort()).toEqual([id.apprA, id.apprB, id.dual].sort()); // all role members (requester is not one of them)

    expect((await (await as('apprA')).get('/workflows/inbox')).body.data.map((i: { id: string }) => i.id)).toContain(inst.id);
    expect((await (await as('fin')).get('/workflows/inbox')).body.data).toEqual([]);

    const done = await (await as('apprA')).post(`/workflows/instances/${inst.id}/act`, { decision: 'approve', comment: 'ok' });
    expect(done.status).toBe(200);
    expect(done.body.data.status).toBe('approved');
    expect(actionsOf(done.body.data)).toEqual(['submit', 'approve', 'skip', 'skip']);
    expect(done.body.data.tasks.find((t: { userId: string }) => t.userId === id.apprB).status).toBe('cancelled'); // any-of: the other approver's task is withdrawn
    expect(events).toEqual([{ type: 'approved', entityId }]);

    const n = await owner.notification.findMany({ where: { userId: id.requester, type: 'workflow.approved' } });
    expect(n.at(-1)?.title).toBe('Approved: PO-1');
    expect((await (await as('apprB')).get('/workflows/inbox')).body.data).toEqual([]);
    expect((await (await as('apprB')).post(`/workflows/instances/${inst.id}/act`, { decision: 'approve' })).status).toBe(409); // already approved
  });

  it('routes through finance for mid-size and through all three levels for large amounts, in order', async () => {
    const mid = await submit('requester', 'test.purchase', { amount: '250000' });
    const fin = await as('fin');
    expect((await fin.post(`/workflows/instances/${mid.inst.id}/act`, { decision: 'approve' })).body.error.code).toBe('NOT_AN_APPROVER'); // not their turn yet
    await (await as('apprB')).post(`/workflows/instances/${mid.inst.id}/act`, { decision: 'approve' });
    expect((await fin.get('/workflows/inbox')).body.data[0]).toMatchObject({ id: mid.inst.id, currentStep: { order: 2, name: 'Finance' } });
    const finDone = await fin.post(`/workflows/instances/${mid.inst.id}/act`, { decision: 'approve' });
    expect(finDone.body.data.status).toBe('approved');
    expect(actionsOf(finDone.body.data)).toEqual(['submit', 'approve', 'approve', 'skip']);

    const big = await submit('requester', 'test.purchase', { amount: '5000000.00' });
    await (await as('apprA')).post(`/workflows/instances/${big.inst.id}/act`, { decision: 'approve' });
    await fin.post(`/workflows/instances/${big.inst.id}/act`, { decision: 'approve' });
    const ceo = await as('ceo');
    expect((await ceo.get('/workflows/inbox')).body.data[0].currentStep.name).toBe('Executive');
    const ceoDone = await ceo.post(`/workflows/instances/${big.inst.id}/act`, { decision: 'approve' });
    expect(ceoDone.body.data.status).toBe('approved');
    expect(events.filter((e) => e.type === 'approved').map((e) => e.entityId)).toEqual([mid.entityId, big.entityId]);
  });

  it('requires a reason to reject, notifies the requester, and allows resubmission as a new round', async () => {
    const { inst, entityId } = await submit('requester', 'test.purchase', { amount: '2000000' }, 'PO-9');
    const appr = await as('apprA');
    expect((await appr.post(`/workflows/instances/${inst.id}/act`, { decision: 'reject' })).status).toBe(400);
    const rej = await appr.post(`/workflows/instances/${inst.id}/act`, { decision: 'reject', comment: 'Over budget' });
    expect(rej.body.data).toMatchObject({ status: 'rejected', currentStep: null });
    expect(events).toEqual([{ type: 'rejected', entityId }]);
    const note = (await owner.notification.findMany({ where: { userId: id.requester, type: 'workflow.rejected' }, orderBy: { createdAt: 'desc' } }))[0]!;
    expect(note.body).toContain('Over budget');
    expect(note.body).toContain('User apprA');

    const req = await as('requester');
    expect((await (await as('apprB')).post(`/workflows/instances/${inst.id}/resubmit`, {})).status).toBe(403); // only the requester
    const again = await req.post(`/workflows/instances/${inst.id}/resubmit`, { context: { amount: '60000' }, comment: 'Reduced scope' });
    expect(again.body.data).toMatchObject({ status: 'pending', round: 2, currentStep: { order: 1 } });
    expect(again.body.data.tasks.every((t: { status: string }) => t.status === 'pending')).toBe(true); // fresh tasks for round 2
    expect((await req.post(`/workflows/instances/${inst.id}/resubmit`, {})).status).toBe(409); // already pending again

    const fin = await (await as('apprB')).post(`/workflows/instances/${inst.id}/act`, { decision: 'approve' });
    expect(fin.body.data.status).toBe('approved'); // 60000 now skips finance and executive
    expect(actionsOf(fin.body.data)).toContain('resubmit');
    expect(events.map((e) => e.type)).toEqual(['rejected', 'approved']);
  });

  it('blocks a second pending request for the same item', async () => {
    const entityId = 'DUP-1';
    const go = () => prisma.withTenant({ companyId: A }, (tx) => wf.submit(tx, { userId: id.requester! }, { companyId: A, entityType: 'test.purchase', entityId, context: { amount: '1' } }));
    await go();
    await expect(go()).rejects.toMatchObject({ response: { code: 'ALREADY_PENDING' } });
  });

  it('refuses submission when no workflow exists, without leaving anything behind', async () => {
    await expect(submit('requester', 'test.undefined')).rejects.toMatchObject({ response: { code: 'NO_WORKFLOW' } });
    expect(await prisma.withTenant({ companyId: A }, (tx) => wf.hasActiveDefinition(tx, A, 'test.undefined'))).toBe(false);
  });
});

describe('segregation of duties', () => {
  it('never lets requesters approve their own items', async () => {
    // "dual" holds the approver role AND is the requester: they must be excluded from the role's tasks
    const { inst } = await submit('dual', 'test.purchase', { amount: '10' });
    expect(inst.tasks.map((t) => t.userId)).not.toContain(id.dual);
    expect((await (await as('dual')).post(`/workflows/instances/${inst.id}/act`, { decision: 'approve' })).status).toBe(403);
  });

  it('fails the submission when the only approver is the requester, and allows it only when explicitly configured', async () => {
    await define('test.solo', [step('Self', 'user', id.dual!)]);
    await expect(submit('dual', 'test.solo')).rejects.toMatchObject({ response: { code: 'NO_APPROVER' } });
    expect(await owner.workflowInstance.count({ where: { entityType: 'test.solo' } })).toBe(0); // rolled back

    await define('test.solo', [step('Self', 'user', id.dual!, { allowSelfApproval: true })]);
    const { inst, entityId } = await submit('dual', 'test.solo');
    const res = await (await as('dual')).post(`/workflows/instances/${inst.id}/act`, { decision: 'approve' });
    expect(res.body.data.status).toBe('approved');
    expect(events).toEqual([{ type: 'approved', entityId }]);
  });
});

describe('delegation', () => {
  beforeAll(async () => {
    await define('test.deleg', [step('Review', 'user', id.apprA!)]);
  });

  it('lets an approver hand a task to someone else, with guard rails', async () => {
    const { inst } = await submit('requester', 'test.deleg');
    const a = await as('apprA');
    expect((await a.post(`/workflows/instances/${inst.id}/delegate`, { toUserId: id.apprA })).status).toBe(422);
    expect((await a.post(`/workflows/instances/${inst.id}/delegate`, { toUserId: id.requester })).status).toBe(422);
    expect((await a.post(`/workflows/instances/${inst.id}/delegate`, { toUserId: id.outsider })).status).toBe(422);
    expect((await (await as('nobody')).post(`/workflows/instances/${inst.id}/delegate`, { toUserId: id.apprC })).status).toBe(403);

    const ok = await a.post(`/workflows/instances/${inst.id}/delegate`, { toUserId: id.apprC, comment: 'on leave' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.tasks.map((t: { userId: string; status: string }) => [t.userId, t.status])).toEqual(
      expect.arrayContaining([[id.apprA, 'delegated'], [id.apprC, 'pending']]),
    );
    expect((await a.post(`/workflows/instances/${inst.id}/act`, { decision: 'approve' })).status).toBe(403); // no longer theirs
    expect((await owner.notification.findFirstOrThrow({ where: { userId: id.apprC, type: 'workflow.delegated' } })).body).toContain('User apprA');

    const done = await (await as('apprC')).post(`/workflows/instances/${inst.id}/act`, { decision: 'approve' });
    expect(done.body.data.status).toBe('approved');
    expect(actionsOf(done.body.data)).toEqual(['submit', 'delegate', 'approve']);
  });

  it('applies standing out-of-office delegations only while valid and not revoked', async () => {
    const a = await as('apprA');
    const now = Date.now();
    expect((await a.post('/workflows/delegations', { toUserId: id.apprA, validFrom: new Date(now).toISOString(), validTo: new Date(now + 1e6).toISOString() })).status).toBe(422);
    expect((await a.post('/workflows/delegations', { toUserId: id.apprD, validFrom: new Date(now + 1e6).toISOString(), validTo: new Date(now).toISOString() })).status).toBe(400);
    expect((await a.post('/workflows/delegations', { toUserId: id.apprD, validFrom: new Date(now).toISOString(), validTo: new Date(now + 200 * 86_400_000).toISOString() })).body.error.code).toBe('DELEGATION_TOO_LONG');
    expect((await a.post('/workflows/delegations', { toUserId: id.outsider, validFrom: new Date(now).toISOString(), validTo: new Date(now + 1e6).toISOString() })).status).toBe(422);

    // an expired window and a future window do nothing
    await a.post('/workflows/delegations', { toUserId: id.apprD, validFrom: new Date(now - 5e6).toISOString(), validTo: new Date(now - 1e6).toISOString() });
    await a.post('/workflows/delegations', { toUserId: id.apprD, validFrom: new Date(now + 5e6).toISOString(), validTo: new Date(now + 9e6).toISOString() });
    expect((await submit('requester', 'test.deleg')).inst.tasks.map((t) => t.userId)).toEqual([id.apprA]);

    const live = await a.post('/workflows/delegations', { toUserId: id.apprD, validFrom: new Date(now - 1000).toISOString(), validTo: new Date(now + 3_600_000).toISOString() });
    expect(live.status).toBe(201);
    const covered = await submit('requester', 'test.deleg');
    expect(covered.inst.tasks.map((t) => [t.userId, t.source]).sort()).toEqual([[id.apprA, 'approver'], [id.apprD, 'standing_delegate']].sort());
    expect((await (await as('apprD')).post(`/workflows/instances/${covered.inst.id}/act`, { decision: 'approve' })).body.data.status).toBe('approved');

    expect((await a.get('/workflows/delegations')).body.data).toHaveLength(3);
    expect((await a.del(`/workflows/delegations/${live.body.data.id}`)).status).toBe(200);
    expect((await a.del(`/workflows/delegations/${live.body.data.id}`)).status).toBe(404);
    expect((await (await as('apprB')).del(`/workflows/delegations/${live.body.data.id}`)).status).toBe(404); // not theirs
    expect((await submit('requester', 'test.deleg')).inst.tasks.map((t) => t.userId)).toEqual([id.apprA]); // revoked
  });
});

describe('cancel, visibility and comments', () => {
  beforeAll(async () => {
    await define('test.cancel', [step('Review', 'role', approverRoleId)]);
  });

  it('lets the requester or a manager cancel pending requests only', async () => {
    const a = await submit('requester', 'test.cancel');
    expect((await (await as('nobody')).post(`/workflows/instances/${a.inst.id}/cancel`, {})).status).toBe(404); // cannot even see it
    expect((await (await as('apprA')).post(`/workflows/instances/${a.inst.id}/cancel`, {})).status).toBe(403); // sees it, may not cancel
    const c = await (await as('requester')).post(`/workflows/instances/${a.inst.id}/cancel`, { comment: 'no longer needed' });
    expect(c.body.data.status).toBe('cancelled');
    expect(c.body.data.tasks.every((t: { status: string }) => t.status === 'cancelled')).toBe(true);
    expect(events).toEqual([{ type: 'cancelled', entityId: a.entityId }]);
    expect((await (await as('requester')).post(`/workflows/instances/${a.inst.id}/cancel`, {})).status).toBe(409);

    const b = await submit('requester', 'test.cancel');
    expect((await (await as('admin')).post(`/workflows/instances/${b.inst.id}/cancel`, {})).body.data.status).toBe('cancelled'); // manager override
  });

  it('shows an instance only to its requester, its approvers and workflow viewers; never across companies', async () => {
    const { inst } = await submit('requester', 'test.cancel');
    for (const who of ['requester', 'apprA', 'apprB', 'admin']) expect((await (await as(who)).get(`/workflows/instances/${inst.id}`)).status).toBe(200);
    expect((await (await as('nobody')).get(`/workflows/instances/${inst.id}`)).status).toBe(404);
    expect((await (await as('outsider')).get(`/workflows/instances/${inst.id}`)).status).toBe(404);

    const nobodyList = await (await as('nobody')).get('/workflows/instances?pageSize=100');
    expect(nobodyList.body.data.map((i: { id: string }) => i.id)).not.toContain(inst.id);
    const adminList = await (await as('admin')).get('/workflows/instances?entityType=test.cancel&status=pending');
    expect(adminList.body.data.map((i: { id: string }) => i.id)).toContain(inst.id);
    expect((await (await as('requester')).get('/workflows/instances?mine=true')).body.meta.total).toBeGreaterThan(0);

    const tenantB = await prisma.withTenant({ companyId: B }, (tx) => tx.workflowInstance.count());
    expect(tenantB).toBe(0); // row level security: company B's session sees none of company A's instances
  });

  it('records comments from participants and rejects strangers', async () => {
    const { inst } = await submit('requester', 'test.cancel');
    const r = await (await as('apprA')).post(`/workflows/instances/${inst.id}/comment`, { comment: 'Can you attach the quote?' });
    expect(actionsOf(r.body.data)).toEqual(['submit', 'comment']);
    expect(r.body.data.actions[1]).toMatchObject({ actorName: 'User apprA', comment: 'Can you attach the quote?' });
    expect((await (await as('nobody')).post(`/workflows/instances/${inst.id}/comment`, { comment: 'hi' })).status).toBe(404);
    expect((await (await as('apprA')).post(`/workflows/instances/${inst.id}/comment`, { comment: '' })).status).toBe(400);
  });
});

describe('escalation', () => {
  it('escalates an overdue step once, to the configured user', async () => {
    await define('test.sla', [step('Slow step', 'user', id.apprA!, { slaHours: 2, escalateToUserId: id.ceo })]);
    const { inst, entityId } = await submit('requester', 'test.sla', {}, 'URGENT-1');
    const t0 = Date.now();

    expect(await wf.escalateOverdue(A, new Date(t0 + 60 * 60_000))).toBe(0); // 1h: within SLA
    expect(await wf.escalateOverdue(A, new Date(t0 + 3 * 3_600_000))).toBe(1); // 3h: overdue
    expect(await wf.escalateOverdue(A, new Date(t0 + 4 * 3_600_000))).toBe(0); // already escalated

    const ceo = await as('ceo');
    const inbox = (await ceo.get('/workflows/inbox')).body.data;
    expect(inbox[0]).toMatchObject({ id: inst.id, source: 'escalation' });
    expect((await owner.notification.findFirstOrThrow({ where: { userId: id.ceo, type: 'workflow.escalated' } })).title).toBe('Escalated approval: URGENT-1');

    const done = await ceo.post(`/workflows/instances/${inst.id}/act`, { decision: 'approve' });
    expect(done.body.data.status).toBe('approved');
    expect(actionsOf(done.body.data)).toEqual(['submit', 'escalate', 'approve']);
    expect(done.body.data.actions[1].actorId).toBeNull(); // done by the system
    expect(events).toEqual([{ type: 'approved', entityId }]);
  });
});

describe('transactional integrity', () => {
  it('rolls the whole approval back when the domain handler fails', async () => {
    await define('test.explode', [step('Only', 'user', id.apprA!)]);
    const { inst } = await submit('requester', 'test.explode');
    const res = await (await as('apprA')).post(`/workflows/instances/${inst.id}/act`, { decision: 'approve' });
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('domain handler failed'); // nothing leaks
    const row = await owner.workflowInstance.findUniqueOrThrow({ where: { id: inst.id }, include: { tasks: true, actions: true } });
    expect(row.status).toBe('pending');
    expect(row.tasks.map((t) => t.status)).toEqual(['pending']); // the approver can try again
    expect(row.actions.map((a) => a.action)).toEqual(['submit']);
  });

  it('lets exactly one of two simultaneous approvers decide', async () => {
    const { inst } = await submit('requester', 'test.cancel');
    const [a, b] = await Promise.all([as('apprA'), as('apprB')]);
    const results = await Promise.all([
      a.post(`/workflows/instances/${inst.id}/act`, { decision: 'approve' }),
      b.post(`/workflows/instances/${inst.id}/act`, { decision: 'reject', comment: 'no' }),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses[0]).toBe(200);
    expect([403, 409]).toContain(statuses[1]);
    const row = await owner.workflowInstance.findUniqueOrThrow({ where: { id: inst.id }, include: { actions: true } });
    expect(['approved', 'rejected']).toContain(row.status);
    expect(row.actions.filter((x) => x.action === 'approve' || x.action === 'reject')).toHaveLength(1);
  });

  it('keeps workflow history append-only and the audit chain intact', async () => {
    const act = await owner.workflowAction.findFirstOrThrow({ where: { companyId: A } });
    await expect(prisma.withTenant({ companyId: A }, (tx) => tx.workflowAction.update({ where: { id: act.id }, data: { comment: 'tampered' } }))).rejects.toThrow();
    await expect(prisma.withTenant({ companyId: A }, (tx) => tx.workflowAction.delete({ where: { id: act.id } }))).rejects.toThrow();
    await expect(owner.workflowAction.update({ where: { id: act.id }, data: { comment: 'tampered' } })).rejects.toThrow(/append-only/);

    const verify = await app.get(AuditService).verifyChain(A);
    expect(verify.ok).toBe(true);
    expect(verify.checked).toBeGreaterThan(20);
  });
});
