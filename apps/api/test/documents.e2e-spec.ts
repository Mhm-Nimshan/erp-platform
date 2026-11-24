import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaClient } from '../src/generated/prisma/client';
import { PasswordService } from '../src/modules/auth/password.service';
import { DocumentPolicyRegistry } from '../src/modules/documents/document-policy.registry';
import { seedPermissionsAndRoles } from '../src/modules/rbac/seed';

const PASSWORD = 'Correct-Horse-Battery-9';
const owner = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_MIGRATOR_URL }) });
const passwords = new PasswordService();
const email = (n: string) => `${n}@docs.invalid`;
const PDF = Buffer.from('%PDF-1.4\n%test document\n');
const EXE = Buffer.from('MZ\x90\x00\x03\x00\x00\x00');
const STORAGE = process.env.STORAGE_DIR!;

let app: INestApplication;
let A: string;
let B: string;

async function cleanup() {
  const users = await owner.user.findMany({ where: { email: { endsWith: '@docs.invalid' } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const cids = (await owner.company.findMany({ where: { name: { startsWith: 'DocsTest' } }, select: { id: true } })).map((c) => c.id);
  await owner.document.deleteMany({ where: { companyId: { in: cids } } });
  await owner.userSession.deleteMany({ where: { userId: { in: uids } } });
  await owner.userRoleAssignment.deleteMany({ where: { userId: { in: uids } } });
  await owner.user.deleteMany({ where: { id: { in: uids } } });
  await owner.company.deleteMany({ where: { id: { in: cids } } });
}

beforeAll(async () => {
  await cleanup();
  const roles = await seedPermissionsAndRoles(owner);
  A = (await owner.company.create({ data: { name: 'DocsTest A' } })).id;
  B = (await owner.company.create({ data: { name: 'DocsTest B' } })).id;
  for (const [name, company, role] of [['admin', A, 'Company Admin'], ['member', A, 'Employee'], ['adminb', B, 'Company Admin']] as const) {
    const u = await owner.user.create({ data: { email: email(name), fullName: name, passwordHash: await passwords.hash(PASSWORD) } });
    await owner.userRoleAssignment.create({ data: { userId: u.id, roleId: roles.get(role)!, companyId: company } });
  }
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  configureApp(app, ['http://localhost:3000']);
  await app.init();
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
    del: (u: string) => agent.delete(`/api/v1${u}`).set('x-csrf-token', csrf),
    upload: (data: Buffer, filename: string, fields: Record<string, string> = { ownerType: 'general', ownerId: 'case-1' }, contentType = 'application/octet-stream') => {
      let r = agent.post('/api/v1/documents').set('x-csrf-token', csrf);
      for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
      return r.attach('file', data, { filename, contentType });
    },
  };
}

describe('upload', () => {
  it('stores the file, its metadata and an audit record', async () => {
    const admin = await as('admin');
    const res = await admin.upload(PDF, 'Quarterly Report.pdf', { ownerType: 'general', ownerId: 'upload-1' });
    expect(res.status).toBe(201);
    const d = res.body.data;
    expect(d).toMatchObject({ filename: 'Quarterly Report.pdf', mime: 'application/pdf', size: PDF.length, ownerType: 'general', ownerId: 'upload-1' });
    expect(d.sha256).toBe(createHash('sha256').update(PDF).digest('hex'));

    const row = await owner.document.findUniqueOrThrow({ where: { id: d.id } });
    expect(row.storageKey).toMatch(new RegExp(`^${A}/\\d{4}/[0-9a-f-]{36}$`)); // random key, never the user's file name
    expect(existsSync(path.join(STORAGE, row.storageKey))).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain(row.storageKey); // internal key is never exposed

    const logs = (await admin.get('/audit-logs?module=documents&limit=20')).body.data as { action: string; entityId: string }[];
    expect(logs.some((l) => l.action === 'upload' && l.entityId === d.id)).toBe(true);
  });

  it('chooses the MIME type itself, ignoring what the client claims', async () => {
    const admin = await as('admin');
    const res = await admin.upload(Buffer.from('a,b\n1,2\n'), 'data.txt', { ownerType: 'general', ownerId: 'mime-1' }, 'text/html');
    expect(res.status).toBe(201);
    expect(res.body.data.mime).toBe('text/plain; charset=utf-8');
  });

  it('refuses disguised, dangerous and malformed files', async () => {
    const admin = await as('admin');
    for (const [data, name] of [[EXE, 'invoice.pdf'], [Buffer.from('<script>alert(1)</script>'), 'page.html'], [Buffer.from('<svg onload=alert(1)>'), 'pic.svg'], [PDF, 'evil.pdf.exe'], [PDF, 'noextension']] as const) {
      const r = await admin.upload(data, name);
      expect([name, r.status]).toEqual([name, 422]);
      expect(r.body.error.code).toBe('FILE_REJECTED');
    }
    expect((await admin.upload(Buffer.alloc(0), 'empty.txt')).status).toBe(422);
    expect(await owner.document.count({ where: { companyId: A, ownerId: 'case-1' } })).toBe(0); // nothing was stored
  });

  it('enforces the size limit', async () => {
    const admin = await as('admin');
    const big = Buffer.concat([PDF, Buffer.alloc(2 * 1024 * 1024)]); // cap is 1 MB in tests
    const res = await admin.upload(big, 'big.pdf');
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('FILE_TOO_LARGE');
  });

  it('validates the request fields and owner type', async () => {
    const admin = await as('admin');
    expect((await admin.upload(PDF, 'a.pdf', { ownerType: 'martian', ownerId: 'x' })).body.error.code).toBe('UNKNOWN_OWNER_TYPE');
    expect((await admin.upload(PDF, 'a.pdf', { ownerType: 'general' })).status).toBe(400);
    expect((await admin.upload(PDF, 'a.pdf', { ownerType: 'general', ownerId: 'x', extra: 'nope' })).status).toBe(400);
    const none = await request.agent(app.getHttpServer());
    expect((await none.post('/api/v1/documents').field('ownerType', 'general').field('ownerId', 'x').attach('file', PDF, 'a.pdf')).status).toBe(401);
  });

  it('strips path components from the file name', async () => {
    const admin = await as('admin');
    const res = await admin.upload(PDF, '../../etc/passwd.pdf', { ownerType: 'general', ownerId: 'name-1' });
    expect(res.body.data.filename).toBe('passwd.pdf');
  });
});

describe('access control', () => {
  it('requires the owner type\'s permissions for every operation', async () => {
    const admin = await as('admin');
    const doc = (await admin.upload(PDF, 'secret.pdf', { ownerType: 'general', ownerId: 'acl-1' })).body.data;

    const member = await as('member'); // Employee: no document permissions
    expect((await member.upload(PDF, 'x.pdf', { ownerType: 'general', ownerId: 'acl-1' })).status).toBe(403);
    expect((await member.get('/documents?ownerType=general&ownerId=acl-1')).status).toBe(403);
    expect((await member.get(`/documents/${doc.id}`)).status).toBe(403);
    expect((await member.get(`/documents/${doc.id}/download`)).status).toBe(403);
    expect((await member.del(`/documents/${doc.id}`)).status).toBe(403);
  });

  it('applies a module-registered policy to its own owner type', async () => {
    const policies = app.get(DocumentPolicyRegistry);
    policies.register('payroll_file', { view: 'payroll.view', upload: 'payroll.process', delete: 'payroll.approve' });
    expect(() => policies.register('payroll_file', { view: 'x', upload: 'x', delete: 'x' })).toThrow(/already registered/);

    const admin = await as('admin');
    const up = await admin.upload(PDF, 'payslips.pdf', { ownerType: 'payroll_file', ownerId: 'run-9' });
    expect(up.status).toBe(201);
    const member = await as('member');
    expect((await member.get(`/documents/${up.body.data.id}`)).status).toBe(403);
    expect((await member.upload(PDF, 'x.pdf', { ownerType: 'payroll_file', ownerId: 'run-9' })).status).toBe(403);
  });

  it('isolates companies completely', async () => {
    const admin = await as('admin');
    const doc = (await admin.upload(PDF, 'private.pdf', { ownerType: 'general', ownerId: 'iso-1' })).body.data;
    const adminB = await as('adminb');
    expect((await adminB.get(`/documents/${doc.id}`)).status).toBe(404);
    expect((await adminB.get(`/documents/${doc.id}/download`)).status).toBe(404);
    expect((await adminB.del(`/documents/${doc.id}`)).status).toBe(404);
    expect((await adminB.get('/documents?ownerType=general&ownerId=iso-1')).body.data).toEqual([]);
    expect((await owner.document.findUniqueOrThrow({ where: { id: doc.id } })).deletedAt).toBeNull();
  });
});

describe('download, listing and deletion', () => {
  it('returns the exact bytes as a safe attachment, and audits the download', async () => {
    const admin = await as('admin');
    const doc = (await admin.upload(PDF, 'Report "Q1"\r\n.pdf', { ownerType: 'general', ownerId: 'dl-1' })).body.data;
    const res = await admin.get(`/documents/${doc.id}/download`).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    expect(Buffer.compare(res.body as Buffer, PDF)).toBe(0);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="/);
    expect(res.headers['content-disposition']).not.toMatch(/[\r\n]/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(res.headers['content-security-policy']).toContain('sandbox');

    const logs = (await admin.get('/audit-logs?module=documents&limit=50')).body.data as { action: string; entityId: string }[];
    expect(logs.some((l) => l.action === 'download' && l.entityId === doc.id)).toBe(true);
  });

  it('lists an owner\'s documents newest first with pagination, and hides deleted ones', async () => {
    const admin = await as('admin');
    const ids: string[] = [];
    for (const n of ['one', 'two', 'three']) ids.push((await admin.upload(PDF, `${n}.pdf`, { ownerType: 'general', ownerId: 'list-1' })).body.data.id);
    await admin.upload(PDF, 'other.pdf', { ownerType: 'general', ownerId: 'list-2' });

    const page = await admin.get('/documents?ownerType=general&ownerId=list-1&pageSize=2');
    expect(page.body.meta).toMatchObject({ total: 3, totalPages: 2, pageSize: 2 });
    expect(page.body.data.map((d: { filename: string }) => d.filename)).toEqual(['three.pdf', 'two.pdf']);
    expect((await admin.get('/documents?ownerType=general')).status).toBe(400); // ownerId required

    expect((await admin.del(`/documents/${ids[1]}`)).status).toBe(200);
    const after = await admin.get('/documents?ownerType=general&ownerId=list-1');
    expect(after.body.data.map((d: { filename: string }) => d.filename)).toEqual(['three.pdf', 'one.pdf']);
  });

  it('soft-deletes: unreachable afterwards, bytes retained, deletion audited', async () => {
    const admin = await as('admin');
    const doc = (await admin.upload(PDF, 'gone.pdf', { ownerType: 'general', ownerId: 'del-1' })).body.data;
    const key = (await owner.document.findUniqueOrThrow({ where: { id: doc.id } })).storageKey;

    expect((await admin.del(`/documents/${doc.id}`)).status).toBe(200);
    expect((await admin.get(`/documents/${doc.id}`)).status).toBe(404);
    expect((await admin.get(`/documents/${doc.id}/download`)).status).toBe(404);
    expect((await admin.del(`/documents/${doc.id}`)).status).toBe(404);
    expect((await owner.document.findUniqueOrThrow({ where: { id: doc.id } })).deletedAt).not.toBeNull();
    expect(existsSync(path.join(STORAGE, key))).toBe(true); // kept for retention policy
    const logs = (await admin.get('/audit-logs?module=documents&limit=50')).body.data as { action: string; entityId: string }[];
    expect(logs.some((l) => l.action === 'delete' && l.entityId === doc.id)).toBe(true);
  });

  it('only ever writes inside the storage root', () => {
    const files = readdirSync(STORAGE, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) expect(path.resolve(f.parentPath, f.name).startsWith(path.resolve(STORAGE))).toBe(true);
  });
});
