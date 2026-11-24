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

let app: INestApplication;
let audit: AuditService;
let companyA: string;
let companyB: string;
let companyC: string; // user has no access here
let branch1: string;

const email = (n: string) => `${n}@authtest.invalid`;

async function cleanup() {
  const users = await owner.user.findMany({ where: { email: { endsWith: '@authtest.invalid' } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  await owner.userSession.deleteMany({ where: { userId: { in: ids } } });
  await owner.userRoleAssignment.deleteMany({ where: { userId: { in: ids } } });
  await owner.user.deleteMany({ where: { id: { in: ids } } });
  await owner.branch.deleteMany({ where: { company: { name: { startsWith: 'AuthTest' } } } });
  await owner.company.deleteMany({ where: { name: { startsWith: 'AuthTest' } } });
}

async function makeUser(name: string, grants: { company: string; role: string; branchId?: string }[], status = 'active') {
  const roles = await owner.role.findMany({ where: { companyId: null } });
  const user = await owner.user.create({
    data: { email: email(name), fullName: name, passwordHash: await passwords.hash(PASSWORD), status },
  });
  for (const g of grants) {
    await owner.userRoleAssignment.create({
      data: { userId: user.id, roleId: roles.find((r) => r.name === g.role)!.id, companyId: g.company, branchId: g.branchId ?? null },
    });
  }
  return user;
}

beforeAll(async () => {
  await cleanup();
  await seedPermissionsAndRoles(owner);
  companyA = (await owner.company.create({ data: { name: 'AuthTest A' } })).id;
  companyB = (await owner.company.create({ data: { name: 'AuthTest B' } })).id;
  companyC = (await owner.company.create({ data: { name: 'AuthTest C' } })).id;
  branch1 = (await owner.branch.create({ data: { companyId: companyA, code: 'B1', name: 'Branch 1' } })).id;

  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  configureApp(app, ['http://localhost:3000']);
  await app.init();
  audit = app.get(AuditService);
});

afterAll(async () => {
  await cleanup();
  await app.close();
  await owner.$disconnect();
});

const server = () => app.getHttpServer();
const cookiesOf = (res: request.Response): string[] => (res.headers['set-cookie'] as unknown as string[] | undefined) ?? [];
const cookieValue = (res: request.Response, name: string) =>
  new RegExp(`${name}=([^;]*)`).exec(cookiesOf(res).find((c) => c.startsWith(`${name}=`)) ?? '')?.[1];

async function login(agent: ReturnType<typeof request.agent>, who: string, extra: object = {}) {
  const res = await agent.post('/api/v1/auth/login').send({ email: email(who), password: PASSWORD, ...extra });
  return { res, csrf: cookieValue(res, 'erp_csrf') };
}

describe('login', () => {
  it('sets httpOnly session cookies, a readable CSRF cookie, and never returns tokens in the body', async () => {
    await makeUser('login1', [{ company: companyA, role: 'Company Admin' }]);
    const { res } = await login(request.agent(server()), 'login1');
    expect(res.status).toBe(200);
    const cookies = cookiesOf(res);
    expect(cookies.find((c) => c.startsWith('erp_at='))).toMatch(/HttpOnly/i);
    expect(cookies.find((c) => c.startsWith('erp_rt='))).toMatch(/HttpOnly/i);
    expect(cookies.find((c) => c.startsWith('erp_csrf='))).not.toMatch(/HttpOnly/i);
    expect(cookies.every((c) => /SameSite=Lax/i.test(c))).toBe(true);
    expect(JSON.stringify(res.body)).not.toMatch(/eyJ/); // no JWT in body
    expect(res.body.data.permissions).toContain('employees.view');
    expect(res.body.data.activeCompanyId).toBe(companyA);
  });

  it('gives the same response for unknown user and wrong password', async () => {
    await makeUser('login2', [{ company: companyA, role: 'Employee' }]);
    const bad = await request(server()).post('/api/v1/auth/login').send({ email: email('login2'), password: 'wrong-password-1' });
    const unknown = await request(server()).post('/api/v1/auth/login').send({ email: email('nobody'), password: 'wrong-password-1' });
    expect(bad.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(bad.body.message).toBe(unknown.body.message);
    expect(bad.body.error.code).toBe(unknown.body.error.code);
  });

  it('is case-insensitive on email and rejects malformed input with field errors', async () => {
    await makeUser('login3', [{ company: companyA, role: 'Employee' }]);
    const ok = await request(server()).post('/api/v1/auth/login').send({ email: email('LOGIN3').toUpperCase(), password: PASSWORD });
    expect(ok.status).toBe(200);
    const bad = await request(server()).post('/api/v1/auth/login').send({ email: 'x', password: '', extra: 1 });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('refuses users with no company access and disabled users', async () => {
    await makeUser('noco', []);
    expect((await request(server()).post('/api/v1/auth/login').send({ email: email('noco'), password: PASSWORD })).status).toBe(403);
    await makeUser('off', [{ company: companyA, role: 'Employee' }], 'disabled');
    expect((await request(server()).post('/api/v1/auth/login').send({ email: email('off'), password: PASSWORD })).status).toBe(401);
  });

  it('locks the account after repeated failures, even for the correct password', async () => {
    const u = await makeUser('lock', [{ company: companyA, role: 'Employee' }]);
    for (let i = 0; i < 5; i++) {
      await request(server()).post('/api/v1/auth/login').send({ email: email('lock'), password: 'nope-nope-nope' }).expect(401);
    }
    const res = await request(server()).post('/api/v1/auth/login').send({ email: email('lock'), password: PASSWORD });
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Invalid credentials'); // lock state is not revealed
    expect((await owner.user.findUniqueOrThrow({ where: { id: u.id } })).lockedUntil).not.toBeNull();
  });
});

describe('authenticated requests', () => {
  it('rejects requests without a session and accepts cookie or bearer sessions', async () => {
    await makeUser('me1', [{ company: companyA, role: 'Cashier', branchId: branch1 }]);
    await request(server()).get('/api/v1/auth/me').expect(401);

    const agent = request.agent(server());
    const { res } = await login(agent, 'me1');
    const me = await agent.get('/api/v1/auth/me').expect(200);
    expect(me.body.data.user.email).toBe(email('me1'));
    expect(me.body.data.permissions).toContain('pos.sales.create');
    expect(me.body.data.permissions).not.toContain('employees.delete');
    expect(me.body.data.branchIds).toEqual([branch1]);

    const bearer = await request(server()).get('/api/v1/auth/me').set('Authorization', `Bearer ${cookieValue(res, 'erp_at')}`);
    expect(bearer.status).toBe(200);
  });

  it('rejects a forged or tampered token', async () => {
    const res = await request(server()).get('/api/v1/auth/me').set('Authorization', 'Bearer eyJhbGciOiJIUzI1NiJ9.e30.bad');
    expect(res.status).toBe(401);
  });

  it('enforces CSRF on cookie-authenticated mutations but not on bearer calls', async () => {
    await makeUser('csrf', [{ company: companyA, role: 'Company Admin' }, { company: companyB, role: 'Employee' }]);
    const agent = request.agent(server());
    const { res, csrf } = await login(agent, 'csrf');

    const missing = await agent.post('/api/v1/auth/switch-company').send({ companyId: companyB });
    expect(missing.status).toBe(403);
    expect(missing.body.error.code).toBe('CSRF_INVALID');
    expect((await agent.post('/api/v1/auth/switch-company').set('x-csrf-token', 'wrong').send({ companyId: companyB })).status).toBe(403);
    expect((await agent.post('/api/v1/auth/switch-company').set('x-csrf-token', csrf!).send({ companyId: companyB })).status).toBe(200);

    const bearer = await request(server()).post('/api/v1/auth/switch-company')
      .set('Authorization', `Bearer ${cookieValue(res, 'erp_at')}`).send({ companyId: companyA });
    expect(bearer.status).toBe(200);
  });
});

describe('company switching and tenant scoping', () => {
  it('changes permissions with the active company and refuses companies without a role', async () => {
    await makeUser('multi', [{ company: companyA, role: 'Company Admin' }, { company: companyB, role: 'Employee' }]);
    const agent = request.agent(server());
    const { csrf } = await login(agent, 'multi');
    const asAdmin = (await agent.get('/api/v1/auth/me')).body.data.permissions as string[];
    expect(asAdmin).toContain('payroll.approve');

    const sw = await agent.post('/api/v1/auth/switch-company').set('x-csrf-token', csrf!).send({ companyId: companyB });
    expect(sw.status).toBe(200);
    const asEmployee = (await agent.get('/api/v1/auth/me')).body.data.permissions as string[];
    expect(asEmployee).not.toContain('payroll.approve');
    expect(asEmployee).toContain('leave.apply');

    const denied = await agent.post('/api/v1/auth/switch-company').set('x-csrf-token', csrf!).send({ companyId: companyC });
    expect(denied.status).toBe(403);
    expect((await agent.get('/api/v1/auth/me')).body.data.activeCompanyId).toBe(companyB); // unchanged
  });

  it('cannot log in to a company the user has no role in', async () => {
    await makeUser('scope', [{ company: companyA, role: 'Employee' }]);
    const res = await request(server()).post('/api/v1/auth/login').send({ email: email('scope'), password: PASSWORD, companyId: companyB });
    expect(res.status).toBe(403);
  });

  it('immediately honours revoked role assignments and disabled accounts', async () => {
    const u = await makeUser('revoke', [{ company: companyA, role: 'Employee' }]);
    const agent = request.agent(server());
    await login(agent, 'revoke');
    await agent.get('/api/v1/auth/me').expect(200);
    await owner.userRoleAssignment.deleteMany({ where: { userId: u.id } });
    await agent.get('/api/v1/auth/me').expect(403);

    const u2 = await makeUser('disable', [{ company: companyA, role: 'Employee' }]);
    const agent2 = request.agent(server());
    await login(agent2, 'disable');
    await owner.user.update({ where: { id: u2.id }, data: { status: 'disabled' } });
    await agent2.get('/api/v1/auth/me').expect(401);
  });
});

describe('refresh tokens', () => {
  it('rotates on every refresh and revokes the whole family when an old token is replayed', async () => {
    await makeUser('rot', [{ company: companyA, role: 'Employee' }]);
    const agent = request.agent(server());
    const { res: first, csrf } = await login(agent, 'rot');
    const oldRefresh = cookieValue(first, 'erp_rt')!;

    const r1 = await agent.post('/api/v1/auth/refresh').set('x-csrf-token', csrf!);
    expect(r1.status).toBe(200);
    const newRefresh = cookieValue(r1, 'erp_rt')!;
    expect(newRefresh).not.toBe(oldRefresh);
    await agent.get('/api/v1/auth/me').expect(200); // new access cookie works

    // attacker replays the original (already rotated) refresh token
    const replay = await request(server()).post('/api/v1/auth/refresh')
      .set('Cookie', [`erp_rt=${oldRefresh}`, `erp_csrf=${csrf}`]).set('x-csrf-token', csrf!);
    expect(replay.status).toBe(401);

    // the legitimate holder of the newer token is now logged out too (family revoked)
    const after = await request(server()).post('/api/v1/auth/refresh')
      .set('Cookie', [`erp_rt=${newRefresh}`, `erp_csrf=${csrf}`]).set('x-csrf-token', csrf!);
    expect(after.status).toBe(401);
    await agent.get('/api/v1/auth/me').expect(401);
  });

  it('requires CSRF and rejects malformed refresh tokens', async () => {
    await makeUser('rot2', [{ company: companyA, role: 'Employee' }]);
    const agent = request.agent(server());
    await login(agent, 'rot2');
    expect((await agent.post('/api/v1/auth/refresh')).status).toBe(403);
    const junk = await request(server()).post('/api/v1/auth/refresh')
      .set('Cookie', ['erp_rt=garbage', 'erp_csrf=x']).set('x-csrf-token', 'x');
    expect(junk.status).toBe(401);
  });

  it('only one of two concurrent refreshes can win', async () => {
    await makeUser('race', [{ company: companyA, role: 'Employee' }]);
    const { res, csrf } = await login(request.agent(server()), 'race');
    const send = () => request(server()).post('/api/v1/auth/refresh')
      .set('Cookie', [`erp_rt=${cookieValue(res, 'erp_rt')}`, `erp_csrf=${csrf}`]).set('x-csrf-token', csrf!);
    const statuses = (await Promise.all([send(), send()])).map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 200).length).toBeLessThanOrEqual(1);
    expect(statuses).toContain(401);
  });
});

describe('logout and sessions', () => {
  it('logout revokes the session so the old access token stops working', async () => {
    await makeUser('out', [{ company: companyA, role: 'Employee' }]);
    const agent = request.agent(server());
    const { res, csrf } = await login(agent, 'out');
    const access = cookieValue(res, 'erp_at')!;
    expect((await agent.post('/api/v1/auth/logout')).status).toBe(403); // CSRF required
    expect((await agent.post('/api/v1/auth/logout').set('x-csrf-token', csrf!)).status).toBe(200);
    expect((await request(server()).get('/api/v1/auth/me').set('Authorization', `Bearer ${access}`)).status).toBe(401);
  });

  it('lists own sessions and can revoke another one, but not someone else\'s', async () => {
    await makeUser('sess', [{ company: companyA, role: 'Employee' }]);
    await makeUser('sess-other', [{ company: companyA, role: 'Employee' }]);
    const a1 = request.agent(server());
    const a2 = request.agent(server());
    const { csrf } = await login(a1, 'sess');
    await login(a2, 'sess');
    const other = request.agent(server());
    await login(other, 'sess-other');
    const otherSession = (await other.get('/api/v1/auth/sessions')).body.data[0].id as string;

    const list = (await a1.get('/api/v1/auth/sessions')).body.data as { id: string; current: boolean }[];
    expect(list).toHaveLength(2);
    const target = list.find((s) => !s.current)!;
    expect((await a1.delete(`/api/v1/auth/sessions/${target.id}`).set('x-csrf-token', csrf!)).status).toBe(200);
    expect((await a1.get('/api/v1/auth/sessions')).body.data).toHaveLength(1);
    expect((await a1.delete(`/api/v1/auth/sessions/${otherSession}`).set('x-csrf-token', csrf!)).status).toBe(404);
  });
});

describe('audit trail', () => {
  it('records logins in a verifiable hash chain and detects tampering', async () => {
    await makeUser('aud', [{ company: companyC, role: 'Employee' }]);
    for (let i = 0; i < 3; i++) await login(request.agent(server()), 'aud');
    const before = await audit.verifyChain(companyC);
    expect(before).toEqual({ ok: true, checked: 3 });

    // tamper as the table owner (needs DDL to defeat the trigger; the chain must still expose it)
    await owner.$executeRaw`ALTER TABLE audit_logs DISABLE TRIGGER audit_logs_no_update_delete`;
    await owner.$executeRaw`UPDATE audit_logs SET action = 'forged' WHERE company_id = ${companyC}::uuid AND seq = 2`;
    await owner.$executeRaw`ALTER TABLE audit_logs ENABLE TRIGGER audit_logs_no_update_delete`;
    expect(await audit.verifyChain(companyC)).toEqual({ ok: false, checked: 1, brokenAtSeq: 2 });
  });

  it('records failed logins at platform level without a company', async () => {
    await request(server()).post('/api/v1/auth/login').send({ email: email('ghost'), password: 'whatever-123' }).expect(401);
    const rows = await owner.auditLog.findMany({ where: { action: 'login_failed', companyId: null }, orderBy: { createdAt: 'desc' }, take: 1 });
    expect(rows[0]?.after).toMatchObject({ reason: 'unknown_user' });
  });
});
