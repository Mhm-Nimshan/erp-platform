import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/database/prisma.service';
import { PrismaClient } from '../src/generated/prisma/client';
import { PasswordService } from '../src/modules/auth/password.service';
import { MAX_OUTBOX_ATTEMPTS, OutboxDispatcher } from '../src/modules/outbox/outbox.dispatcher';
import { OutboxRegistry, OutboxService } from '../src/modules/outbox/outbox.service';
import { seedPermissionsAndRoles } from '../src/modules/rbac/seed';
import { SequencesService } from '../src/modules/sequences/sequences.service';
import { SettingsService } from '../src/modules/settings/settings.service';

const PASSWORD = 'Correct-Horse-Battery-9';
const owner = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_MIGRATOR_URL }) });
const passwords = new PasswordService();
const email = (n: string) => `${n}@plat.invalid`;

let app: INestApplication;
let prisma: PrismaService;
let seq: SequencesService;
let settings: SettingsService;
let outbox: OutboxService;
let dispatcher: OutboxDispatcher;
let registry: OutboxRegistry;
let A: string;
let B: string;

async function cleanup() {
  const users = await owner.user.findMany({ where: { email: { endsWith: '@plat.invalid' } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const cids = (await owner.company.findMany({ where: { name: { startsWith: 'PlatTest' } }, select: { id: true } })).map((c) => c.id);
  await owner.outboxEvent.deleteMany({ where: { companyId: { in: cids } } });
  await owner.numberSequence.deleteMany({ where: { companyId: { in: cids } } });
  await owner.numberSequenceConfig.deleteMany({ where: { companyId: { in: cids } } });
  await owner.setting.deleteMany({ where: { companyId: { in: cids } } });
  await owner.userSession.deleteMany({ where: { userId: { in: uids } } });
  await owner.userRoleAssignment.deleteMany({ where: { userId: { in: uids } } });
  await owner.user.deleteMany({ where: { id: { in: uids } } });
  await owner.company.deleteMany({ where: { id: { in: cids } } });
}

beforeAll(async () => {
  await cleanup();
  const roles = await seedPermissionsAndRoles(owner);
  A = (await owner.company.create({ data: { name: 'PlatTest A', timezone: 'Asia/Colombo' } })).id;
  B = (await owner.company.create({ data: { name: 'PlatTest B', timezone: 'Asia/Colombo' } })).id;
  for (const [name, company, role] of [['admin', A, 'Company Admin'], ['member', A, 'Employee'], ['adminb', B, 'Company Admin']] as const) {
    const u = await owner.user.create({ data: { email: email(name), fullName: name, passwordHash: await passwords.hash(PASSWORD) } });
    await owner.userRoleAssignment.create({ data: { userId: u.id, roleId: roles.get(role)!, companyId: company } });
  }
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  configureApp(app, ['http://localhost:3000']);
  await app.init();
  prisma = app.get(PrismaService);
  seq = app.get(SequencesService);
  settings = app.get(SettingsService);
  outbox = app.get(OutboxService);
  dispatcher = app.get(OutboxDispatcher);
  registry = app.get(OutboxRegistry);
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
    put: (u: string, b: object) => agent.put(`/api/v1${u}`).set('x-csrf-token', csrf).send(b),
    del: (u: string) => agent.delete(`/api/v1${u}`).set('x-csrf-token', csrf),
  };
}

const next = (company: string, key: string, at?: Date) => prisma.withTenant({ companyId: company }, (tx) => seq.next(tx, company, key, at));

// ====================================================================== sequences
describe('document number sequences', () => {
  it('issues unique, gapless numbers under heavy concurrency', async () => {
    const issued = await Promise.all(Array.from({ length: 40 }, () => next(A, 'employee')));
    expect(issued.map((i) => i.value).sort((a, b) => a - b)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
    expect(new Set(issued.map((i) => i.formatted)).size).toBe(40);
    expect(issued.find((i) => i.value === 1)!.formatted).toBe('EMP-00001');
    expect(issued.find((i) => i.value === 40)!.formatted).toBe('EMP-00040');
    expect((await next(A, 'employee')).value).toBe(41);
  });

  it('does not burn a number when the owning transaction rolls back', async () => {
    await expect(prisma.withTenant({ companyId: A }, async (tx) => {
      const n = await seq.next(tx, A, 'lead');
      expect(n.value).toBe(1);
      throw new Error('document failed to save');
    })).rejects.toThrow('document failed to save');
    expect((await next(A, 'lead')).value).toBe(1); // same number reused: no gap
    expect((await next(A, 'lead')).value).toBe(2);
  });

  it('keeps counters per company and per key', async () => {
    expect((await next(B, 'employee')).formatted).toBe('EMP-00001');
    expect((await next(A, 'ticket')).formatted).toBe('TKT-00001');
  });

  it('resets yearly sequences at the company\'s local New Year, not UTC\'s', async () => {
    expect((await next(A, 'invoice', new Date('2026-06-01T00:00:00Z'))).formatted).toBe('INV-2026-00001');
    expect((await next(A, 'invoice', new Date('2026-06-02T00:00:00Z'))).formatted).toBe('INV-2026-00002');
    // 20:00 UTC on 31 Dec is already 01:30 on 1 Jan in Colombo (UTC+5:30)
    expect((await next(A, 'invoice', new Date('2026-12-31T20:00:00Z'))).formatted).toBe('INV-2027-00001');
    expect((await next(A, 'invoice', new Date('2026-12-31T10:00:00Z'))).formatted).toBe('INV-2026-00003');
  });

  it('rejects unknown keys so typos cannot create stray counters', async () => {
    await expect(next(A, 'invoce')).rejects.toThrow(/Unknown sequence key/);
  });

  it('lets admins change the format for future numbers, with validation', async () => {
    const member = await as('member');
    expect((await member.get('/sequences')).status).toBe(403);

    const admin = await as('admin');
    const list = (await admin.get('/sequences')).body.data as { key: string; issued: number; customized: boolean }[];
    expect(list.find((s) => s.key === 'employee')).toMatchObject({ issued: 41, customized: false });

    expect((await admin.put('/sequences/customer', { prefix: 'cust', padding: 3, resetPeriod: 'never' })).status).toBe(400); // lower case
    expect((await admin.put('/sequences/customer', { prefix: 'C-', padding: 0, resetPeriod: 'never' })).status).toBe(400);
    expect((await admin.put('/sequences/customer', { prefix: 'C-', padding: 3, resetPeriod: 'daily' })).status).toBe(400);
    expect((await admin.put('/sequences/nope', { prefix: 'C-', padding: 3, resetPeriod: 'never' })).status).toBe(404);

    const ok = await admin.put('/sequences/customer', { prefix: 'C-', padding: 3, resetPeriod: 'never' });
    expect(ok.body.data).toMatchObject({ prefix: 'C-', padding: 3, customized: true });
    expect((await next(A, 'customer')).formatted).toBe('C-001');
    await admin.put('/sequences/customer', { prefix: 'CU', padding: 4, resetPeriod: 'yearly' });
    expect((await next(A, 'customer', new Date('2026-05-05T00:00:00Z'))).formatted).toBe('CU2026-0001');
    expect((await next(B, 'customer')).formatted).toBe('CUS-00001'); // other company unaffected
  });

  it('protects counters from deletion by the application role', async () => {
    await expect(prisma.withTenant({ companyId: A }, (tx) => tx.numberSequence.deleteMany())).rejects.toThrow();
    expect(await owner.numberSequence.count({ where: { companyId: A } })).toBeGreaterThan(0);
  });
});

// ======================================================================= settings
describe('settings', () => {
  it('returns typed defaults and lets admins change, validate and reset values', async () => {
    const admin = await as('admin');
    const all = (await admin.get('/settings')).body.data as { key: string; value: unknown; customized: boolean }[];
    expect(all.find((s) => s.key === 'inventory.allowNegativeStock')).toMatchObject({ value: false, customized: false });
    expect(all.find((s) => s.key === 'regional.dateFormat')!.value).toBe('DD/MM/YYYY');

    const ok = await admin.put('/settings/inventory.allowNegativeStock', { value: true });
    expect(ok.body.data).toMatchObject({ value: true, customized: true, default: false });
    expect(await prisma.withTenant({ companyId: A }, (tx) => settings.getInTx(tx, A, 'inventory.allowNegativeStock'))).toBe(true);

    for (const [key, value] of [
      ['inventory.allowNegativeStock', 'yes'], ['regional.dateFormat', 'DD-MM-YY'], ['pos.maxCashierDiscountPercent', 150],
      ['finance.fiscalYearStartMonth', 13], ['finance.fiscalYearStartMonth', 4.5],
    ] as const) {
      const bad = await admin.put(`/settings/${key}`, { value });
      expect(bad.status).toBe(400);
      expect(bad.body.error.details[0].field).toBe('value');
    }
    expect((await admin.put('/settings/not.a.setting', { value: 1 })).status).toBe(404);
    expect((await admin.put('/settings/pos.maxCashierDiscountPercent', { value: 12.5 })).body.data.value).toBe(12.5);

    expect((await admin.del('/settings/inventory.allowNegativeStock')).body.data).toMatchObject({ value: false, customized: false });
    expect(await prisma.withTenant({ companyId: A }, (tx) => settings.getInTx(tx, A, 'inventory.allowNegativeStock'))).toBe(false);
    await expect(prisma.withTenant({ companyId: A }, (tx) => settings.getInTx(tx, A, 'made.up'))).rejects.toThrow(/Unknown setting/);
  });

  it('lets everyone read but only admins write, and isolates companies', async () => {
    const admin = await as('admin');
    await admin.put('/settings/security.mfaRequired', { value: true });
    const member = await as('member');
    expect((await member.get('/settings')).status).toBe(200);
    expect((await member.put('/settings/security.mfaRequired', { value: false })).status).toBe(403);
    expect((await member.del('/settings/security.mfaRequired')).status).toBe(403);

    const adminB = await as('adminb');
    expect((await adminB.get('/settings')).body.data.find((s: { key: string }) => s.key === 'security.mfaRequired')).toMatchObject({ value: false, customized: false });
  });

  it('audits changes with before and after values', async () => {
    const admin = await as('admin');
    await admin.put('/settings/regional.weekStartsOn', { value: 'sunday' });
    const logs = (await admin.get('/audit-logs?module=settings&limit=50')).body.data as { action: string; entityId: string; before: { value: unknown }; after: { value: unknown } }[];
    const row = logs.find((l) => l.entityId === 'regional.weekStartsOn')!;
    expect(row).toMatchObject({ action: 'update', before: { value: 'monday', isDefault: true }, after: { value: 'sunday' } });
  });
});

// ========================================================================= outbox
describe('transactional outbox', () => {
  beforeEach(async () => {
    registry.clear();
    await owner.outboxEvent.deleteMany({ where: { companyId: { in: [A, B] } } });
  });

  const publish = (type: string, payload: Record<string, unknown> = { n: 1 }, company = A) =>
    prisma.withTenant({ companyId: company }, (tx) => outbox.publishInTx(tx, { companyId: company, type, payload }));

  it('exists only if the business transaction commits', async () => {
    await expect(prisma.withTenant({ companyId: A }, async (tx) => {
      await outbox.publishInTx(tx, { companyId: A, type: 'test.rolled_back', payload: {} });
      throw new Error('business step failed');
    })).rejects.toThrow('business step failed');
    expect(await owner.outboxEvent.count({ where: { type: 'test.rolled_back' } })).toBe(0);
    await publish('test.committed');
    expect(await owner.outboxEvent.count({ where: { type: 'test.committed' } })).toBe(1);
  });

  it('delivers to handlers inside the event\'s tenant context, once', async () => {
    const seen: { company: string | null; payload: unknown }[] = [];
    registry.on('test.event', 'recorder', async (tx, e) => {
      const rows = await tx.$queryRaw<{ c: string | null }[]>`SELECT current_setting('app.company_id', true) AS c`;
      seen.push({ company: rows[0]!.c, payload: e.payload });
    });
    await publish('test.event', { amount: '10.50' });
    expect(await dispatcher.processPending()).toMatchObject({ done: 1, retried: 0, dead: 0 });
    expect(seen).toEqual([{ company: A, payload: { amount: '10.50' } }]);
    expect(await dispatcher.processPending()).toEqual({ done: 0, retried: 0, dead: 0 }); // not redelivered
    expect(seen).toHaveLength(1);
    expect((await owner.outboxEvent.findFirstOrThrow({ where: { type: 'test.event' } })).status).toBe('done');
  });

  it('retries only the failed handler, with backoff, and never repeats a handler that already succeeded', async () => {
    let good = 0;
    let flaky = 0;
    registry.on('test.multi', 'good', async () => { good++; });
    registry.on('test.multi', 'flaky', async () => { flaky++; if (flaky === 1) throw new Error('transient'); });
    await publish('test.multi');
    const t0 = new Date();

    expect(await dispatcher.processPending(20, t0)).toMatchObject({ retried: 1, done: 0 });
    let row = await owner.outboxEvent.findFirstOrThrow({ where: { type: 'test.multi' } });
    expect(row).toMatchObject({ status: 'pending', attempts: 1 });
    expect(row.lastError).toContain('flaky: transient');
    expect(row.availableAt.getTime()).toBeGreaterThanOrEqual(t0.getTime() + 30_000 - 1);
    expect(await dispatcher.processPending(20, new Date(t0.getTime() + 5_000))).toMatchObject({ done: 0, retried: 0 }); // not due

    expect(await dispatcher.processPending(20, new Date(t0.getTime() + 31_000))).toMatchObject({ done: 1 });
    expect({ good, flaky }).toEqual({ good: 1, flaky: 2 });
    row = await owner.outboxEvent.findFirstOrThrow({ where: { type: 'test.multi' } });
    expect(row.status).toBe('done');
    expect(await owner.outboxHandled.count({ where: { eventId: row.id } })).toBe(2);
  });

  it('rolls back a handler\'s partial work when it fails', async () => {
    registry.on('test.partial', 'writer', async (tx, e) => {
      await tx.setting.create({ data: { companyId: e.companyId, key: 'partial.marker', value: true } });
      throw new Error('fails after writing');
    });
    await publish('test.partial');
    await dispatcher.processPending();
    expect(await owner.setting.count({ where: { companyId: A, key: 'partial.marker' } })).toBe(0);
    expect(await owner.outboxHandled.count({ where: { handler: 'writer' } })).toBe(0);
  });

  it('parks events as dead after the maximum attempts', async () => {
    registry.on('test.always_fails', 'broken', async () => { throw new Error('permanent'); });
    await publish('test.always_fails');
    let clock = Date.now();
    for (let i = 1; i < MAX_OUTBOX_ATTEMPTS; i++) {
      expect((await dispatcher.processPending(20, new Date(clock))).retried).toBe(1);
      clock += 30_000 * 2 ** i + 1000;
    }
    expect(await dispatcher.processPending(20, new Date(clock))).toMatchObject({ dead: 1 });
    expect(await owner.outboxEvent.findFirstOrThrow({ where: { type: 'test.always_fails' } })).toMatchObject({ status: 'dead', attempts: MAX_OUTBOX_ATTEMPTS, lastError: expect.stringContaining('permanent') });
    expect(await dispatcher.processPending(20, new Date(clock + 1e9))).toEqual({ done: 0, retried: 0, dead: 0 });
  });

  it('completes events nobody listens to, and never double-processes under parallel dispatchers', async () => {
    await publish('test.nobody_listens');
    expect(await dispatcher.processPending()).toMatchObject({ done: 1 });

    const counts = new Map<string, number>();
    registry.on('test.parallel', 'counter', async (_tx, e) => { counts.set(e.id, (counts.get(e.id) ?? 0) + 1); });
    for (let i = 0; i < 12; i++) await publish('test.parallel', { i });
    let done = 0;
    for (let round = 0; round < 6 && done < 12; round++) {
      const r = await Promise.all([dispatcher.processPending(5), dispatcher.processPending(5), dispatcher.processPending(5)]);
      done += r.reduce((s, x) => s + x.done, 0);
    }
    expect(done).toBe(12);
    expect([...counts.values()].every((c) => c === 1)).toBe(true);
    expect(counts.size).toBe(12);
  });

  it('rejects duplicate handler names', () => {
    registry.on('test.dup', 'same', async () => undefined);
    expect(() => registry.on('test.dup', 'same', async () => undefined)).toThrow(/already registered/);
  });
});
