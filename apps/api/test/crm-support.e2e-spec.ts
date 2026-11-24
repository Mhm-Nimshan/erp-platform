import { PrismaService } from '../src/database/prisma.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { Client, crmHarness } from './crm-harness';

jest.setTimeout(60_000);

const h = crmHarness('crms');
const { owner, ids } = h;
let n = 0;
const uniq = () => `${Date.now().toString(36)}${++n}`;
const addDays = (s: string, d: number) => new Date(new Date(`${s}T00:00:00Z`).getTime() + d * 86_400_000).toISOString().slice(0, 10);
const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

let admin: Client;
let mgr: Client;
let rep1: Client;
let rep2: Client;
let brrep: Client;

const mkCustomer = async (who: Client = rep1, over: Record<string, unknown> = {}) => {
  const r = await who.post('/crm/customers', { type: 'business', name: `Support Customer ${uniq()}`, ...over });
  expect(r.status).toBe(201);
  return r.body.data as { id: string; customerCode: string; version: number };
};
const mkLead = async (who: Client = rep1, over: Record<string, unknown> = {}) => {
  const r = await who.post('/crm/leads', { firstName: 'Camp', lastName: `Lead${uniq()}`, email: `camp.${uniq()}@c.test`, ...over });
  expect(r.status).toBe(201);
  return r.body.data as { id: string; version: number; leadNo: string };
};
const mkTicket = async (who: Client, over: Record<string, unknown> = {}) => {
  const r = await who.post('/crm/tickets', { customerId: ids.cust, subject: `Ticket ${uniq()}`, priority: 'medium', ...over });
  expect(r.status).toBe(201);
  return r.body.data as { id: string; ticketNo: string; version: number; slaDueAt: string; createdAt: string };
};

beforeAll(async () => {
  await h.init();
  await h.mkUser('admin', 'Company Admin');
  await h.mkUser('mgr', 'Sales Manager');
  await h.mkUser('rep1', 'Sales Representative');
  await h.mkUser('rep2', 'Sales Representative');
  await h.mkUser('brrep', 'Sales Representative', { branchId: ids.br2 });
  await h.mkUser('emp', 'Employee');
  await h.mkUser('outsider', 'Company Admin', { company: h.B });
  await h.boot();
  admin = await h.as('admin');
  mgr = await h.as('mgr');
  rep1 = await h.as('rep1');
  rep2 = await h.as('rep2');
  brrep = await h.as('brrep');
  ids.cust = (await mkCustomer(mgr)).id;
  expect((await admin.post('/crm/pipelines', { name: 'Sales', stages: [{ name: 'Qualify', probability: 20 }] })).status).toBe(201);
});

afterAll(() => h.close());

// ================================================================================ campaigns
describe('campaigns', () => {
  it('creates and validates campaigns', async () => {
    const bad = async (body: Record<string, unknown>) => expect((await mgr.post('/crm/campaigns', { name: `C ${uniq()}`, channel: 'email', ...body })).status).toBe(400);
    await bad({ channel: 'carrier-pigeon' });
    await bad({ budget: '10.999' });
    await bad({ budget: 5000 });
    await bad({ budget: '-5.00' });
    await bad({ startDate: '2026-02-30' });
    await bad({ startDate: addDays(todayIso, 10), endDate: addDays(todayIso, 5) });
    await bad({ name: '' });
    expect((await rep1.post('/crm/campaigns', { name: 'Rep made', channel: 'sms' })).status).toBe(403);
    expect((await (await h.as('emp')).get('/crm/campaigns')).status).toBe(403);
    const c = await mgr.post('/crm/campaigns', { name: 'Avurudu Sale', channel: 'sms', budget: '50000.00', startDate: todayIso, endDate: addDays(todayIso, 14), description: 'Seasonal promotion' });
    expect(c.status).toBe(201);
    expect(c.body.data).toMatchObject({ status: 'draft', budget: '50000.00', actualCost: '0.00', startDate: todayIso, endDate: addDays(todayIso, 14), ownerId: ids.mgr, version: 1 });
    ids.camp = c.body.data.id;
    expect((await mgr.post('/crm/campaigns', { name: 'Avurudu Sale', channel: 'email' })).body.error.code).toBe('DUPLICATE_CAMPAIGN');
    expect((await rep1.get(`/crm/campaigns/${ids.camp}`)).status).toBe(200);
    expect((await rep1.get('/crm/campaigns?channel=sms&status=draft')).body.data.map((x: { id: string }) => x.id)).toContain(ids.camp);
    expect((await (await h.as('outsider')).get(`/crm/campaigns/${ids.camp}`)).status).toBe(404);
  });

  it('follows the lifecycle draft, active, completed or cancelled', async () => {
    const u = await mgr.patch(`/crm/campaigns/${ids.camp}`, { version: 1, budget: '60000.00', actualCost: '100.00', endDate: addDays(todayIso, 20) });
    expect(u.body.data).toMatchObject({ budget: '60000.00', actualCost: '100.00', version: 2 });
    expect((await mgr.patch(`/crm/campaigns/${ids.camp}`, { version: 1, name: 'stale' })).body.error.code).toBe('VERSION_MISMATCH');
    expect((await mgr.patch(`/crm/campaigns/${ids.camp}`, { version: 2, startDate: addDays(todayIso, 40) })).status).toBe(400); // after the end date
    expect((await mgr.post(`/crm/campaigns/${ids.camp}/status`, { version: 2, status: 'completed' })).body.error.code).toBe('INVALID_CAMPAIGN_TRANSITION');
    expect((await mgr.post(`/crm/campaigns/${ids.camp}/status`, { version: 2, status: 'active' })).body.data.status).toBe('active');
    const done = await mgr.post(`/crm/campaigns/${ids.camp}/status`, { version: 3, status: 'completed' });
    expect(done.body.data.status).toBe('completed');
    expect((await mgr.post(`/crm/campaigns/${ids.camp}/status`, { version: 4, status: 'active' })).body.error.code).toBe('INVALID_CAMPAIGN_TRANSITION');
    expect((await mgr.patch(`/crm/campaigns/${ids.camp}`, { version: 4, budget: '1.00' })).body.error.code).toBe('CAMPAIGN_CLOSED');
    expect((await mgr.patch(`/crm/campaigns/${ids.camp}`, { version: 4, actualCost: '120.00' })).body.error.code).toBe('CAMPAIGN_CLOSED'); // a finished campaign is frozen
    const other = (await mgr.post('/crm/campaigns', { name: `Cancelled ${uniq()}`, channel: 'web' })).body.data;
    expect((await mgr.post(`/crm/campaigns/${other.id}/status`, { version: 1, status: 'cancelled' })).body.data.status).toBe('cancelled');
    expect((await mgr.post(`/crm/campaigns/${other.id}/members`, { leadIds: [(await mkLead()).id] })).body.error.code).toBe('CAMPAIGN_CLOSED');
  });

  it('records members and responses and reports performance with exact decimals', async () => {
    const camp = (await mgr.post('/crm/campaigns', { name: `Performance ${uniq()}`, channel: 'email', budget: '10000.00' })).body.data;
    expect((await mgr.post(`/crm/campaigns/${camp.id}/status`, { version: 1, status: 'active' })).status).toBe(200);
    const l1 = await mkLead(rep1, { campaignId: camp.id });
    const l2 = await mkLead(rep1, { campaignId: camp.id });
    const l3 = await mkLead(rep1); // not from the campaign, but contacted by it
    const cust = await mkCustomer(rep1);
    expect((await rep1.post('/crm/leads', { firstName: 'Bad', lastName: 'Campaign', campaignId: '019a0000-0000-7000-8000-000000000000' })).body.error.code).toBe('CAMPAIGN_NOT_FOUND');

    const add = await mgr.post(`/crm/campaigns/${camp.id}/members`, { leadIds: [l1.id, l2.id, l3.id], customerIds: [cust.id] });
    expect(add.status).toBe(201);
    expect(add.body.data).toEqual({ requested: 4, added: 4, skipped: 0 });
    const again = await mgr.post(`/crm/campaigns/${camp.id}/members`, { leadIds: [l1.id], customerIds: [cust.id] });
    expect(again.body.data).toEqual({ requested: 2, added: 0, skipped: 2 }); // never duplicated
    const concurrent = await Promise.all([0, 1, 2].map(() => mgr.post(`/crm/campaigns/${camp.id}/members`, { leadIds: [l3.id] })));
    expect(concurrent.every((r) => r.status === 201)).toBe(true);
    expect(await owner.crmCampaignMember.count({ where: { campaignId: camp.id } })).toBe(4);
    expect((await mgr.post(`/crm/campaigns/${camp.id}/members`, { leadIds: ['019a0000-0000-7000-8000-000000000000'] })).status).toBe(404);
    expect((await mgr.post(`/crm/campaigns/${camp.id}/members`, {})).status).toBe(400);
    expect((await mgr.post(`/crm/campaigns/${camp.id}/members`, { leadIds: ['nope'] })).status).toBe(400);
    expect((await rep1.post(`/crm/campaigns/${camp.id}/members`, { leadIds: [l1.id] })).status).toBe(403);
    await expect(owner.crmCampaignMember.create({ data: { companyId: h.A, campaignId: camp.id, leadId: l1.id, customerId: cust.id } })).rejects.toThrow(); // exactly one party

    const members = (await mgr.get(`/crm/campaigns/${camp.id}/members?pageSize=10`)).body;
    expect(members.meta.total).toBe(4);
    const m1 = members.data.find((m: { leadId: string | null }) => m.leadId === l1.id);
    expect(members.data.find((m: { kind: string }) => m.kind === 'customer')).toMatchObject({ customerId: cust.id, ref: cust.customerCode });
    expect((await mgr.get(`/crm/campaigns/${camp.id}/members?kind=customer`)).body.meta.total).toBe(1);
    const resp = await mgr.post(`/crm/campaigns/${camp.id}/members/${m1.id}/response`, { note: 'Replied to the e-mail' });
    expect(resp.status).toBe(200);
    expect((await mgr.post(`/crm/campaigns/${camp.id}/members/${m1.id}/response`, {})).body.error.code).toBe('ALREADY_RESPONDED'); // the first response is kept
    expect((await mgr.post(`/crm/campaigns/${camp.id}/members/019a0000-0000-7000-8000-000000000000/response`, {})).status).toBe(404);
    expect((await mgr.get(`/crm/campaigns/${camp.id}/members?response=responded`)).body.data.map((m: { id: string }) => m.id)).toEqual([m1.id]);
    expect((await mgr.get(`/crm/campaigns/${camp.id}/members?response=pending`)).body.meta.total).toBe(3);

    await mgr.patch(`/crm/campaigns/${camp.id}`, { version: 2, actualCost: '3000.00' });
    const conv = await rep1.post(`/crm/leads/${l1.id}/convert`, { version: 1, opportunity: { name: 'Campaign deal', value: '4000.00' } }); // a generated lead converts
    expect(conv.status).toBe(200);
    expect((await rep1.post(`/crm/opportunities/${conv.body.data.opportunityId}/win`, { version: 1 })).status).toBe(200);
    const perf = (await rep1.get(`/crm/campaigns/${camp.id}/performance`)).body.data;
    expect(perf).toMatchObject({
      budget: '10000.00', actualCost: '3000.00', budgetRemaining: '7000.00', members: 4, responded: 1, responseRatePercent: '25.00',
      leads: 2, convertedLeads: 1, conversionRatePercent: '50.00', costPerLead: '1500.00', wonOpportunities: 1, wonValue: '4000.00',
    });
    const empty = (await mgr.post('/crm/campaigns', { name: `Empty ${uniq()}`, channel: 'event' })).body.data;
    expect((await mgr.get(`/crm/campaigns/${empty.id}/performance`)).body.data).toMatchObject({ members: 0, responseRatePercent: null, leads: 0, costPerLead: null, conversionRatePercent: null, wonOpportunities: 0, wonValue: '0.00' });
    // removing a member
    expect((await mgr.del(`/crm/campaigns/${camp.id}/members/${m1.id}`)).status).toBe(200);
    expect((await mgr.del(`/crm/campaigns/${camp.id}/members/${m1.id}`)).status).toBe(404);
    expect((await (await h.as('outsider')).get(`/crm/campaigns/${camp.id}/performance`)).status).toBe(404);
    expect(l2.id).toBeDefined();
  });
});

// ====================================================================================== support
describe('support tickets', () => {
  it('creates a ticket with a number, SLA due time from company settings, and notifies the assignee', async () => {
    const t = await mkTicket(rep1, { priority: 'urgent', subject: 'Printer on fire', assigneeId: ids.rep2, isComplaint: true, description: 'Smoke everywhere' });
    expect(t.ticketNo).toMatch(/^TKT-\d{5}$/);
    const full = (await rep1.get(`/crm/tickets/${t.id}`)).body.data;
    expect(full).toMatchObject({ status: 'open', priority: 'urgent', isComplaint: true, assigneeId: ids.rep2, slaBreached: false, resolution: null, version: 1 });
    expect(new Date(full.slaDueAt).getTime() - new Date(full.createdAt).getTime()).toBe(4 * 3_600_000); // default: urgent = 4 hours
    const low = await mkTicket(rep1, { priority: 'low' });
    expect(new Date(low.slaDueAt).getTime() - new Date(low.createdAt).getTime()).toBe(72 * 3_600_000);
    const note = await owner.notification.findFirst({ where: { companyId: h.A, userId: ids.rep2, type: 'crm.ticket_assigned' } });
    expect(note?.title).toBe(`Ticket assigned: ${t.ticketNo}`);
    expect(note?.body).toContain('Printer on fire');
    expect(await owner.notification.count({ where: { companyId: h.A, userId: ids.rep1, type: 'crm.ticket_assigned' } })).toBe(0);
    ids.tkt = t.id;
    const hist = (await rep1.get(`/crm/tickets/${t.id}/history`)).body.data as { changeType: string }[];
    expect(hist.map((x) => x.changeType)).toEqual(['created']);
  });

  it('derives the SLA from per-company settings', async () => {
    expect((await admin.put('/settings/crm.ticketSlaHours', { value: { low: 100, medium: 50, high: 10, urgent: 1 } })).status).toBe(200);
    const t = await mkTicket(rep1, { priority: 'high' });
    expect(new Date(t.slaDueAt).getTime() - new Date(t.createdAt).getTime()).toBe(10 * 3_600_000);
    expect((await admin.put('/settings/crm.ticketSlaHours', { value: { low: 100 } })).status).toBe(400); // every priority is required
    expect((await admin.put('/settings/crm.ticketSlaHours', { value: { low: 0, medium: 1, high: 1, urgent: 1 } })).status).toBe(400);
    expect((await rep1.put('/settings/crm.ticketSlaHours', { value: { low: 1, medium: 1, high: 1, urgent: 1 } })).status).toBe(403);
    // changing the priority re-derives the due time from the creation time
    const up = await rep1.patch(`/crm/tickets/${t.id}`, { version: 1, priority: 'low' });
    expect(new Date(up.body.data.slaDueAt).getTime() - new Date(t.createdAt).getTime()).toBe(100 * 3_600_000);
    expect((await admin.del('/settings/crm.ticketSlaHours')).status).toBe(200);
    const back = await mkTicket(rep1, { priority: 'urgent' });
    expect(new Date(back.slaDueAt).getTime() - new Date(back.createdAt).getTime()).toBe(4 * 3_600_000);
  });

  it('validates input and references', async () => {
    const bad = async (body: Record<string, unknown>, status: number, code?: string) => {
      const r = await rep1.post('/crm/tickets', { customerId: ids.cust, subject: 'x', priority: 'low', ...body });
      expect([JSON.stringify(body), r.status]).toEqual([JSON.stringify(body), status]);
      if (code) expect(r.body.error.code).toBe(code);
    };
    await bad({ priority: 'critical' }, 400);
    await bad({ subject: '' }, 400);
    await bad({ customerId: 'nope' }, 400);
    await bad({ customerId: '019a0000-0000-7000-8000-000000000000' }, 404);
    await bad({ assigneeId: ids.outsider }, 422, 'USER_NOT_FOUND');
    await bad({ branchId: ids.brB }, 422, 'BRANCH_NOT_FOUND');
    await bad({ isComplaint: 'yes' }, 400);
    const archived = await mkCustomer(mgr);
    await mgr.post(`/crm/customers/${archived.id}/archive`, { version: 1 });
    await bad({ customerId: archived.id }, 422, 'CUSTOMER_NOT_ACTIVE');
    expect((await (await h.as('emp')).post('/crm/tickets', { customerId: ids.cust, subject: 'x', priority: 'low' })).status).toBe(403);
    expect((await (await h.as('outsider')).post('/crm/tickets', { customerId: ids.cust, subject: 'x', priority: 'low' })).status).toBe(404);
  });

  it('numbers tickets without gaps, even under concurrency or after a failed attempt', async () => {
    const before = await owner.crmTicket.count({ where: { companyId: h.A } });
    const failed = await rep1.post('/crm/tickets', { customerId: ids.cust, subject: 'will fail', priority: 'low', assigneeId: ids.outsider });
    expect(failed.status).toBe(422);
    const rs = await Promise.all([0, 1, 2, 3, 4].map(() => rep1.post('/crm/tickets', { customerId: ids.cust, subject: `parallel ${uniq()}`, priority: 'low' })));
    expect(rs.every((r) => r.status === 201)).toBe(true);
    const nos = rs.map((r) => Number(r.body.data.ticketNo.slice(4))).sort((a, b) => a - b);
    expect(new Set(nos).size).toBe(5);
    expect(nos).toEqual([before + 1, before + 2, before + 3, before + 4, before + 5]); // the failed attempt burned no number
    expect(await owner.crmTicket.count({ where: { companyId: h.A } })).toBe(before + 5);
  });

  it('updates tickets, records history and reassigns with a notification', async () => {
    const t = await mkTicket(rep1, { priority: 'low', subject: 'Slow dashboard' });
    const up = await rep1.patch(`/crm/tickets/${t.id}`, { version: 1, subject: 'Slow dashboard on mobile', priority: 'high', isComplaint: true });
    expect(up.body.data).toMatchObject({ subject: 'Slow dashboard on mobile', priority: 'high', isComplaint: true, version: 2 });
    expect((await rep1.patch(`/crm/tickets/${t.id}`, { version: 1, subject: 'stale' })).body.error.code).toBe('VERSION_MISMATCH');
    const assign = await mgr.patch(`/crm/tickets/${t.id}`, { version: 2, assigneeId: ids.rep2 });
    expect(assign.body.data.assigneeId).toBe(ids.rep2);
    expect(await owner.notification.count({ where: { companyId: h.A, userId: ids.rep2, type: 'crm.ticket_assigned', body: { contains: 'Slow dashboard on mobile' } } })).toBe(1);
    expect((await mgr.patch(`/crm/tickets/${t.id}`, { version: 3, assigneeId: null })).body.data.assigneeId).toBeNull();
    const hist = (await mgr.get(`/crm/tickets/${t.id}/history`)).body.data as { changeType: string; before: unknown; after: Record<string, unknown> }[];
    expect(hist.map((x) => x.changeType)).toEqual(['created', 'priority_changed', 'assigned', 'assigned']);
    expect(hist[1]!.after).toMatchObject({ priority: 'high', isComplaint: true });
    const row = await owner.crmTicketHistory.findFirstOrThrow({ where: { ticketId: t.id } });
    await expect(owner.crmTicketHistory.update({ where: { id: row.id }, data: { changeType: 'x' } })).rejects.toThrow(/append-only/);
    await expect(h.app.get(PrismaService).withTenant({ companyId: h.A }, (tx) => tx.crmTicketHistory.deleteMany({}))).rejects.toThrow();
    // concurrent edits on the same version: one wins
    const rs = await Promise.all([mgr.patch(`/crm/tickets/${t.id}`, { version: 4, subject: 'A' }), admin.patch(`/crm/tickets/${t.id}`, { version: 4, subject: 'B' })]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('moves through the status workflow and records the resolution', async () => {
    const t = await mkTicket(rep1);
    const s = (v: number, status: string, extra: Record<string, unknown> = {}) => rep1.post(`/crm/tickets/${t.id}/status`, { version: v, status, ...extra });
    expect((await s(1, 'resolved')).status).toBe(400); // resolution required
    expect((await s(1, 'closed')).body.error.code).toBe('INVALID_TICKET_TRANSITION'); // must be resolved first
    expect((await s(1, 'in_progress')).body.data.status).toBe('in_progress');
    expect((await s(2, 'waiting')).body.data.status).toBe('waiting');
    const res = await s(3, 'resolved', { resolution: 'Replaced the faulty cable' });
    expect(res.body.data).toMatchObject({ status: 'resolved', resolution: 'Replaced the faulty cable' });
    expect(res.body.data.resolvedAt).not.toBeNull();
    const reopened = await s(4, 'open');
    expect(reopened.body.data).toMatchObject({ status: 'open', resolution: null, resolvedAt: null });
    expect((await s(5, 'resolved', { resolution: 'Fixed for real' })).status).toBe(200);
    const closed = await s(6, 'closed');
    expect(closed.body.data.status).toBe('closed');
    expect(closed.body.data.closedAt).not.toBeNull();
    expect((await s(7, 'open')).body.error.code).toBe('INVALID_TICKET_TRANSITION'); // closed is final
    expect((await rep1.patch(`/crm/tickets/${t.id}`, { version: 7, subject: 'x' })).body.error.code).toBe('TICKET_CLOSED');
    expect((await rep1.post(`/crm/tickets/${t.id}/comments`, { body: 'late' })).body.error.code).toBe('TICKET_CLOSED');
    const hist = (await rep1.get(`/crm/tickets/${t.id}/history`)).body.data as { changeType: string }[];
    expect(hist.filter((x) => x.changeType === 'status_changed')).toHaveLength(6);
    await expect(owner.crmTicket.update({ where: { id: t.id }, data: { status: 'resolved', resolution: null } })).rejects.toThrow(); // database: resolved needs a resolution

    const race = await mkTicket(rep1);
    const rs = await Promise.all([1, 2, 3].map((i) => rep1.post(`/crm/tickets/${race.id}/status`, { version: 1, status: i === 1 ? 'in_progress' : i === 2 ? 'waiting' : 'resolved', resolution: 'racing' })));
    expect(rs.filter((r) => r.status === 200)).toHaveLength(1); // exactly one transition wins; the others see a stale version or an invalid move
    expect(rs.filter((r) => r.status !== 200).every((r) => [409, 422].includes(r.status))).toBe(true);
  });

  it('keeps an append-only comment thread and notifies the assignee', async () => {
    const t = await mkTicket(rep1, { assigneeId: ids.rep2, subject: 'Thread ticket' });
    const c1 = await rep1.post(`/crm/tickets/${t.id}/comments`, { body: 'Customer called again' });
    expect(c1.status).toBe(201);
    expect(c1.body.data).toMatchObject({ body: 'Customer called again', isInternal: false, authorId: ids.rep1 });
    expect((await mgr.post(`/crm/tickets/${t.id}/comments`, { body: 'Internal: escalate', isInternal: true })).body.data.isInternal).toBe(true);
    expect((await rep1.post(`/crm/tickets/${t.id}/comments`, { body: '   ' })).status).toBe(400);
    expect((await rep1.post(`/crm/tickets/${t.id}/comments`, { body: 'x'.repeat(4001) })).status).toBe(400);
    const own = await rep2.post(`/crm/tickets/${t.id}/comments`, { body: 'Working on it' }); // the assignee's own comment notifies nobody
    expect(own.status).toBe(201);
    const list = (await rep2.get(`/crm/tickets/${t.id}/comments`)).body.data as { body: string }[];
    expect(list.map((c) => c.body)).toEqual(['Customer called again', 'Internal: escalate', 'Working on it']);
    expect(await owner.notification.count({ where: { companyId: h.A, userId: ids.rep2, type: 'crm.ticket_comment', title: `New comment on ${t.ticketNo}` } })).toBe(2);
    const row = await owner.crmTicketComment.findFirstOrThrow({ where: { ticketId: t.id } });
    await expect(owner.crmTicketComment.update({ where: { id: row.id }, data: { body: 'edited' } })).rejects.toThrow(/append-only/);
    await expect(h.app.get(PrismaService).withTenant({ companyId: h.A }, (tx) => tx.crmTicketComment.deleteMany({}))).rejects.toThrow();
    await expect(owner.crmTicketComment.create({ data: { companyId: h.A, ticketId: t.id, body: '  ' } })).rejects.toThrow(); // blank comments are refused by the database
    expect((await (await h.as('outsider')).get(`/crm/tickets/${t.id}/comments`)).status).toBe(404);
  });

  it('shows representatives only tickets assigned to them (or created by them); managers see all', async () => {
    const mine = await mkTicket(mgr, { assigneeId: ids.rep1, subject: 'Assigned to rep1' });
    const other = await mkTicket(mgr, { assigneeId: ids.rep2, subject: 'Assigned to rep2' });
    const unassigned = await mkTicket(mgr, { subject: 'Nobody yet' });
    expect((await rep1.get(`/crm/tickets/${mine.id}`)).status).toBe(200);
    expect((await rep1.get(`/crm/tickets/${other.id}`)).status).toBe(404);
    expect((await rep1.get(`/crm/tickets/${unassigned.id}`)).status).toBe(404);
    expect((await rep1.patch(`/crm/tickets/${other.id}`, { version: 1, subject: 'x' })).status).toBe(404);
    expect((await rep1.post(`/crm/tickets/${other.id}/comments`, { body: 'x' })).status).toBe(404);
    expect((await rep1.post(`/crm/tickets/${other.id}/status`, { version: 1, status: 'waiting' })).status).toBe(404);
    const seen = (await rep1.get('/crm/tickets?pageSize=100')).body.data.map((x: { id: string }) => x.id);
    expect(seen).toContain(mine.id);
    expect(seen).not.toContain(other.id);
    const all = (await mgr.get('/crm/tickets?pageSize=100')).body.data.map((x: { id: string }) => x.id);
    expect(all).toEqual(expect.arrayContaining([mine.id, other.id, unassigned.id]));
    expect((await mgr.get(`/crm/tickets?assigneeId=${ids.rep2}`)).body.data.map((x: { id: string }) => x.id)).toContain(other.id);
    expect((await mgr.get('/crm/tickets?isComplaint=true&sort=ticketNo')).body.data.every((x: { isComplaint: boolean }) => x.isComplaint)).toBe(true);
    expect((await mgr.get('/crm/tickets?sort=description')).status).toBe(400);
    expect((await mgr.get('/crm/tickets?priority=nope')).status).toBe(400);
  });

  it('limits branch-restricted representatives to their branch', async () => {
    const hq = await mkTicket(mgr, { branchId: ids.hq, assigneeId: ids.brrep });
    const b2 = await mkTicket(mgr, { branchId: ids.br2, assigneeId: ids.brrep });
    expect((await brrep.get(`/crm/tickets/${hq.id}`)).status).toBe(404);
    expect((await brrep.get(`/crm/tickets/${b2.id}`)).status).toBe(200);
    expect((await brrep.post('/crm/tickets', { customerId: ids.cust, subject: 'x', priority: 'low', branchId: ids.hq })).status).toBe(403);
  });

  it('flags tickets that miss their SLA and filters overdue ones', async () => {
    const late = await mkTicket(rep1, { priority: 'urgent', subject: 'Overdue ticket' });
    const fine = await mkTicket(rep1, { priority: 'low', subject: 'On time ticket' });
    await owner.crmTicket.update({ where: { id: late.id }, data: { slaDueAt: new Date(Date.now() - 3_600_000) } });
    const view = (await rep1.get(`/crm/tickets/${late.id}`)).body.data;
    expect(view.slaBreached).toBe(true);
    const overdue = (await rep1.get('/crm/tickets?overdue=true&pageSize=100')).body.data.map((x: { id: string }) => x.id);
    expect(overdue).toContain(late.id);
    expect(overdue).not.toContain(fine.id);
    expect((await rep1.get('/crm/tickets?overdue=false&pageSize=100')).body.data.map((x: { id: string }) => x.id)).toContain(fine.id);
    // resolving after the due time is still a breach, and the ticket is no longer "overdue"
    const res = await rep1.post(`/crm/tickets/${late.id}/status`, { version: 1, status: 'resolved', resolution: 'Fixed late' });
    expect(res.body.data.slaBreached).toBe(true);
    expect((await rep1.get('/crm/tickets?overdue=true&pageSize=100')).body.data.map((x: { id: string }) => x.id)).not.toContain(late.id);
    const quick = await rep1.post(`/crm/tickets/${fine.id}/status`, { version: 1, status: 'resolved', resolution: 'Fixed quickly' });
    expect(quick.body.data.slaBreached).toBe(false);
  });
});

// =================================================================================== dashboard
describe('dashboard', () => {
  it('summarises counts and values consistently with the underlying data', async () => {
    const d = (await mgr.get('/crm/dashboard')).body.data;
    const leads = await owner.crmLead.groupBy({ by: ['status'], where: { companyId: h.A }, _count: { _all: true } });
    expect(d.leadsByStatus).toEqual(Object.fromEntries(leads.map((r) => [r.status, r._count._all])));
    expect(d.activeCustomers).toBe(await owner.crmCustomer.count({ where: { companyId: h.A, status: 'active' } }));
    expect(d.openTickets).toBe(await owner.crmTicket.count({ where: { companyId: h.A, status: { notIn: ['resolved', 'closed'] } } }));
    expect(d.overdueTickets).toBe(await owner.crmTicket.count({ where: { companyId: h.A, status: { notIn: ['resolved', 'closed'] }, slaDueAt: { lt: new Date() } } }));
    expect(d.openOpportunities).toEqual({ count: 0, value: '0.00', weightedValue: '0.00' });
    expect([d.myOpenTasks, d.myOverdueTasks]).toEqual([0, 0]);
    // a pipeline and a deal change the money figures
    const o = await mgr.post('/crm/opportunities', { name: 'Dashboard deal', customerId: ids.cust, value: '12345.67' });
    expect(o.status).toBe(201);
    await mgr.post('/crm/activities', { type: 'task', subject: 'Dash task', dueAt: new Date(Date.now() - 3_600_000).toISOString() });
    const d2 = (await mgr.get('/crm/dashboard')).body.data;
    expect(d2.openOpportunities).toEqual({ count: 1, value: '12345.67', weightedValue: '2469.13' });
    expect([d2.myOpenTasks, d2.myOverdueTasks]).toEqual([1, 1]);
    // scoped for a representative
    const r = (await rep2.get('/crm/dashboard')).body.data;
    expect(r.openOpportunities.count).toBe(0);
    expect(r.leadsByStatus).toEqual({});
    expect(r.openTickets).toBe(await owner.crmTicket.count({ where: { companyId: h.A, status: { notIn: ['resolved', 'closed'] }, OR: [{ assigneeId: ids.rep2 }, { createdBy: ids.rep2 }] } }));
    expect((await (await h.as('outsider')).get('/crm/dashboard')).body.data.activeCustomers).toBe(0);
  });

  it('keeps the audit chain valid and publishes events for every important change', async () => {
    const v = await h.app.get(AuditService).verifyChain(h.A);
    expect(v.ok).toBe(true);
    expect(v.checked).toBeGreaterThan(60);
    const logs = await owner.auditLog.findMany({ where: { companyId: h.A, module: 'crm' }, select: { action: true } });
    expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(['create_campaign', 'add_campaign_members', 'create_ticket', 'set_ticket_status', 'comment_ticket', 'convert_lead']));
    expect(await owner.outboxEvent.count({ where: { companyId: h.A, type: 'lead.converted' } })).toBe(1);
    expect(await owner.outboxEvent.count({ where: { companyId: h.A, type: 'customer.created' } })).toBeGreaterThanOrEqual(4);
  });
});
