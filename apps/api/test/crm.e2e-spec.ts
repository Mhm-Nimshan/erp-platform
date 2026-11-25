import request from 'supertest';
import { PrismaService } from '../src/database/prisma.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { Client, crmHarness } from './crm-harness';

jest.setTimeout(60_000);

const h = crmHarness('crm');
const { owner, ids } = h;
let n = 0;
const uniq = () => `${Date.now().toString(36)}${++n}`;

let admin: Client;
let mgr: Client;
let rep1: Client;
let rep2: Client;
let brrep: Client;

const leadBody = (over: Record<string, unknown> = {}) => {
  const u = uniq();
  return { firstName: 'Nimal', lastName: `Silva${u}`, email: `nimal.${u}@lead.test`, phone: `07${String(10000000 + n * 7919).slice(-8)}`, ...over };
};

beforeAll(async () => {
  await h.init();
  await h.mkUser('admin', 'Company Admin');
  await h.mkUser('mgr', 'Sales Manager');
  await h.mkUser('rep1', 'Sales Representative');
  await h.mkUser('rep2', 'Sales Representative');
  await h.mkUser('brrep', 'Sales Representative', { branchId: ids.br2 });
  await h.mkUser('cashier', 'Cashier');
  await h.mkUser('emp', 'Employee');
  await h.mkUser('outsider', 'Company Admin', { company: h.B });
  await h.boot();
  admin = await h.as('admin');
  mgr = await h.as('mgr');
  rep1 = await h.as('rep1');
  rep2 = await h.as('rep2');
  brrep = await h.as('brrep');
});

afterAll(() => h.close());

// ===================================================================== configuration
describe('catalogues and configuration', () => {
  it('manages lead sources with validation, uniqueness and optimistic locking', async () => {
    expect((await admin.post('/crm/lead-sources', { code: 'bad code', name: 'x' })).status).toBe(400);
    const web = await admin.post('/crm/lead-sources', { code: 'web', name: 'Website' });
    expect(web.status).toBe(201);
    expect(web.body.data).toMatchObject({ code: 'WEB', name: 'Website', isActive: true, version: 1 });
    ids.srcWeb = web.body.data.id;
    expect((await admin.post('/crm/lead-sources', { code: 'WEB', name: 'Again' })).body.error.code).toBe('DUPLICATE_CODE');
    ids.srcRef = (await admin.post('/crm/lead-sources', { code: 'REF', name: 'Referral' })).body.data.id;
    const old = (await admin.post('/crm/lead-sources', { code: 'OLD', name: 'Old source' })).body.data;
    expect((await admin.patch(`/crm/lead-sources/${old.id}`, { version: 1, isActive: false })).body.data).toMatchObject({ isActive: false, version: 2 });
    expect((await admin.patch(`/crm/lead-sources/${old.id}`, { version: 1, name: 'stale' })).body.error.code).toBe('VERSION_MISMATCH');

    const listed = (await rep1.get('/crm/lead-sources?pageSize=50')).body.data.map((s: { code: string }) => s.code);
    expect(listed).toEqual(expect.arrayContaining(['WEB', 'REF']));
    expect(listed).not.toContain('OLD');
    expect((await rep1.get('/crm/lead-sources?includeInactive=true')).body.data.map((s: { code: string }) => s.code)).toContain('OLD');
    expect((await rep1.get('/crm/lead-sources?includeInactive=false')).body.data.map((s: { code: string }) => s.code)).not.toContain('OLD');
    expect((await rep1.post('/crm/lead-sources', { code: 'NOPE', name: 'Rep made' })).status).toBe(403);
    expect((await (await h.as('outsider')).get('/crm/lead-sources')).body.data).toEqual([]);
  });

  it('manages customer categories', async () => {
    const c = await admin.post('/crm/customer-categories', { code: 'vip', name: 'VIP' });
    expect(c.status).toBe(201);
    ids.catVip = c.body.data.id;
    expect((await admin.post('/crm/customer-categories', { code: 'VIP', name: 'dup' })).status).toBe(409);
    expect((await rep1.post('/crm/customer-categories', { code: 'X', name: 'x' })).status).toBe(403);
    expect((await rep1.get('/crm/customer-categories')).body.data).toHaveLength(1);
  });

  it('validates scoring rules', async () => {
    expect((await admin.post('/crm/scoring-rules', { name: 'r', field: 'salary', operator: 'eq', value: '1', points: 5 })).status).toBe(400);
    expect((await admin.post('/crm/scoring-rules', { name: 'r', field: 'source', operator: 'regex', value: '1', points: 5 })).status).toBe(400);
    expect((await admin.post('/crm/scoring-rules', { name: 'r', field: 'source', operator: 'eq', points: 5 })).status).toBe(400); // needs a value
    expect((await admin.post('/crm/scoring-rules', { name: 'r', field: 'source', operator: 'eq', value: 'WEB', points: 5000 })).status).toBe(400);
    expect((await rep1.post('/crm/scoring-rules', { name: 'r', field: 'source', operator: 'eq', value: 'WEB', points: 5 })).status).toBe(403);
    const mk = async (body: object) => { const r = await admin.post('/crm/scoring-rules', body); expect(r.status).toBe(201); return r.body.data as { id: string; version: number }; };
    await mk({ name: 'Web source', field: 'source', operator: 'eq', value: 'WEB', points: 20 });
    await mk({ name: 'Retail industry', field: 'industry', operator: 'contains', value: 'retail', points: 10 });
    await mk({ name: 'Has email', field: 'email', operator: 'is_set', value: 'ignored', points: 5 });
    ids.ruleBig = (await mk({ name: 'Big deal', field: 'estimatedValue', operator: 'gte', value: '1000000', points: 25 })).id;
    const list = (await rep1.get('/crm/scoring-rules')).body.data as { operator: string; value: string | null }[];
    expect(list.find((r) => r.operator === 'is_set')!.value).toBeNull(); // value is dropped for is_set
    const upd = await admin.patch(`/crm/scoring-rules/${ids.ruleBig}`, { version: 1, operator: 'is_empty' });
    expect(upd.body.data).toMatchObject({ operator: 'is_empty', value: null });
    expect((await admin.patch(`/crm/scoring-rules/${ids.ruleBig}`, { version: 2, operator: 'gte' })).status).toBe(400); // value needed again
    expect((await admin.patch(`/crm/scoring-rules/${ids.ruleBig}`, { version: 2, operator: 'gte', value: '1000000' })).body.data).toMatchObject({ operator: 'gte', value: '1000000', version: 3 });
  });

  it('manages pipelines: first is default, stages are ordered, rules protect in-use data', async () => {
    expect((await admin.post('/crm/pipelines', { name: 'Empty', stages: [] })).status).toBe(400);
    expect((await admin.post('/crm/pipelines', { name: 'Bad prob', stages: [{ name: 'A', probability: 101 }] })).status).toBe(400);
    expect((await admin.post('/crm/pipelines', { name: 'Dup stages', stages: [{ name: 'A', probability: 10 }, { name: 'a', probability: 20 }] })).status).toBe(400);
    expect((await rep1.post('/crm/pipelines', { name: 'Rep', stages: [{ name: 'A', probability: 10 }] })).status).toBe(403);

    const sales = await admin.post('/crm/pipelines', {
      name: 'Sales', stages: [{ name: 'Prospecting', probability: 10 }, { name: 'Proposal', probability: 40 }, { name: 'Negotiation', probability: 70.5 }],
    });
    expect(sales.status).toBe(201);
    expect(sales.body.data.isDefault).toBe(true); // the first pipeline becomes the default
    expect(sales.body.data.stages.map((s: { name: string; position: number; probability: string }) => [s.name, s.position, s.probability])).toEqual([
      ['Prospecting', 1, '10.00'], ['Proposal', 2, '40.00'], ['Negotiation', 3, '70.50'],
    ]);
    ids.pipe = sales.body.data.id;
    ids.stages = JSON.stringify(sales.body.data.stages.map((s: { id: string }) => s.id));
    expect((await admin.post('/crm/pipelines', { name: 'Sales', stages: [{ name: 'A', probability: 1 }] })).body.error.code).toBe('DUPLICATE_PIPELINE');

    const other = await admin.post('/crm/pipelines', { name: 'Partners', stages: [{ name: 'Intro', probability: 20 }, { name: 'Signed', probability: 90 }] });
    expect(other.body.data.isDefault).toBe(false);
    ids.pipe2 = other.body.data.id;
    expect((await admin.patch(`/crm/pipelines/${ids.pipe}`, { version: 1, isActive: false })).body.error.code).toBe('DEFAULT_PIPELINE_ACTIVE');

    // add a stage in the middle, then reorder
    const added = await admin.post(`/crm/pipelines/${ids.pipe}/stages`, { name: 'Demo', probability: 25, position: 2 });
    expect(added.body.data.stages.map((s: { name: string }) => s.name)).toEqual(['Prospecting', 'Demo', 'Proposal', 'Negotiation']);
    expect((await admin.post(`/crm/pipelines/${ids.pipe}/stages`, { name: 'demo', probability: 25 })).body.error.code).toBe('DUPLICATE_STAGE');
    const st = added.body.data.stages as { id: string; name: string }[];
    const order = [st[0]!.id, st[2]!.id, st[1]!.id, st[3]!.id];
    expect((await admin.put(`/crm/pipelines/${ids.pipe}/stages/order`, { stageIds: order.slice(1) })).status).toBe(400); // must list every stage
    const re = await admin.put(`/crm/pipelines/${ids.pipe}/stages/order`, { stageIds: order });
    expect(re.body.data.stages.map((s: { name: string }) => s.name)).toEqual(['Prospecting', 'Proposal', 'Demo', 'Negotiation']);
    // remove the helper stage again by deactivating it (nothing uses it yet)
    const demo = re.body.data.stages.find((s: { name: string }) => s.name === 'Demo');
    const off = await admin.patch(`/crm/pipelines/${ids.pipe}/stages/${demo.id}`, { version: demo.version, isActive: false });
    expect(off.status).toBe(200);
    expect((await admin.patch(`/crm/pipelines/${ids.pipe}/stages/${demo.id}`, { version: demo.version, name: 'x' })).body.error.code).toBe('VERSION_MISMATCH');

    const switched = await admin.patch(`/crm/pipelines/${ids.pipe2}`, { version: 1, isDefault: true });
    expect(switched.body.data.isDefault).toBe(true);
    expect((await admin.get(`/crm/pipelines/${ids.pipe}`)).body.data.isDefault).toBe(false);
    expect(await owner.crmPipeline.count({ where: { companyId: h.A, isDefault: true } })).toBe(1); // partial unique index
    const sales2 = (await admin.get(`/crm/pipelines/${ids.pipe}`)).body.data;
    await admin.patch(`/crm/pipelines/${ids.pipe}`, { version: sales2.version, isDefault: true }); // back to Sales
    expect((await admin.get(`/crm/pipelines/${ids.pipe}`)).body.data.isDefault).toBe(true);
    expect((await rep1.get('/crm/pipelines')).body.data).toHaveLength(2);
  });
});

// ============================================================================== leads
describe('leads', () => {
  it('creates a lead with number, owner and a server-computed score', async () => {
    const res = await rep1.post('/crm/leads', leadBody({ companyName: 'Acme Retail', industry: 'Retail Trade', sourceId: ids.srcWeb, estimatedValue: '1500000.00' }));
    expect(res.status).toBe(201);
    const l = res.body.data;
    expect(l.leadNo).toMatch(/^LD-\d{5}$/);
    expect(l).toMatchObject({ status: 'new', ownerId: ids.rep1, score: 60, estimatedValue: '1500000.00', version: 1 });
    expect(l.scoreDetail.map((m: { points: number }) => m.points).sort((a: number, b: number) => a - b)).toEqual([5, 10, 20, 25]);
    ids.lead1 = l.id;
    // a client can never set the score
    expect((await rep1.post('/crm/leads', { ...leadBody(), score: 999 })).status).toBe(400);
    const second = await rep1.post('/crm/leads', leadBody());
    expect(Number(second.body.data.leadNo.slice(3))).toBe(Number(l.leadNo.slice(3)) + 1); // gapless sequence
    expect(second.body.data.score).toBe(5); // e-mail only
  });

  it('validates input', async () => {
    const bad = async (over: Record<string, unknown>, field: string) => {
      const r = await rep1.post('/crm/leads', leadBody(over));
      expect([field, r.status]).toEqual([field, 400]);
      expect(r.body.error.details.map((d: { field: string }) => d.field)).toContain(field);
    };
    await bad({ firstName: '' }, 'firstName');
    await bad({ email: 'not-an-email' }, 'email');
    await bad({ phone: 'abc' }, 'phone');
    await bad({ estimatedValue: '12.345' }, 'estimatedValue');
    await bad({ estimatedValue: '-5' }, 'estimatedValue');
    await bad({ country: 'Sri Lanka' }, 'country');
    await bad({ ownerId: 'nope' }, 'ownerId');
    const unknownSource = await rep1.post('/crm/leads', leadBody({ sourceId: '019a0000-0000-7000-8000-000000000000' }));
    expect(unknownSource.body.error.code).toBe('SOURCE_NOT_FOUND');
    const stranger = await rep1.post('/crm/leads', leadBody({ ownerId: (await owner.user.findFirstOrThrow({ where: { email: h.email('outsider') } })).id }));
    expect(stranger.body.error.code).toBe('USER_NOT_FOUND'); // owners must have access to this company
    expect((await rep1.post('/crm/leads', leadBody({ branchId: ids.brB }))).status).toBe(422); // other company's branch
    expect((await (await h.as('emp')).post('/crm/leads', leadBody())).status).toBe(403);
    expect((await request(h.app.getHttpServer()).post('/api/v1/crm/leads').send(leadBody())).status).toBe(401);
  });

  it('recomputes the score on every change and records append-only history', async () => {
    const before = (await rep1.get(`/crm/leads/${ids.lead1}`)).body.data;
    expect(before.score).toBe(60);
    const up = await rep1.patch(`/crm/leads/${ids.lead1}`, { version: 1, industry: 'Manufacturing', estimatedValue: '900000.00' });
    expect(up.status).toBe(200);
    expect(up.body.data).toMatchObject({ score: 25, version: 2 }); // web 20 + email 5
    expect((await rep1.patch(`/crm/leads/${ids.lead1}`, { version: 1, jobTitle: 'stale' })).body.error.code).toBe('VERSION_MISMATCH');
    const status = await rep1.post(`/crm/leads/${ids.lead1}/status`, { version: 2, status: 'contacted' });
    expect(status.body.data).toMatchObject({ status: 'contacted', version: 3 });
    const hist = (await rep1.get(`/crm/leads/${ids.lead1}/history`)).body.data as { changeType: string; before: unknown; after: Record<string, unknown> }[];
    expect(hist.map((x) => x.changeType)).toEqual(['created', 'updated', 'status_changed']);
    expect(hist[1]!.after).toMatchObject({ industry: 'Manufacturing', score: 25 });
    const row = await owner.crmLeadHistory.findFirstOrThrow({ where: { leadId: ids.lead1 } });
    await expect(owner.crmLeadHistory.update({ where: { id: row.id }, data: { changeType: 'x' } })).rejects.toThrow(/append-only/);
    await expect(h.app.get(PrismaService).withTenant({ companyId: h.A }, (tx) => tx.crmLeadHistory.deleteMany({}))).rejects.toThrow();
    await expect(h.app.get(PrismaService).withTenant({ companyId: h.A }, (tx) => tx.crmLeadHistory.updateMany({ data: { changeType: 'x' } }))).rejects.toThrow();
  });

  it('enforces the status workflow and requires a reason for unqualified', async () => {
    const l = (await rep1.post('/crm/leads', leadBody())).body.data;
    expect((await rep1.post(`/crm/leads/${l.id}/status`, { version: 1, status: 'unqualified' })).status).toBe(400);
    expect((await rep1.post(`/crm/leads/${l.id}/status`, { version: 1, status: 'converted' })).status).toBe(400); // only via convert
    const un = await rep1.post(`/crm/leads/${l.id}/status`, { version: 1, status: 'unqualified', reason: 'No budget this year' });
    expect(un.body.data).toMatchObject({ status: 'unqualified', statusReason: 'No budget this year' });
    expect((await rep1.post(`/crm/leads/${l.id}/convert`, { version: 2 })).body.error.code).toBe('LEAD_NOT_CONVERTIBLE');
    const re = await rep1.post(`/crm/leads/${l.id}/status`, { version: 2, status: 'qualified' });
    expect(re.body.data).toMatchObject({ status: 'qualified', statusReason: null });
    expect((await rep1.post(`/crm/leads/${l.id}/status`, { version: 3, status: 'new' })).body.error.code).toBe('INVALID_LEAD_TRANSITION'); // qualified -> new is not allowed
  });

  it('lets sales representatives see only their own leads while managers see everything', async () => {
    const mine = (await rep1.post('/crm/leads', leadBody({ firstName: 'OwnedByRep1' }))).body.data;
    const theirs = (await rep2.post('/crm/leads', leadBody({ firstName: 'OwnedByRep2' }))).body.data;
    expect((await rep2.get(`/crm/leads/${mine.id}`)).status).toBe(404);
    expect((await rep2.patch(`/crm/leads/${mine.id}`, { version: 1, notes: 'x' })).status).toBe(404);
    expect((await rep2.get(`/crm/leads/${mine.id}/history`)).status).toBe(404);
    const seen = (await rep2.get('/crm/leads?pageSize=100')).body.data as { id: string }[];
    expect(seen.map((x) => x.id)).toContain(theirs.id);
    expect(seen.map((x) => x.id)).not.toContain(mine.id);
    const all = (await mgr.get('/crm/leads?pageSize=100')).body.data as { id: string }[];
    expect(all.map((x) => x.id)).toEqual(expect.arrayContaining([mine.id, theirs.id]));
    expect((await mgr.get(`/crm/leads/${mine.id}`)).status).toBe(200);
    // assigning to another rep hands the lead over and notifies them
    const assigned = await mgr.patch(`/crm/leads/${mine.id}`, { version: 1, ownerId: ids.rep2 });
    expect(assigned.body.data.ownerId).toBe(ids.rep2);
    expect((await rep2.get(`/crm/leads/${mine.id}`)).status).toBe(200);
    expect((await rep1.get(`/crm/leads/${mine.id}`)).status).toBe(200); // the creator keeps visibility
    expect(await owner.notification.count({ where: { companyId: h.A, userId: ids.rep2, type: 'crm.lead_assigned' } })).toBeGreaterThanOrEqual(1);
    const hist = (await mgr.get(`/crm/leads/${mine.id}/history`)).body.data as { changeType: string }[];
    expect(hist.map((x) => x.changeType)).toContain('assigned');
    // filters, search and sorting
    expect((await mgr.get('/crm/leads?q=OwnedByRep2')).body.meta.total).toBe(1);
    expect((await mgr.get(`/crm/leads?ownerId=${ids.rep2}&sort=-score`)).status).toBe(200);
    expect((await mgr.get('/crm/leads?sort=password')).status).toBe(400);
    expect((await mgr.get('/crm/leads?status=bogus')).status).toBe(400);
  });

  it('limits branch-restricted representatives to their branches', async () => {
    const hq = (await mgr.post('/crm/leads', leadBody({ branchId: ids.hq, ownerId: ids.brrep }))).body.data;
    const b2 = (await mgr.post('/crm/leads', leadBody({ branchId: ids.br2, ownerId: ids.brrep }))).body.data;
    const open = (await mgr.post('/crm/leads', leadBody({ ownerId: ids.brrep }))).body.data; // no branch: company wide
    expect((await brrep.get(`/crm/leads/${hq.id}`)).status).toBe(404);
    expect((await brrep.get(`/crm/leads/${b2.id}`)).status).toBe(200);
    expect((await brrep.get(`/crm/leads/${open.id}`)).status).toBe(200);
    const seen = (await brrep.get('/crm/leads?pageSize=100')).body.data as { id: string }[];
    expect(seen.map((x) => x.id)).not.toContain(hq.id);
    expect((await brrep.post('/crm/leads', leadBody({ branchId: ids.hq }))).status).toBe(403);
    expect((await brrep.post('/crm/leads', leadBody({ branchId: ids.br2 }))).status).toBe(201);
  });

  it('isolates companies completely', async () => {
    const outsider = await h.as('outsider');
    expect((await outsider.get(`/crm/leads/${ids.lead1}`)).status).toBe(404);
    expect((await outsider.patch(`/crm/leads/${ids.lead1}`, { version: 1, notes: 'x' })).status).toBe(404);
    expect((await outsider.get('/crm/leads')).body.data).toEqual([]);
    const own = await outsider.post('/crm/leads', { firstName: 'Other', lastName: 'Tenant', email: 'x@y.test' });
    expect(own.status).toBe(201);
    expect(own.body.data.leadNo).toBe('LD-00001'); // each company has its own sequence
    const seen = await h.app.get(PrismaService).withTenant({ companyId: h.B }, (tx) => tx.crmLead.findMany());
    expect(seen.every((x) => x.companyId === h.B)).toBe(true);
    expect(await h.app.get(PrismaService).withTenant({ companyId: h.B }, (tx) => tx.crmLeadSource.count())).toBe(0);
  });
});

// ============================================================================ duplicates
describe('duplicate detection', () => {
  const base = { firstName: 'Kamal', lastName: 'Fernando', companyName: 'Fernando & Sons', email: 'Kamal.F@Dup.test', phone: '+94 77 765 4321' };

  it('refuses look-alikes with a 409 that lists the candidates', async () => {
    const first = await rep1.post('/crm/leads', base);
    expect(first.status).toBe(201);
    const byEmail = await rep1.post('/crm/leads', { firstName: 'Someone', lastName: 'Else', email: 'KAMAL.f@dup.TEST' });
    expect(byEmail.status).toBe(409);
    expect(byEmail.body.error.code).toBe('DUPLICATE_LEAD');
    expect(byEmail.body.error.details[0].message).toContain(first.body.data.leadNo);
    expect(byEmail.body.error.details[0].field).toBe('email');
    const byPhone = await rep1.post('/crm/leads', { firstName: 'P', lastName: 'Q', phone: '0777654321' });
    expect(byPhone.status).toBe(409);
    expect(byPhone.body.error.details[0].field).toBe('phone');
    const byName = await rep1.post('/crm/leads', { firstName: 'KAMAL', lastName: 'fernando', companyName: 'FERNANDO  SONS' });
    expect(byName.status).toBe(409); // case, spacing and punctuation ("&") do not matter
    expect(byName.body.error.details[0].field).toBe('name');
  });

  it('treats punctuation-insensitive name+company as the same person', async () => {
    const ok = await rep1.post('/crm/leads', { firstName: 'Dilini', lastName: 'Jayawardena', companyName: 'Blue Ocean (Pvt) Ltd.' });
    expect(ok.status).toBe(201);
    const dup = await rep1.post('/crm/leads', { firstName: ' dilini', lastName: 'JAYAWARDENA ', companyName: 'blue ocean pvt ltd' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.details[0].field).toBe('name');
    expect((await rep1.post('/crm/leads', { firstName: 'Dilini', lastName: 'Jayawardena', companyName: 'Different Company' })).status).toBe(201);
  });

  it('offers a check endpoint and an explicit override', async () => {
    const check = await rep1.get('/crm/leads/duplicates?email=kamal.f@dup.test&phone=0777654321');
    expect(check.status).toBe(200);
    expect(check.body.data.hasDuplicates).toBe(true);
    expect(check.body.data.candidates[0]).toMatchObject({ type: 'lead', matchedOn: expect.arrayContaining(['email', 'phone']) });
    expect((await rep1.get('/crm/leads/duplicates?email=unique.nobody@dup.test')).body.data).toEqual({ hasDuplicates: false, candidates: [] });
    const forced = await rep1.post('/crm/leads', { firstName: 'Kamal', lastName: 'Twin', email: 'kamal.f@dup.test', allowDuplicate: true });
    expect(forced.status).toBe(201);
    // when editing, a lead is not its own duplicate; changing to a taken e-mail is refused
    const edit = await rep1.patch(`/crm/leads/${forced.body.data.id}`, { version: 1, notes: 'same email, unchanged identity' });
    expect(edit.status).toBe(200);
    const other = (await rep1.post('/crm/leads', leadBody())).body.data;
    expect((await rep1.patch(`/crm/leads/${other.id}`, { version: 1, email: 'KAMAL.F@dup.test' })).body.error.code).toBe('DUPLICATE_LEAD');
    expect((await rep1.patch(`/crm/leads/${other.id}`, { version: 1, email: 'kamal.f@dup.test', allowDuplicate: true })).status).toBe(200);
  });

  it('serialises simultaneous creates of the same person', async () => {
    const body = { firstName: 'Race', lastName: `Runner${uniq()}`, email: `race.${uniq()}@dup.test` };
    const results = await Promise.all([0, 1, 2, 3].map(() => rep1.post('/crm/leads', body)));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409]);
    expect(await owner.crmLead.count({ where: { companyId: h.A, emailNorm: body.email } })).toBe(1);
  });

  it('can be switched off per company with a setting', async () => {
    expect((await admin.put('/settings/crm.leadDuplicateCheck', { value: false })).status).toBe(200);
    const e = `off.${uniq()}@dup.test`;
    expect((await rep1.post('/crm/leads', { firstName: 'A', lastName: 'B', email: e })).status).toBe(201);
    expect((await rep1.post('/crm/leads', { firstName: 'C', lastName: 'D', email: e })).status).toBe(201);
    expect((await admin.del('/settings/crm.leadDuplicateCheck')).status).toBe(200);
    expect((await rep1.post('/crm/leads', { firstName: 'E', lastName: 'F', email: e })).status).toBe(409);
  });
});

// ============================================================================= scoring
describe('score recalculation', () => {
  it('re-scores existing leads after the rules change', async () => {
    const l = (await rep1.post('/crm/leads', leadBody({ sourceId: ids.srcRef }))).body.data;
    expect(l.score).toBe(5);
    const rule = (await admin.post('/crm/scoring-rules', { name: 'Referral', field: 'source', operator: 'eq', value: 'REF', points: 30 })).body.data;
    expect((await rep1.get(`/crm/leads/${l.id}`)).body.data.score).toBe(5); // unchanged until recalculated
    expect((await rep1.post('/crm/leads/rescore')).status).toBe(403);
    const r = await admin.post('/crm/leads/rescore');
    expect(r.body.data.changed).toBeGreaterThanOrEqual(1);
    expect((await rep1.get(`/crm/leads/${l.id}`)).body.data.score).toBe(35);
    await admin.patch(`/crm/scoring-rules/${rule.id}`, { version: 1, isActive: false });
    await admin.post('/crm/leads/rescore');
    expect((await rep1.get(`/crm/leads/${l.id}`)).body.data.score).toBe(5);
    expect((await admin.post('/crm/leads/rescore')).body.data.changed).toBe(0); // stable
  });
});

// ============================================================================ conversion
describe('lead conversion', () => {
  it('creates the customer and the opportunity in one transaction and links everything', async () => {
    const lead = (await rep1.post('/crm/leads', leadBody({ firstName: 'Conv', companyName: `Convert Co ${uniq()}`, jobTitle: 'Buyer', branchId: undefined }))).body.data;
    const customersBefore = await owner.crmCustomer.count({ where: { companyId: h.A } });
    const res = await rep1.post(`/crm/leads/${lead.id}/convert`, {
      version: 1, customer: { creditLimit: '250000.00', paymentTermsDays: 30, categoryId: ids.catVip, registrationNo: `PV-${uniq()}` },
      opportunity: { name: 'First deal', value: '750000.00', expectedCloseDate: '2030-06-30' },
    });
    expect(res.status).toBe(200);
    const out = res.body.data;
    expect(out.lead).toMatchObject({ status: 'converted', version: 2 });
    expect(out.lead.convertedCustomer.id).toBe(out.customer.id);
    expect(out.customer.customerCode).toMatch(/^CUS-\d{5}$/);
    expect(await owner.crmCustomer.count({ where: { companyId: h.A } })).toBe(customersBefore + 1);

    const cust = (await rep1.get(`/crm/customers/${out.customer.id}`)).body.data;
    expect(cust).toMatchObject({ type: 'business', creditLimit: '250000.00', paymentTermsDays: 30, sourceLeadId: lead.id, status: 'active' });
    expect(cust.contacts).toHaveLength(1);
    expect(cust.contacts[0]).toMatchObject({ isPrimary: true, jobTitle: 'Buyer' });
    const opp = (await rep1.get(`/crm/opportunities/${out.opportunityId}`)).body.data;
    expect(opp).toMatchObject({ name: 'First deal', value: '750000.00', status: 'open', probability: '10.00', weightedValue: '75000.00', expectedCloseDate: '2030-06-30' });
    expect(opp.customer.id).toBe(out.customer.id);
    expect(opp.lead.id).toBe(lead.id);

    const events = await owner.outboxEvent.findMany({ where: { companyId: h.A, type: { in: ['lead.converted', 'customer.created'] } } });
    const conv = events.find((e) => e.type === 'lead.converted' && (e.payload as { leadId: string }).leadId === lead.id)!;
    expect(conv.payload).toMatchObject({ customerId: out.customer.id, opportunityId: out.opportunityId });
    expect(events.some((e) => e.type === 'customer.created' && (e.payload as { customerId: string }).customerId === out.customer.id)).toBe(true);
    const hist = (await rep1.get(`/crm/leads/${lead.id}/history`)).body.data as { changeType: string }[];
    expect(hist.at(-1)!.changeType).toBe('converted');

    expect((await rep1.post(`/crm/leads/${lead.id}/convert`, { version: 2 })).body.error.code).toBe('LEAD_ALREADY_CONVERTED');
    expect((await rep1.patch(`/crm/leads/${lead.id}`, { version: 2, notes: 'x' })).body.error.code).toBe('LEAD_CONVERTED');
    expect((await rep1.post(`/crm/leads/${lead.id}/status`, { version: 2, status: 'new' })).body.error.code).toBe('INVALID_LEAD_TRANSITION');
  });

  it('is atomic: a failing opportunity leaves no customer, no number gap and the lead untouched', async () => {
    const lead = (await rep1.post('/crm/leads', leadBody())).body.data;
    const customers = await owner.crmCustomer.count({ where: { companyId: h.A } });
    const events = await owner.outboxEvent.count({ where: { companyId: h.A, type: { in: ['lead.converted', 'customer.created'] } } });
    const bad = await rep1.post(`/crm/leads/${lead.id}/convert`, { version: 1, opportunity: { name: 'Bad', value: '10.00', stageId: '019a0000-0000-7000-8000-000000000000' } });
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe('STAGE_NOT_FOUND');
    expect(await owner.crmCustomer.count({ where: { companyId: h.A } })).toBe(customers);
    expect(await owner.outboxEvent.count({ where: { companyId: h.A, type: { in: ['lead.converted', 'customer.created'] } } })).toBe(events);
    expect((await rep1.get(`/crm/leads/${lead.id}`)).body.data).toMatchObject({ status: 'new', convertedCustomer: null, version: 1 });
    const ok = await rep1.post(`/crm/leads/${lead.id}/convert`, { version: 1 });
    expect(ok.status).toBe(200);
    expect(ok.body.data.opportunityId).toBeNull();
    expect(ok.body.data.customer.customerCode).toBe(`CUS-${String((await owner.crmCustomer.count({ where: { companyId: h.A } }))).padStart(5, '0')}`); // gapless: the failed attempt burned nothing
    expect((await rep1.post(`/crm/leads/${lead.id}/convert`, { version: 1 })).status).toBe(409);
  });

  it('creates exactly one customer when two conversions race', async () => {
    const lead = (await rep1.post('/crm/leads', leadBody())).body.data;
    const before = await owner.crmCustomer.count({ where: { companyId: h.A } });
    const rs = await Promise.all([rep1.post(`/crm/leads/${lead.id}/convert`, { version: 1 }), mgr.post(`/crm/leads/${lead.id}/convert`, { version: 1 }), rep1.post(`/crm/leads/${lead.id}/convert`, { version: 1 })]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(await owner.crmCustomer.count({ where: { companyId: h.A } })).toBe(before + 1);
  });

  it('warns when the lead matches an existing customer, unless overridden', async () => {
    const e = `existing.${uniq()}@cust.test`;
    const lead = (await rep1.post('/crm/leads', { firstName: 'Ex', lastName: `Isting${uniq()}`, email: e })).body.data;
    const customer = await rep1.post('/crm/customers', { type: 'individual', name: 'Existing Customer', email: e });
    expect(customer.status).toBe(201);
    const refused = await rep1.post(`/crm/leads/${lead.id}/convert`, { version: 1 });
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('DUPLICATE_LEAD');
    expect(refused.body.error.details[0].message).toContain(customer.body.data.customerCode);
    expect((await rep1.get(`/crm/leads/${lead.id}`)).body.data.status).toBe('new');
    // creating a lead that matches a customer is refused as well
    expect((await rep1.post('/crm/leads', { firstName: 'Else', lastName: 'Where', email: e.toUpperCase() })).status).toBe(409);
    const forced = await rep1.post(`/crm/leads/${lead.id}/convert`, { version: 1, allowDuplicate: true });
    expect(forced.status).toBe(200);
  });

  it('requires the convert permission and respects ownership', async () => {
    const lead = (await rep1.post('/crm/leads', leadBody())).body.data;
    expect((await (await h.as('cashier')).post(`/crm/leads/${lead.id}/convert`, { version: 1 })).status).toBe(403);
    expect((await rep2.post(`/crm/leads/${lead.id}/convert`, { version: 1 })).status).toBe(404);
    expect((await rep1.post(`/crm/leads/${lead.id}/convert`, { version: 9 })).body.error.code).toBe('VERSION_MISMATCH');
  });
});

describe('audit and events', () => {
  it('keeps the tamper-evident audit chain valid and records lead activity', async () => {
    const v = await h.app.get(AuditService).verifyChain(h.A);
    expect(v.ok).toBe(true);
    expect(v.checked).toBeGreaterThan(50);
    const actions = (await owner.auditLog.findMany({ where: { companyId: h.A, module: 'crm' }, select: { action: true } })).map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(['create_lead', 'update_lead', 'set_lead_status', 'convert_lead', 'create_customer', 'create_pipeline', 'rescore_leads', 'create_scoring_rule']));
    expect(await owner.outboxEvent.count({ where: { companyId: h.A, type: 'lead.converted' } })).toBeGreaterThanOrEqual(3);
  });
});
