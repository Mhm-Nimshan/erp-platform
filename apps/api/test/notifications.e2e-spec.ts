import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/database/prisma.service';
import { PrismaClient } from '../src/generated/prisma/client';
import { PasswordService } from '../src/modules/auth/password.service';
import { EmailDispatcher, MAX_DELIVERY_ATTEMPTS } from '../src/modules/notifications/email-dispatcher.service';
import { EmailMessage, EmailTransport } from '../src/modules/notifications/email.transport';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
import { seedPermissionsAndRoles } from '../src/modules/rbac/seed';

const PASSWORD = 'Correct-Horse-Battery-9';
const owner = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_MIGRATOR_URL }) });
const passwords = new PasswordService();
const email = (n: string) => `${n}@notif.invalid`;

class CaptureTransport extends EmailTransport {
  sent: EmailMessage[] = [];
  failWith: string | null = null;
  async send(m: EmailMessage): Promise<void> {
    if (this.failWith) throw new Error(this.failWith);
    this.sent.push(m);
  }
}
const transport = new CaptureTransport();

let app: INestApplication;
let prisma: PrismaService;
let svc: NotificationsService;
let dispatcher: EmailDispatcher;
let A: string;
let B: string;
const ids: Record<string, string> = {};

async function cleanup() {
  const users = await owner.user.findMany({ where: { email: { endsWith: '@notif.invalid' } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const companies = await owner.company.findMany({ where: { name: { startsWith: 'NotifTest' } }, select: { id: true } });
  const cids = companies.map((c) => c.id);
  await owner.notificationDelivery.deleteMany({ where: { companyId: { in: cids } } });
  await owner.notification.deleteMany({ where: { companyId: { in: cids } } });
  await owner.notificationPreference.deleteMany({ where: { companyId: { in: cids } } });
  await owner.notificationTemplate.deleteMany({ where: { companyId: { in: cids } } });
  await owner.userSession.deleteMany({ where: { userId: { in: uids } } });
  await owner.userRoleAssignment.deleteMany({ where: { userId: { in: uids } } });
  await owner.user.deleteMany({ where: { id: { in: uids } } });
  await owner.company.deleteMany({ where: { id: { in: cids } } });
}

async function mk(name: string, companyId: string, role: string, roles: Map<string, string>, status = 'active') {
  const u = await owner.user.create({ data: { email: email(name), fullName: `User ${name}`, passwordHash: await passwords.hash(PASSWORD), status } });
  await owner.userRoleAssignment.create({ data: { userId: u.id, roleId: roles.get(role)!, companyId } });
  ids[name] = u.id;
  return u;
}

beforeAll(async () => {
  await cleanup();
  const roles = await seedPermissionsAndRoles(owner);
  A = (await owner.company.create({ data: { name: 'NotifTest A' } })).id;
  B = (await owner.company.create({ data: { name: 'NotifTest B' } })).id;
  await mk('admin', A, 'Company Admin', roles);
  await mk('alice', A, 'Employee', roles);
  await mk('carol', A, 'Employee', roles);
  await mk('bob', B, 'Employee', roles);
  await mk('adminb', B, 'Company Admin', roles);
  await mk('off', A, 'Employee', roles, 'disabled');

  const mod = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(EmailTransport).useValue(transport).compile();
  app = mod.createNestApplication();
  configureApp(app, ['http://localhost:3000']);
  await app.init();
  prisma = app.get(PrismaService);
  svc = app.get(NotificationsService);
  dispatcher = app.get(EmailDispatcher);
});

afterAll(async () => {
  await cleanup();
  await app.close();
  await owner.$disconnect();
});

beforeEach(async () => {
  await owner.notificationDelivery.deleteMany({ where: { companyId: { in: [A, B] } } });
  await owner.notification.deleteMany({ where: { companyId: { in: [A, B] } } });
  await owner.notificationPreference.deleteMany({ where: { companyId: { in: [A, B] } } });
  await owner.notificationTemplate.deleteMany({ where: { companyId: { in: [A, B] } } });
  transport.sent = [];
  transport.failWith = null;
});

const notify = (companyId: string, who: string, vars: Record<string, unknown> = { name: 'X' }, type = 'system.test') =>
  prisma.withTenant({ companyId }, (tx) => svc.notifyInTx(tx, { companyId, userId: ids[who]!, type, vars }));

async function as(who: string) {
  const agent = request.agent(app.getHttpServer());
  const res = await agent.post('/api/v1/auth/login').send({ email: email(who), password: PASSWORD });
  expect(res.status).toBe(200);
  const csrf = /erp_csrf=([^;]*)/.exec((res.headers['set-cookie'] as unknown as string[]).join(';'))![1]!;
  return {
    get: (u: string) => agent.get(`/api/v1${u}`),
    post: (u: string, b: object = {}) => agent.post(`/api/v1${u}`).set('x-csrf-token', csrf).send(b),
    put: (u: string, b: object) => agent.put(`/api/v1${u}`).set('x-csrf-token', csrf).send(b),
    del: (u: string) => agent.delete(`/api/v1${u}`).set('x-csrf-token', csrf),
  };
}

describe('in-app inbox', () => {
  it('shows only the caller\'s own notifications, with unread counts and read state', async () => {
    await notify(A, 'alice', { name: 'Alice' });
    await notify(A, 'alice', { name: 'Alice again' });
    await notify(A, 'carol', { name: 'Carol' });

    const alice = await as('alice');
    const list = await alice.get('/notifications');
    expect(list.body.meta.total).toBe(2);
    expect(list.body.data[0]).toMatchObject({ type: 'system.test', read: false });
    expect(list.body.data.map((n: { body: string }) => n.body).join('|')).not.toMatch(/Carol/);
    expect((await alice.get('/notifications/unread-count')).body.data).toEqual({ unread: 2 });

    const first = list.body.data[0].id as string;
    expect((await alice.post(`/notifications/${first}/read`)).body.data).toMatchObject({ read: true, changed: true });
    expect((await alice.post(`/notifications/${first}/read`)).body.data).toMatchObject({ read: true, changed: false }); // idempotent
    expect((await alice.get('/notifications/unread-count')).body.data.unread).toBe(1);
    expect((await alice.get('/notifications?unread=true')).body.meta.total).toBe(1);
    expect((await alice.post('/notifications/read-all')).body.data).toEqual({ updated: 1 });
    expect((await alice.get('/notifications/unread-count')).body.data.unread).toBe(0);
  });

  it('cannot read or mark other users\' or other companies\' notifications', async () => {
    await notify(A, 'carol');
    const carolRow = await owner.notification.findFirstOrThrow({ where: { userId: ids.carol } });
    const alice = await as('alice');
    expect((await alice.post(`/notifications/${carolRow.id}/read`)).status).toBe(404);
    const bob = await as('bob');
    expect((await bob.post(`/notifications/${carolRow.id}/read`)).status).toBe(404);
    expect((await bob.get('/notifications')).body.meta.total).toBe(0);
    expect((await owner.notification.findUniqueOrThrow({ where: { id: carolRow.id } })).readAt).toBeNull();
    expect((await request(app.getHttpServer()).get('/api/v1/notifications')).status).toBe(401);
  });

  it('skips disabled users and is atomic with the caller\'s transaction', async () => {
    await notify(A, 'off');
    expect(await owner.notification.count({ where: { userId: ids.off } })).toBe(0);

    await expect(
      prisma.withTenant({ companyId: A }, async (tx) => {
        await svc.notifyInTx(tx, { companyId: A, userId: ids.alice!, type: 'system.test', vars: { name: 'X' } });
        throw new Error('business step failed');
      }),
    ).rejects.toThrow('business step failed');
    expect(await owner.notification.count({ where: { userId: ids.alice } })).toBe(0);
    expect(await owner.notificationDelivery.count({ where: { companyId: A } })).toBe(0);
  });

  it('rejects unknown notification types', async () => {
    await expect(notify(A, 'alice', {}, 'made.up')).rejects.toThrow(/Unknown notification type/);
  });
});

describe('preferences', () => {
  it('lets users mute channels per type or for everything, with specific settings winning', async () => {
    const alice = await as('alice');
    expect((await alice.put('/notification-preferences', { type: 'system.test', channel: 'in_app', enabled: false })).status).toBe(200);
    await notify(A, 'alice');
    expect((await alice.get('/notifications')).body.meta.total).toBe(0); // hidden from inbox
    expect(await owner.notificationDelivery.count({ where: { companyId: A } })).toBe(1); // email still queued

    await alice.put('/notification-preferences', { type: '*', channel: 'email', enabled: false });
    await notify(A, 'alice');
    expect(await owner.notificationDelivery.count({ where: { companyId: A } })).toBe(1); // no new email

    await alice.put('/notification-preferences', { type: 'system.test', channel: 'email', enabled: true }); // specific beats '*'
    await notify(A, 'alice');
    expect(await owner.notificationDelivery.count({ where: { companyId: A } })).toBe(2);

    await alice.put('/notification-preferences', { type: '*', channel: 'in_app', enabled: false });
    await alice.put('/notification-preferences', { type: 'system.test', channel: 'email', enabled: false });
    const before = await owner.notification.count({ where: { userId: ids.alice } });
    await notify(A, 'alice');
    expect(await owner.notification.count({ where: { userId: ids.alice } })).toBe(before); // nothing wanted -> nothing created

    const prefs = (await alice.get('/notification-preferences')).body.data;
    expect(prefs.knownTypes).toContain('workflow.approved');
    expect(prefs.preferences.length).toBe(4);
  });

  it('validates input and keeps preferences per user', async () => {
    const alice = await as('alice');
    expect((await alice.put('/notification-preferences', { type: 'nope', channel: 'email', enabled: false })).status).toBe(422);
    expect((await alice.put('/notification-preferences', { type: '*', channel: 'sms', enabled: false })).status).toBe(400);
    await alice.put('/notification-preferences', { type: '*', channel: 'email', enabled: false });
    const carol = await as('carol');
    expect((await carol.get('/notification-preferences')).body.data.preferences).toEqual([]);
  });
});

describe('templates', () => {
  it('lets admins customise and reset templates; others cannot', async () => {
    const alice = await as('alice');
    expect((await alice.get('/notification-templates')).status).toBe(403);
    expect((await alice.put('/notification-templates/system.test', { title: 'x', body: 'y' })).status).toBe(403);

    const admin = await as('admin');
    const defaults = (await admin.get('/notification-templates')).body.data as { type: string; customized: boolean }[];
    expect(defaults.find((t) => t.type === 'system.test')!.customized).toBe(false);

    const saved = await admin.put('/notification-templates/system.test', { title: 'Hey {{name}}!', body: 'Welcome, {{name}}.', emailSubject: 'Subject for {{name}}' });
    expect(saved.body.data).toMatchObject({ customized: true, title: 'Hey {{name}}!' });
    await notify(A, 'alice', { name: 'Alice' });
    const n = await owner.notification.findFirstOrThrow({ where: { userId: ids.alice } });
    expect(n).toMatchObject({ title: 'Hey Alice!', body: 'Welcome, Alice.' });
    expect((await owner.notificationDelivery.findFirstOrThrow({ where: { notificationId: n.id } })).subject).toBe('Subject for Alice');

    expect((await admin.put('/notification-templates/not.real', { title: 'x', body: 'y' })).status).toBe(404);
    expect((await admin.put('/notification-templates/system.test', { title: '', body: 'y' })).status).toBe(400);

    expect((await admin.del('/notification-templates/system.test')).body.data.customized).toBe(false);
    await notify(A, 'alice', { name: 'Alice' });
    expect((await owner.notification.findMany({ where: { userId: ids.alice }, orderBy: { createdAt: 'desc' } }))[0]!.title).toBe('Test notification');
  });

  it('keeps each company\'s customisation private', async () => {
    const admin = await as('admin');
    await admin.put('/notification-templates/system.test', { title: 'A only', body: 'A body' });
    const adminB = await as('adminb');
    expect((await adminB.get('/notification-templates')).body.data.find((t: { type: string }) => t.type === 'system.test').customized).toBe(false);
    await notify(B, 'bob', { name: 'Bob' });
    expect((await owner.notification.findFirstOrThrow({ where: { userId: ids.bob } })).title).toBe('Test notification');
  });

  it('escapes HTML in the email body and does not execute template expressions', async () => {
    const admin = await as('admin');
    await admin.put('/notification-templates/system.test', { title: 'T', body: 'Hi {{name}} {{ 1+1 }}' });
    await notify(A, 'alice', { name: '<script>alert(1)</script>' });
    const d = await owner.notificationDelivery.findFirstOrThrow({ where: { companyId: A } });
    expect(d.bodyHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(d.bodyHtml).not.toContain('<script>');
    expect(d.bodyText).toContain('{{ 1+1 }}'); // left as literal text
  });
});

describe('email delivery', () => {
  it('sends pending emails once and records the result', async () => {
    await notify(A, 'alice', { name: 'Alice' });
    const r = await dispatcher.processPending();
    expect(r).toEqual({ sent: 1, retried: 0, failed: 0 });
    expect(transport.sent).toHaveLength(1);
    expect(transport.sent[0]).toMatchObject({ to: email('alice'), subject: 'Test notification' });
    const d = await owner.notificationDelivery.findFirstOrThrow({ where: { companyId: A } });
    expect(d).toMatchObject({ status: 'sent', attempts: 1 });
    expect(d.sentAt).not.toBeNull();
    expect(await dispatcher.processPending()).toEqual({ sent: 0, retried: 0, failed: 0 }); // never resent
    expect(transport.sent).toHaveLength(1);
  });

  it('retries with exponential backoff and gives up after the maximum attempts', async () => {
    await notify(A, 'alice');
    transport.failWith = 'SMTP down';
    const t0 = new Date();

    expect(await dispatcher.processPending(20, t0)).toEqual({ sent: 0, retried: 1, failed: 0 });
    let d = await owner.notificationDelivery.findFirstOrThrow({ where: { companyId: A } });
    expect(d).toMatchObject({ status: 'pending', attempts: 1, lastError: 'SMTP down' });
    expect(d.nextAttemptAt.getTime()).toBeGreaterThanOrEqual(t0.getTime() + 30_000 - 1);

    // not due yet -> untouched
    expect(await dispatcher.processPending(20, new Date(t0.getTime() + 10_000))).toEqual({ sent: 0, retried: 0, failed: 0 });

    // backoff doubles: 30s, 60s, 120s, 240s
    let clock = t0.getTime();
    for (let attempt = 2; attempt < MAX_DELIVERY_ATTEMPTS; attempt++) {
      clock += 30_000 * 2 ** (attempt - 1) + 1000;
      expect((await dispatcher.processPending(20, new Date(clock))).retried).toBe(1);
    }
    clock += 30_000 * 2 ** (MAX_DELIVERY_ATTEMPTS - 1) + 1000;
    expect(await dispatcher.processPending(20, new Date(clock))).toEqual({ sent: 0, retried: 0, failed: 1 });
    d = await owner.notificationDelivery.findFirstOrThrow({ where: { companyId: A } });
    expect(d).toMatchObject({ status: 'failed', attempts: MAX_DELIVERY_ATTEMPTS });
    expect(await dispatcher.processPending(20, new Date(clock + 10 * 86_400_000))).toEqual({ sent: 0, retried: 0, failed: 0 });
  });

  it('recovers when the provider comes back', async () => {
    await notify(A, 'alice');
    transport.failWith = 'temporary';
    const t0 = new Date();
    await dispatcher.processPending(20, t0);
    transport.failWith = null;
    expect(await dispatcher.processPending(20, new Date(t0.getTime() + 31_000))).toMatchObject({ sent: 1 });
    expect((await owner.notificationDelivery.findFirstOrThrow({ where: { companyId: A } })).status).toBe('sent');
  });

  it('two dispatchers running together never send the same email twice', async () => {
    for (let i = 0; i < 6; i++) await notify(A, 'alice', { name: `n${i}` });
    const results = await Promise.all([dispatcher.processPending(3), dispatcher.processPending(3), dispatcher.processPending(3)]);
    expect(results.reduce((s, r) => s + r.sent, 0)).toBe(6);
    expect(new Set(transport.sent.map((m) => m.text)).size).toBe(6);
  });
});
