import { PrismaService } from '../src/database/prisma.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { ActivitiesService } from '../src/modules/crm/activities.service';
import { Client, crmHarness } from './crm-harness';

jest.setTimeout(60_000);

const h = crmHarness('crmp');
const { owner, ids } = h;
let n = 0;
const uniq = () => `${Date.now().toString(36)}${++n}`;

// ----------------------------------------------------------------------------- dates relative to "today"
const addDays = (s: string, d: number) => new Date(new Date(`${s}T00:00:00Z`).getTime() + d * 86_400_000).toISOString().slice(0, 10);
const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const inHours = (hrs: number) => new Date(Date.now() + hrs * 3_600_000).toISOString();

let admin: Client;
let mgr: Client;
let rep1: Client;
let rep2: Client;

const custBody = () => ({ type: 'business', name: `Pipeline Customer ${uniq()}` });
const mkCustomer = async (who: Client = rep1) => {
  const r = await who.post('/crm/customers', custBody());
  expect(r.status).toBe(201);
  return r.body.data as { id: string; customerCode: string; version: number };
};
const mkLead = async (who: Client = rep1, over: Record<string, unknown> = {}) => {
  const r = await who.post('/crm/leads', { firstName: 'Pipe', lastName: `Lead${uniq()}`, email: `pipe.${uniq()}@p.test`, ...over });
  expect(r.status).toBe(201);
  return r.body.data as { id: string; version: number; leadNo: string };
};
const mkOpp = async (who: Client, customerId: string | undefined, over: Record<string, unknown> = {}) => {
  const r = await who.post('/crm/opportunities', { name: `Deal ${uniq()}`, customerId, value: '100000.00', ...over });
  expect(r.status).toBe(201);
  return r.body.data as { id: string; version: number; stage: { id: string }; probability: string };
};

beforeAll(async () => {
  await h.init();
  await h.mkUser('admin', 'Company Admin');
  await h.mkUser('mgr', 'Sales Manager');
  await h.mkUser('rep1', 'Sales Representative');
  await h.mkUser('rep2', 'Sales Representative');
  await h.mkUser('cashier', 'Cashier');
  await h.mkUser('emp', 'Employee');
  await h.mkUser('outsider', 'Company Admin', { company: h.B });
  await h.boot();
  admin = await h.as('admin');
  mgr = await h.as('mgr');
  rep1 = await h.as('rep1');
  rep2 = await h.as('rep2');
  const p = await admin.post('/crm/pipelines', { name: 'Sales', stages: [{ name: 'Qualify', probability: 10 }, { name: 'Proposal', probability: 40 }, { name: 'Negotiate', probability: 75 }] });
  expect(p.status).toBe(201);
  ids.pipe = p.body.data.id;
  [ids.s1, ids.s2, ids.s3] = p.body.data.stages.map((s: { id: string }) => s.id);
  const q = await admin.post('/crm/pipelines', { name: 'Report', stages: [{ name: 'Lead in', probability: 10 }, { name: 'Quote', probability: 50 }] });
  ids.pipeR = q.body.data.id;
  [ids.r1, ids.r2] = q.body.data.stages.map((s: { id: string }) => s.id);
  ids.custA = (await mkCustomer(rep1)).id;
  ids.custM = (await mkCustomer(mgr)).id;
});

afterAll(() => h.close());

// ============================================================================ opportunities
describe('opportunities', () => {
  it('creates with defaults from the default pipeline and stage', async () => {
    const r = await rep1.post('/crm/opportunities', { name: 'First deal', customerId: ids.custA, value: '250000.50', expectedCloseDate: addDays(todayIso, 30) });
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({
      status: 'open', value: '250000.50', probability: '10.00', weightedValue: '25000.05', ownerId: ids.rep1,
      pipeline: { name: 'Sales' }, stage: { name: 'Qualify', position: 1 }, customer: { id: ids.custA }, version: 1, expectedCloseDate: addDays(todayIso, 30),
    });
    ids.opp1 = r.body.data.id;
    const override = await rep1.post('/crm/opportunities', { name: 'Overridden', customerId: ids.custA, value: '1000.00', stageId: ids.s2, probability: 55.5 });
    expect(override.body.data).toMatchObject({ probability: '55.50', stage: { name: 'Proposal' }, weightedValue: '555.00' });
    const hist = (await rep1.get(`/crm/opportunities/${ids.opp1}/history`)).body.data as { changeType: string; toStage: string }[];
    expect(hist).toEqual([expect.objectContaining({ changeType: 'created', toStage: 'Qualify' })]);
  });

  it('validates input and references', async () => {
    const bad = async (body: Record<string, unknown>, status: number, code?: string) => {
      const r = await rep1.post('/crm/opportunities', { name: 'x', value: '10.00', customerId: ids.custA, ...body });
      expect([JSON.stringify(body), r.status]).toEqual([JSON.stringify(body), status]);
      if (code) expect(r.body.error.code).toBe(code);
    };
    await bad({ value: '10.999' }, 400);
    await bad({ value: 100 }, 400); // money must be a decimal string
    await bad({ value: '-1.00' }, 400);
    await bad({ probability: 101 }, 400);
    await bad({ name: '' }, 400);
    await bad({ expectedCloseDate: '2026-02-30' }, 400);
    await bad({ expectedCloseDate: '30/06/2030' }, 400);
    await bad({ customerId: undefined }, 400); // needs a customer or a lead
    await bad({ pipelineId: '019a0000-0000-7000-8000-000000000000' }, 422, 'PIPELINE_NOT_FOUND');
    await bad({ pipelineId: ids.pipe, stageId: ids.r1 }, 422, 'STAGE_NOT_FOUND'); // stage of another pipeline
    await bad({ pipelineId: ids.pipeR, stageId: ids.s1 }, 422, 'STAGE_NOT_FOUND');
    await bad({ customerId: '019a0000-0000-7000-8000-000000000000' }, 404);
    await bad({ leadId: '019a0000-0000-7000-8000-000000000000', customerId: undefined }, 404);
    await bad({ ownerId: ids.outsider }, 422, 'USER_NOT_FOUND');
    expect((await (await h.as('emp')).post('/crm/opportunities', { name: 'x', value: '1.00', customerId: ids.custA })).status).toBe(403);
    expect((await (await h.as('cashier')).get('/crm/opportunities')).status).toBe(403);
    // a lead may be the party until it becomes a customer
    const lead = await mkLead(rep1);
    const viaLead = await rep1.post('/crm/opportunities', { name: 'From lead', leadId: lead.id, value: '5000.00' });
    expect(viaLead.status).toBe(201);
    expect(viaLead.body.data.lead.id).toBe(lead.id);
    expect(viaLead.body.data.customer).toBeNull();
    expect((await rep2.post('/crm/opportunities', { name: 'Not yours', leadId: lead.id, value: '5000.00' })).status).toBe(404); // rep2 cannot see rep1's lead
    ids.oppLead = viaLead.body.data.id;
  });

  it('moves between stages: probability resets, history is appended, concurrent moves cannot both win', async () => {
    const o = await mkOpp(rep1, ids.custA);
    const moved = await rep1.post(`/crm/opportunities/${o.id}/move-stage`, { version: 1, stageId: ids.s3, note: 'Customer asked for a quote' });
    expect(moved.body.data).toMatchObject({ stage: { name: 'Negotiate' }, probability: '75.00', weightedValue: '75000.00', version: 2 });
    expect((await rep1.post(`/crm/opportunities/${o.id}/move-stage`, { version: 2, stageId: ids.s3 })).body.error.code).toBe('SAME_STAGE');
    expect((await rep1.post(`/crm/opportunities/${o.id}/move-stage`, { version: 1, stageId: ids.s1 })).body.error.code).toBe('VERSION_MISMATCH');
    expect((await rep1.post(`/crm/opportunities/${o.id}/move-stage`, { version: 2, stageId: ids.r1 })).body.error.code).toBe('STAGE_NOT_FOUND');
    // backwards moves are allowed (a deal can slip back)
    expect((await rep1.post(`/crm/opportunities/${o.id}/move-stage`, { version: 2, stageId: ids.s1 })).body.data.probability).toBe('10.00');
    const hist = (await rep1.get(`/crm/opportunities/${o.id}/history`)).body.data as { changeType: string; fromStage: string | null; toStage: string; note: string | null }[];
    expect(hist.map((x) => [x.changeType, x.fromStage, x.toStage])).toEqual([['created', null, 'Qualify'], ['stage_moved', 'Qualify', 'Negotiate'], ['stage_moved', 'Negotiate', 'Qualify']]);
    expect(hist[1]!.note).toBe('Customer asked for a quote');

    const race = await mkOpp(rep1, ids.custA);
    const rs = await Promise.all([ids.s2, ids.s3, ids.s2].map((s) => rep1.post(`/crm/opportunities/${race.id}/move-stage`, { version: 1, stageId: s })));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(await owner.crmOpportunityHistory.count({ where: { opportunityId: race.id, changeType: 'stage_moved' } })).toBe(1);

    const row = await owner.crmOpportunityHistory.findFirstOrThrow({ where: { opportunityId: o.id } });
    await expect(owner.crmOpportunityHistory.update({ where: { id: row.id }, data: { note: 'tampered' } })).rejects.toThrow(/append-only/);
    await expect(h.app.get(PrismaService).withTenant({ companyId: h.A }, (tx) => tx.crmOpportunityHistory.deleteMany({}))).rejects.toThrow();
  });

  it('wins and loses deals; closed deals are frozen', async () => {
    const won = await mkOpp(rep1, ids.custA);
    const w = await rep1.post(`/crm/opportunities/${won.id}/win`, { version: 1, note: 'Signed' });
    expect(w.body.data).toMatchObject({ status: 'won', probability: '100.00', weightedValue: '100000.00', closeReason: 'Signed', version: 2 });
    expect(w.body.data.closedAt).not.toBeNull();
    for (const [path, body] of [['move-stage', { version: 2, stageId: ids.s3 }], ['win', { version: 2 }], ['lose', { version: 2, reason: 'late' }]] as const) {
      expect([path, (await rep1.post(`/crm/opportunities/${won.id}/${path}`, body)).body.error.code]).toEqual([path, 'OPPORTUNITY_CLOSED']);
    }
    expect((await rep1.patch(`/crm/opportunities/${won.id}`, { version: 2, name: 'x' })).body.error.code).toBe('OPPORTUNITY_CLOSED');

    const lost = await mkOpp(rep1, ids.custA);
    expect((await rep1.post(`/crm/opportunities/${lost.id}/lose`, { version: 1 })).status).toBe(400); // a reason is required
    expect((await rep1.post(`/crm/opportunities/${lost.id}/lose`, { version: 1, reason: 'x' })).status).toBe(400);
    const l = await rep1.post(`/crm/opportunities/${lost.id}/lose`, { version: 1, reason: 'Went with a competitor' });
    expect(l.body.data).toMatchObject({ status: 'lost', probability: '0.00', weightedValue: '0.00', closeReason: 'Went with a competitor' });

    // a deal that only has a lead cannot be won before a customer exists
    expect((await rep1.post(`/crm/opportunities/${ids.oppLead}/win`, { version: 1 })).body.error.code).toBe('CUSTOMER_REQUIRED');
    const hist = (await rep1.get(`/crm/opportunities/${won.id}/history`)).body.data as { changeType: string }[];
    expect(hist.map((x) => x.changeType)).toEqual(['created', 'won']);
    // two simultaneous closings: exactly one wins
    const race = await mkOpp(rep1, ids.custA);
    const rs = await Promise.all([rep1.post(`/crm/opportunities/${race.id}/win`, { version: 1 }), rep1.post(`/crm/opportunities/${race.id}/lose`, { version: 1, reason: 'racing' })]);
    expect(rs.map((r) => r.status).sort()[0]).toBe(200);
    expect([409, 422]).toContain(rs.map((r) => r.status).sort()[1]); // the loser sees a stale version or an already closed deal
    expect(await owner.crmOpportunityHistory.count({ where: { opportunityId: race.id, changeType: { in: ['won', 'lost'] } } })).toBe(1);
  });

  it('updates open deals with optimistic locking', async () => {
    const o = await mkOpp(rep1, ids.custA);
    const u = await rep1.patch(`/crm/opportunities/${o.id}`, { version: 1, name: 'Renamed', value: '123456.78', expectedCloseDate: addDays(todayIso, 12), probability: 20 });
    expect(u.body.data).toMatchObject({ name: 'Renamed', value: '123456.78', probability: '20.00', weightedValue: '24691.36', version: 2 });
    expect((await rep1.patch(`/crm/opportunities/${o.id}`, { version: 1, name: 'stale' })).body.error.code).toBe('VERSION_MISMATCH');
    expect((await rep1.patch(`/crm/opportunities/${o.id}`, { version: 2, expectedCloseDate: null })).body.data.expectedCloseDate).toBeNull();
    expect((await mgr.patch(`/crm/opportunities/${o.id}`, { version: 3, ownerId: ids.rep2 })).body.data.ownerId).toBe(ids.rep2);
    expect((await rep2.get(`/crm/opportunities/${o.id}`)).status).toBe(200);
  });

  it('shows representatives only their own deals and managers everything', async () => {
    const mine = await mkOpp(rep1, ids.custA, { name: `OwnedBy1 ${uniq()}` });
    const theirs = await mkOpp(rep2, ids.custA, { name: `OwnedBy2 ${uniq()}` });
    expect((await rep2.get(`/crm/opportunities/${mine.id}`)).status).toBe(404);
    expect((await rep2.post(`/crm/opportunities/${mine.id}/win`, { version: 1 })).status).toBe(404);
    expect((await rep2.get(`/crm/opportunities/${mine.id}/history`)).status).toBe(404);
    const seen = (await rep2.get('/crm/opportunities?pageSize=100')).body.data.map((x: { id: string }) => x.id);
    expect(seen).toContain(theirs.id);
    expect(seen).not.toContain(mine.id);
    const all = (await mgr.get('/crm/opportunities?pageSize=100')).body.data.map((x: { id: string }) => x.id);
    expect(all).toEqual(expect.arrayContaining([mine.id, theirs.id]));
    expect((await mgr.get(`/crm/opportunities?ownerId=${ids.rep2}&status=open&sort=-value`)).status).toBe(200);
    expect((await mgr.get('/crm/opportunities?sort=probability')).status).toBe(400);
    const outsider = await h.as('outsider');
    expect((await outsider.get(`/crm/opportunities/${mine.id}`)).status).toBe(404);
    expect((await outsider.get('/crm/opportunities')).body.data).toEqual([]);
  });

  it('reports value and count per stage, win rate and average cycle time with exact decimals', async () => {
    const c = ids.custM!;
    const mk = (value: string) => mkOpp(mgr, c, { value, pipelineId: ids.pipeR });
    const o1 = await mk('100000.00');
    await mk('50000.00');
    const o3 = await mk('200000.00');
    await mgr.post(`/crm/opportunities/${o3.id}/move-stage`, { version: 1, stageId: ids.r2 });
    const w1 = await mk('200000.00');
    const w2 = await mk('300000.00');
    const l1 = await mk('40000.00');
    await mgr.post(`/crm/opportunities/${w1.id}/win`, { version: 1 });
    await mgr.post(`/crm/opportunities/${w2.id}/win`, { version: 1 });
    await mgr.post(`/crm/opportunities/${l1.id}/lose`, { version: 1, reason: 'Budget cut' });
    for (const [id, days] of [[w1.id, 10], [w2.id, 20]] as const) {
      const row = await owner.crmOpportunity.findUniqueOrThrow({ where: { id } });
      await owner.crmOpportunity.update({ where: { id }, data: { createdAt: new Date(row.closedAt!.getTime() - days * 86_400_000) } });
    }
    expect(o1.probability).toBe('10.00');

    const rep = (await mgr.get(`/crm/opportunities/report?pipelineId=${ids.pipeR}`)).body.data;
    expect(rep.pipeline.name).toBe('Report');
    expect(rep.stages.map((s: { name: string; count: number; value: string; weightedValue: string }) => [s.name, s.count, s.value, s.weightedValue])).toEqual([
      ['Lead in', 2, '150000.00', '15000.00'], ['Quote', 1, '200000.00', '100000.00'],
    ]);
    expect(rep.open).toEqual({ count: 3, value: '350000.00', weightedValue: '115000.00' });
    expect(rep.won).toEqual({ count: 2, value: '500000.00' });
    expect(rep.lost).toEqual({ count: 1, value: '40000.00' });
    expect(rep.winRatePercent).toBe('66.67');
    expect(rep.averageCycleDays).toBe('15.0');

    const window = (await mgr.get(`/crm/opportunities/report?pipelineId=${ids.pipeR}&from=${addDays(todayIso, -2)}&to=${addDays(todayIso, 2)}`)).body.data;
    expect(window.won.count).toBe(2);
    const past = (await mgr.get(`/crm/opportunities/report?pipelineId=${ids.pipeR}&from=2000-01-01&to=2000-01-31`)).body.data;
    expect(past).toMatchObject({ won: { count: 0 }, lost: { count: 0 }, winRatePercent: null, averageCycleDays: null });
    expect((await mgr.get('/crm/opportunities/report?from=2026-05-01&to=2026-04-01')).status).toBe(400);
    expect((await mgr.get('/crm/opportunities/report?from=nope')).status).toBe(400);
    expect((await mgr.get('/crm/opportunities/report')).body.data.pipeline.name).toBe('Sales'); // the default pipeline
    const mine = (await rep2.get(`/crm/opportunities/report?pipelineId=${ids.pipeR}`)).body.data; // reps only see their own deals
    expect(mine.open.count).toBe(0);
    expect((await mgr.get('/crm/opportunities/report?pipelineId=019a0000-0000-7000-8000-000000000000')).status).toBe(404);
  });

  it('forecasts open deals by expected close month, weighted by probability', async () => {
    const f = await mkCustomer(mgr);
    const d1 = addDays(todayIso, 400);
    const d2 = addDays(todayIso, 401);
    const d3 = addDays(todayIso, 460);
    const a = await mkOpp(mgr, f.id, { value: '100000.00', probability: 50, expectedCloseDate: d1 });
    await mkOpp(mgr, f.id, { value: '40000.00', probability: 25, expectedCloseDate: d2 });
    await mkOpp(mgr, f.id, { value: '10000.00', probability: 10, expectedCloseDate: d3 });
    await mkOpp(mgr, f.id, { value: '7000.00', probability: 100 }); // unscheduled
    const won = await mkOpp(mgr, f.id, { value: '999999.00', expectedCloseDate: d1 });
    await mgr.post(`/crm/opportunities/${won.id}/win`, { version: 1 }); // closed deals are not forecast
    const w = (v: number, p: number) => (v * p) / 100;
    const expected: Record<string, { count: number; value: number; weighted: number }> = {};
    for (const [date, v, p] of [[d1, 100000, 50], [d2, 40000, 25], [d3, 10000, 10]] as const) {
      const k = date.slice(0, 7);
      const cur = expected[k] ?? { count: 0, value: 0, weighted: 0 };
      expected[k] = { count: cur.count + 1, value: cur.value + v, weighted: cur.weighted + w(v, p) };
    }
    const res = (await mgr.get(`/crm/opportunities/forecast?from=${d1}&to=${d3}`)).body.data;
    expect(res.count).toBe(3);
    expect(res.value).toBe('150000.00');
    expect(res.weightedValue).toBe('61000.00');
    expect(res.byMonth.map((m: { month: string; count: number; value: string; weightedValue: string }) => [m.month, m.count, m.value, m.weightedValue])).toEqual(
      Object.keys(expected).sort().map((k) => [k, expected[k]!.count, `${expected[k]!.value}.00`, `${expected[k]!.weighted}.00`]),
    );
    const all = (await mgr.get('/crm/opportunities/forecast')).body.data;
    expect(all.byMonth.at(-1)).toMatchObject({ month: 'unscheduled', count: expect.any(Number) });
    expect(Number(all.weightedValue)).toBeGreaterThanOrEqual(61000 + 7000);
    expect(a.id).toBeDefined();
  });
});

// =============================================================================== activities
describe('activities and tasks', () => {
  it('logs calls, emails, meetings and notes linked to records', async () => {
    const lead = await mkLead(rep1);
    for (const type of ['call', 'email', 'meeting', 'note']) {
      const r = await rep1.post('/crm/activities', { type, subject: `A ${type}`, body: 'Discussed pricing', leadId: lead.id, occurredAt: inHours(-2) });
      expect([type, r.status]).toEqual([type, 201]);
      expect(r.body.data).toMatchObject({ type, leadId: lead.id, ownerId: ids.rep1, completedAt: null, dueAt: null });
    }
    const note = await rep1.post('/crm/activities', { type: 'note', subject: 'On customer', customerId: ids.custA });
    expect(note.status).toBe(201);
    const list = (await rep1.get(`/crm/activities?leadId=${lead.id}&sort=subject`)).body;
    expect(list.meta.total).toBe(4);
    expect(list.data.map((a: { subject: string }) => a.subject)).toEqual(['A call', 'A email', 'A meeting', 'A note']);
    expect((await rep1.get(`/crm/activities?type=note&customerId=${ids.custA}`)).body.meta.total).toBe(1);
    ids.actLead = lead.id;
    ids.noteId = note.body.data.id;
  });

  it('validates links, times and ownership', async () => {
    const bad = async (body: Record<string, unknown>, status: number, who: Client = rep1) => {
      const r = await who.post('/crm/activities', { type: 'task', subject: 'x', ...body });
      expect([JSON.stringify(body), r.status]).toEqual([JSON.stringify(body), status]);
    };
    await bad({ type: 'fax' }, 400);
    await bad({ subject: '' }, 400);
    await bad({ type: 'call', dueAt: inHours(5) }, 400); // only tasks have a due date
    await bad({ type: 'note', reminderAt: inHours(1) }, 400);
    await bad({ reminderAt: inHours(1) }, 400); // reminder needs a due date
    await bad({ dueAt: inHours(2), reminderAt: inHours(3) }, 400);
    await bad({ dueAt: 'tomorrow' }, 400);
    await bad({ leadId: '019a0000-0000-7000-8000-000000000000' }, 404);
    await bad({ customerId: ids.outsider }, 404);
    await bad({ ownerId: ids.outsider }, 422);
    await bad({ leadId: ids.actLead }, 404, rep2); // rep2 cannot see rep1's lead, so cannot log against it
    await bad({ leadId: ids.actLead }, 201, mgr);
    await bad({ opportunityId: ids.opp1 }, 404, rep2);
    expect((await (await h.as('emp')).post('/crm/activities', { type: 'note', subject: 'x' })).status).toBe(403);
  });

  it('lists my tasks by state, soonest first, and tells the assignee', async () => {
    const mk = (over: Record<string, unknown>, who: Client = rep1) => who.post('/crm/activities', { type: 'task', subject: `Task ${uniq()}`, ...over }).then((r) => { expect(r.status).toBe(201); return r.body.data as { id: string; version: number; subject: string }; });
    const later = await mk({ dueAt: inHours(48), subject: 'Later task' });
    const soon = await mk({ dueAt: inHours(2), subject: 'Soon task' });
    const overdue = await mk({ dueAt: inHours(-30), subject: 'Overdue task' });
    const undated = await mk({ subject: 'Undated task' });
    const done = await mk({ dueAt: inHours(5), subject: 'Done task' });
    await rep1.post(`/crm/activities/${done.id}/complete`, { version: 1 });

    const open = (await rep1.get('/crm/activities/my-tasks?pageSize=100')).body.data as { subject: string; overdue: boolean }[];
    const names = open.map((t) => t.subject);
    expect(names.indexOf('Overdue task')).toBeLessThan(names.indexOf('Soon task'));
    expect(names.indexOf('Soon task')).toBeLessThan(names.indexOf('Later task'));
    expect(names.indexOf('Later task')).toBeLessThan(names.indexOf('Undated task')); // undated last
    expect(names).not.toContain('Done task');
    expect(open.find((t) => t.subject === 'Overdue task')!.overdue).toBe(true);
    expect(open.find((t) => t.subject === 'Soon task')!.overdue).toBe(false);
    expect((await rep1.get('/crm/activities/my-tasks?state=overdue&pageSize=100')).body.data.map((t: { subject: string }) => t.subject)).toEqual(['Overdue task']);
    expect((await rep1.get('/crm/activities/my-tasks?state=done')).body.data.map((t: { subject: string }) => t.subject)).toEqual(['Done task']);
    expect((await rep1.get('/crm/activities/my-tasks?state=all&pageSize=100')).body.meta.total).toBeGreaterThanOrEqual(5);
    expect((await rep1.get('/crm/activities/my-tasks?state=bogus')).status).toBe(400);
    expect((await rep2.get('/crm/activities/my-tasks')).body.data.map((t: { subject: string }) => t.subject)).not.toContain('Soon task'); // only my own
    expect(later.id && soon.id && overdue.id && undated.id).toBeTruthy();

    const assigned = await mgr.post('/crm/activities', { type: 'task', subject: 'Handled by rep2', ownerId: ids.rep2, dueAt: inHours(24) });
    expect(assigned.body.data.ownerId).toBe(ids.rep2);
    expect((await rep2.get('/crm/activities/my-tasks')).body.data.map((t: { subject: string }) => t.subject)).toContain('Handled by rep2');
    const note = await owner.notification.findFirst({ where: { companyId: h.A, userId: ids.rep2, type: 'crm.task_assigned' } });
    expect(note?.body).toContain('Handled by rep2');
    expect(await owner.notification.count({ where: { companyId: h.A, userId: ids.rep1, type: 'crm.task_assigned' } })).toBe(0); // self-created tasks do not notify
  });

  it('updates, completes once, and deletes within permissions', async () => {
    const t = (await rep1.post('/crm/activities', { type: 'task', subject: 'Prepare quote', dueAt: inHours(10) })).body.data;
    const up = await rep1.patch(`/crm/activities/${t.id}`, { version: 1, subject: 'Prepare final quote', body: 'Include discount', dueAt: inHours(20), reminderAt: inHours(19) });
    expect(up.body.data).toMatchObject({ subject: 'Prepare final quote', version: 2 });
    expect((await rep1.patch(`/crm/activities/${t.id}`, { version: 1, subject: 'stale' })).body.error.code).toBe('VERSION_MISMATCH');
    expect((await rep1.patch(`/crm/activities/${t.id}`, { version: 2, reminderAt: inHours(30) })).status).toBe(400); // after the due date
    expect((await rep2.patch(`/crm/activities/${t.id}`, { version: 2, subject: 'hijack' })).status).toBe(404);
    expect((await rep2.del(`/crm/activities/${t.id}`)).status).toBe(404);

    const rs = await Promise.all([rep1.post(`/crm/activities/${t.id}/complete`, { version: 2 }), rep1.post(`/crm/activities/${t.id}/complete`, { version: 2 })]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
    const doneAt = (await rep1.get(`/crm/activities/${t.id}`)).body.data.completedAt;
    expect((await rep1.post(`/crm/activities/${t.id}/complete`, { version: 3 })).body.error.code).toBe('ALREADY_COMPLETED');
    expect((await rep1.get(`/crm/activities/${t.id}`)).body.data.completedAt).toBe(doneAt); // the completion time is never overwritten
    expect((await rep1.patch(`/crm/activities/${t.id}`, { version: 3, subject: 'late edit' })).body.error.code).toBe('ACTIVITY_COMPLETED');
    expect((await rep1.post(`/crm/activities/${ids.noteId}/complete`, { version: 1 })).body.error.code).toBe('NOT_A_TASK');
    expect((await rep1.del(`/crm/activities/${t.id}`)).status).toBe(200);
    expect((await rep1.get(`/crm/activities/${t.id}`)).status).toBe(404);
  });

  it('sends each due reminder exactly once, even with concurrent workers', async () => {
    const svc = h.app.get(ActivitiesService);
    const mk = async (subject: string, over: Record<string, unknown>) => (await rep1.post('/crm/activities', { type: 'task', subject, dueAt: inHours(3), ...over })).body.data as { id: string; version: number };
    const due = await mk('Reminder due', { reminderAt: inHours(-1) });
    const future = await mk('Reminder future', { reminderAt: inHours(2) });
    const completed = await mk('Reminder completed', { reminderAt: inHours(-1) });
    await mk('No reminder', {});
    await rep1.post(`/crm/activities/${completed.id}/complete`, { version: 1 });
    const count = () => owner.notification.count({ where: { companyId: h.A, userId: ids.rep1, type: 'crm.task_reminder' } });
    expect(await count()).toBe(0);
    const sent = await Promise.all([svc.sendDueReminders(), svc.sendDueReminders()]);
    expect(sent[0]! + sent[1]!).toBeGreaterThanOrEqual(1);
    expect(await count()).toBe(1); // one reminder, not two
    const n1 = await owner.notification.findFirstOrThrow({ where: { companyId: h.A, userId: ids.rep1, type: 'crm.task_reminder' } });
    expect(n1.title).toContain('Reminder due');
    expect((await owner.crmActivity.findUniqueOrThrow({ where: { id: due.id } })).reminderSentAt).not.toBeNull();
    expect((await owner.crmActivity.findUniqueOrThrow({ where: { id: future.id } })).reminderSentAt).toBeNull();
    await svc.sendDueReminders();
    expect(await count()).toBe(1); // a later run does not repeat it
    // the time passes for the future one
    const later = await svc.sendDueReminders(new Date(Date.now() + 3 * 3_600_000));
    expect(later).toBeGreaterThanOrEqual(1);
    expect(await count()).toBe(2);
    expect(JSON.stringify((await rep1.get('/notifications')).body.data)).toContain('Reminder future');
    // changing the reminder re-arms it
    const rearm = await rep1.patch(`/crm/activities/${due.id}`, { version: 1, reminderAt: inHours(-0.5) });
    expect(rearm.status).toBe(200);
    await svc.sendDueReminders();
    expect(await count()).toBe(3);
  });

  it('builds a unified timeline per record, honouring the type-specific permission', async () => {
    const lead = await mkLead(rep1);
    await rep1.post('/crm/activities', { type: 'call', subject: 'Intro call', leadId: lead.id, occurredAt: inHours(-5) });
    await rep1.post('/crm/activities', { type: 'meeting', subject: 'Site visit', leadId: lead.id, occurredAt: inHours(-1) });
    await rep1.post(`/crm/leads/${lead.id}/status`, { version: 1, status: 'contacted' });
    const tl = (await rep1.get(`/crm/timeline?entityType=lead&entityId=${lead.id}`)).body;
    expect(tl.data.map((e: { kind: string; title: string }) => `${e.kind}:${e.title}`)).toEqual(expect.arrayContaining(['activity:Intro call', 'activity:Site visit', 'event:Lead created', 'event:Lead status changed']));
    const times = tl.data.map((e: { at: string }) => new Date(e.at).getTime());
    expect([...times].sort((a: number, b: number) => b - a)).toEqual(times); // newest first
    expect((await rep1.get(`/crm/timeline?entityType=lead&entityId=${lead.id}&pageSize=2&page=2`)).body.meta).toMatchObject({ page: 2, pageSize: 2, total: tl.meta.total });
    expect((await rep2.get(`/crm/timeline?entityType=lead&entityId=${lead.id}`)).status).toBe(404);
    expect((await (await h.as('cashier')).get(`/crm/timeline?entityType=lead&entityId=${lead.id}`)).status).toBe(403);
    expect((await (await h.as('emp')).get(`/crm/timeline?entityType=customer&entityId=${ids.custA}`)).status).toBe(403);
    expect((await rep1.get('/crm/timeline?entityType=martian&entityId=x')).status).toBe(400);
    expect((await (await h.as('outsider')).get(`/crm/timeline?entityType=customer&entityId=${ids.custA}`)).status).toBe(404);

    // customer timeline: activities, tickets, opportunities, and the conversion
    const lead2 = await mkLead(rep1, { firstName: 'Timeline', lastName: `Conv${uniq()}` });
    await rep1.post('/crm/activities', { type: 'call', subject: 'Pre-sale call', leadId: lead2.id });
    const conv = (await rep1.post(`/crm/leads/${lead2.id}/convert`, { version: 1, opportunity: { name: 'Timeline deal', value: '1000.00' } })).body.data;
    await rep1.post('/crm/activities', { type: 'note', subject: 'Post-sale note', customerId: conv.customer.id });
    const tk = await rep1.post('/crm/tickets', { customerId: conv.customer.id, subject: 'Timeline ticket', priority: 'low' });
    await rep1.post('/crm/activities', { type: 'note', subject: 'Ticket note', ticketId: tk.body.data.id });
    const ct = (await (await h.as('cashier')).get(`/crm/timeline?entityType=customer&entityId=${conv.customer.id}`)).body.data as { kind: string; title: string }[];
    expect(ct.map((e) => e.title)).toEqual(expect.arrayContaining(['Pre-sale call', 'Post-sale note', 'Ticket note', 'Timeline deal', 'Converted from lead']));
    expect(ct.some((e) => e.kind === 'ticket' && e.title.endsWith('Timeline ticket'))).toBe(true);
    expect((await rep1.get(`/crm/customers/${conv.customer.id}/timeline`)).body.meta.total).toBe(ct.length);
    const tkTl = (await rep1.get(`/crm/timeline?entityType=ticket&entityId=${tk.body.data.id}`)).body.data as { kind: string; title: string }[];
    expect(tkTl.map((e) => e.title)).toEqual(expect.arrayContaining(['Ticket note', 'Ticket created']));
    const oppTl = (await rep1.get(`/crm/timeline?entityType=opportunity&entityId=${conv.opportunityId}`)).body.data as { title: string }[];
    expect(oppTl.map((e) => e.title)).toContain('Opportunity created');
  });
});

describe('audit', () => {
  it('keeps the tamper-evident audit chain valid after all pipeline and activity changes', async () => {
    const v = await h.app.get(AuditService).verifyChain(h.A);
    expect(v.ok).toBe(true);
    expect(v.checked).toBeGreaterThan(50);
    const actions = (await owner.auditLog.findMany({ where: { companyId: h.A, module: 'crm' }, select: { action: true } })).map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(['create_opportunity', 'move_stage', 'won_opportunity', 'lost_opportunity', 'create_activity', 'complete_task']));
  });
});
