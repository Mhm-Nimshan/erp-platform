import request from 'supertest';
import { PrismaService } from '../src/database/prisma.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { CustomersService } from '../src/modules/crm/customers.service';
import { Client, crmHarness } from './crm-harness';

jest.setTimeout(60_000);

const h = crmHarness('crmc');
const { owner, ids } = h;
let n = 0;
const uniq = () => `${Date.now().toString(36)}${++n}`;

let admin: Client;
let mgr: Client;
let rep1: Client;

beforeAll(async () => {
  await h.init();
  await h.mkUser('admin', 'Company Admin');
  await h.mkUser('mgr', 'Sales Manager');
  await h.mkUser('rep1', 'Sales Representative');
  await h.mkUser('cashier', 'Cashier');
  await h.mkUser('emp', 'Employee');
  await h.mkUser('outsider', 'Company Admin', { company: h.B });
  await h.boot();
  admin = await h.as('admin');
  mgr = await h.as('mgr');
  rep1 = await h.as('rep1');
  ids.catVip = (await admin.post('/crm/customer-categories', { code: 'VIP', name: 'VIP' })).body.data.id;
  expect((await admin.post('/crm/pipelines', { name: 'Sales', stages: [{ name: 'Prospecting', probability: 10 }, { name: 'Won soon', probability: 80 }] })).status).toBe(201);
});

afterAll(() => h.close());

const custBody = (over: Record<string, unknown> = {}) => ({ type: 'business', name: `Customer ${uniq()}`, ...over });
const addr = (type: string) => ({ type, line1: '12 Galle Road', city: 'Colombo', district: 'Colombo', postalCode: '00300' });

describe('customers', () => {
  it('creates a customer with code, money as decimal strings, addresses and exactly one primary contact', async () => {
    const reg = `BR-${uniq()}`;
    const res = await rep1.post('/crm/customers', custBody({
      legalName: 'Legal Name (Pvt) Ltd', categoryId: ids.catVip, email: 'Accounts@Customer.TEST', phone: '+94 11 234 5678', registrationNo: reg, taxId: 'TAX-12345',
      creditLimit: '1250000.5', paymentTermsDays: 45, currency: 'LKR', addresses: [addr('billing'), addr('shipping')],
      contacts: [{ name: 'First Contact', email: 'First@Customer.test' }, { name: 'Second Contact', isPrimary: true }, { name: 'Third Contact' }],
    }));
    expect(res.status).toBe(201);
    const c = res.body.data;
    expect(c.customerCode).toMatch(/^CUS-\d{5}$/);
    expect(c).toMatchObject({
      status: 'active', email: 'accounts@customer.test', creditLimit: '1250000.50', paymentTermsDays: 45, registrationNo: reg, taxId: 'TAX-12345', currency: 'LKR', version: 1,
      ownerId: ids.rep1, category: { code: 'VIP' },
    });
    expect(c.addresses.map((a: { type: string }) => a.type).sort()).toEqual(['billing', 'shipping']);
    expect(c.contacts).toHaveLength(3);
    expect(c.contacts.filter((k: { isPrimary: boolean }) => k.isPrimary).map((k: { name: string }) => k.name)).toEqual(['Second Contact']);
    ids.cust1 = c.id;
    ids.cust1reg = reg;
    const ev = await owner.outboxEvent.findFirst({ where: { companyId: h.A, type: 'customer.created', payload: { path: '$.customerId', equals: c.id } } });
    expect(ev).not.toBeNull();
    // the first contact is primary when nothing says otherwise
    const plain = await rep1.post('/crm/customers', custBody({ contacts: [{ name: 'Only' }, { name: 'Other' }] }));
    expect(plain.body.data.contacts.find((k: { isPrimary: boolean }) => k.isPrimary).name).toBe('Only');
  });

  it('validates input', async () => {
    const bad = async (over: Record<string, unknown>, field: string, status = 400) => {
      const r = await rep1.post('/crm/customers', custBody(over));
      expect([field, r.status]).toEqual([field, status]);
    };
    await bad({ type: 'company' }, 'type');
    await bad({ creditLimit: '12.345' }, 'creditLimit');
    await bad({ creditLimit: '-1' }, 'creditLimit');
    await bad({ creditLimit: 5000 }, 'creditLimit'); // money is a string, never a JS number
    await bad({ paymentTermsDays: -1 }, 'paymentTermsDays');
    await bad({ paymentTermsDays: 100000 }, 'paymentTermsDays');
    await bad({ currency: 'lkr' }, 'currency');
    await bad({ email: 'nope' }, 'email');
    await bad({ addresses: [addr('billing'), addr('billing')] }, 'addresses');
    await bad({ contacts: [{ name: 'A', isPrimary: true }, { name: 'B', isPrimary: true }] }, 'contacts');
    await bad({ categoryId: '019a0000-0000-7000-8000-000000000000' }, 'category', 422);
    await bad({ branchId: ids.brB }, 'branch', 422);
    await bad({ ownerId: ids.outsider }, 'owner', 422);
    expect((await (await h.as('emp')).post('/crm/customers', custBody())).status).toBe(403);
    expect((await (await h.as('cashier')).post('/crm/customers', custBody())).status).toBe(201); // cashiers may create customers
  });

  it('keeps business registration numbers unique per company (case-insensitive), even under a race', async () => {
    const dup = await rep1.post('/crm/customers', custBody({ registrationNo: ids.cust1reg!.toLowerCase() }));
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE_REGISTRATION_NO');
    const reg = `RACE-${uniq()}`;
    const rs = await Promise.all([0, 1, 2, 3].map(() => rep1.post('/crm/customers', custBody({ registrationNo: reg }))));
    expect(rs.map((r) => r.status).sort()).toEqual([201, 409, 409, 409]);
    expect(await owner.crmCustomer.count({ where: { companyId: h.A, registrationNo: reg } })).toBe(1);
    // the same number is fine in another company
    expect((await (await h.as('outsider')).post('/crm/customers', custBody({ registrationNo: ids.cust1reg }))).status).toBe(201);
    // and a customer cannot take another one's number on update
    const other = (await rep1.post('/crm/customers', custBody())).body.data;
    expect((await admin.patch(`/crm/customers/${other.id}`, { version: 1, registrationNo: ids.cust1reg })).body.error.code).toBe('DUPLICATE_REGISTRATION_NO');
  });

  it('updates with optimistic locking and audits the change', async () => {
    const c = (await rep1.post('/crm/customers', custBody())).body.data;
    expect((await rep1.patch(`/crm/customers/${c.id}`, { version: 1, name: 'Renamed' })).status).toBe(403); // reps may create but not update
    const ok = await mgr.patch(`/crm/customers/${c.id}`, { version: 1, name: 'Renamed', creditLimit: '500000.00', paymentTermsDays: 60, taxId: null });
    expect(ok.body.data).toMatchObject({ name: 'Renamed', creditLimit: '500000.00', paymentTermsDays: 60, version: 2 });
    expect((await mgr.patch(`/crm/customers/${c.id}`, { version: 1, name: 'Stale' })).body.error.code).toBe('VERSION_MISMATCH');
    const both = await Promise.all([mgr.patch(`/crm/customers/${c.id}`, { version: 2, notes: 'a' }), admin.patch(`/crm/customers/${c.id}`, { version: 2, notes: 'b' })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const logs = (await admin.get('/audit-logs?module=crm&limit=100')).body.data as { action: string; entityId: string }[];
    expect(logs.some((l) => l.action === 'update_customer' && l.entityId === c.id)).toBe(true);
    const st = await mgr.post(`/crm/customers/${c.id}/status`, { version: 3, status: 'blocked' });
    expect(st.body.data.status).toBe('blocked');
    expect((await mgr.post(`/crm/customers/${c.id}/status`, { version: 4, status: 'archived' })).status).toBe(400); // archiving has its own endpoint
  });

  it('manages contacts: exactly one primary at all times', async () => {
    const c = (await rep1.post('/crm/customers', custBody())).body.data;
    expect(c.contacts).toEqual([]);
    const a = (await mgr.post(`/crm/customers/${c.id}/contacts`, { name: 'Alpha', email: 'alpha@c.test' })).body.data;
    expect(a.contacts[0].isPrimary).toBe(true); // the first contact becomes primary
    const b = (await mgr.post(`/crm/customers/${c.id}/contacts`, { name: 'Beta' })).body.data;
    expect(b.contacts.filter((k: { isPrimary: boolean }) => k.isPrimary).map((k: { name: string }) => k.name)).toEqual(['Alpha']);
    const gamma = (await mgr.post(`/crm/customers/${c.id}/contacts`, { name: 'Gamma', isPrimary: true })).body.data;
    expect(gamma.contacts.filter((k: { isPrimary: boolean }) => k.isPrimary).map((k: { name: string }) => k.name)).toEqual(['Gamma']);
    const alpha = gamma.contacts.find((k: { name: string }) => k.name === 'Alpha');
    const beta = gamma.contacts.find((k: { name: string }) => k.name === 'Beta');
    const gammaId = gamma.contacts.find((k: { name: string }) => k.name === 'Gamma').id;
    expect((await mgr.del(`/crm/customers/${c.id}/contacts/${gammaId}`)).body.error.code).toBe('PRIMARY_CONTACT_REQUIRED');
    const upd = await mgr.patch(`/crm/customers/${c.id}/contacts/${alpha.id}`, { jobTitle: 'CFO', phone: '0112345678' });
    expect(upd.body.data.contacts.find((k: { name: string }) => k.name === 'Alpha')).toMatchObject({ jobTitle: 'CFO', phone: '0112345678' });
    // simultaneous "make primary" requests never leave two primaries
    await Promise.all([
      mgr.post(`/crm/customers/${c.id}/contacts/${alpha.id}/primary`), mgr.post(`/crm/customers/${c.id}/contacts/${beta.id}/primary`), mgr.post(`/crm/customers/${c.id}/contacts/${gammaId}/primary`),
    ]);
    expect(await owner.crmCustomerContact.count({ where: { customerId: c.id, isPrimary: true } })).toBe(1);
    await expect(owner.crmCustomerContact.updateMany({ where: { customerId: c.id }, data: { isPrimary: true } })).rejects.toThrow(); // the database refuses a second primary
    const spare = await owner.crmCustomerContact.findFirstOrThrow({ where: { customerId: c.id, isPrimary: false } });
    expect((await mgr.del(`/crm/customers/${c.id}/contacts/${spare.id}`)).status).toBe(200);
    expect((await mgr.del(`/crm/customers/${c.id}/contacts/019a0000-0000-7000-8000-000000000000`)).status).toBe(404);
  });

  it('manages billing and shipping addresses', async () => {
    const c = (await rep1.post('/crm/customers', custBody())).body.data;
    const set = await mgr.put(`/crm/customers/${c.id}/addresses`, addr('billing'));
    expect(set.body.data.addresses).toHaveLength(1);
    const changed = await mgr.put(`/crm/customers/${c.id}/addresses`, { ...addr('billing'), city: 'Kandy' });
    expect(changed.body.data.addresses).toEqual([expect.objectContaining({ type: 'billing', city: 'Kandy' })]);
    expect((await mgr.put(`/crm/customers/${c.id}/addresses`, { ...addr('mailing') })).status).toBe(400);
    expect((await mgr.del(`/crm/customers/${c.id}/addresses/shipping`)).status).toBe(404);
    expect((await mgr.del(`/crm/customers/${c.id}/addresses/billing`)).body.data.addresses).toEqual([]);
    expect((await mgr.del(`/crm/customers/${c.id}/addresses/other`)).status).toBe(400);
  });

  it('archives instead of deleting, hides archived customers and blocks edits until restored', async () => {
    const c = (await rep1.post('/crm/customers', custBody())).body.data;
    expect((await rep1.post(`/crm/customers/${c.id}/archive`, { version: 1 })).status).toBe(403);
    const opp = await rep1.post('/crm/opportunities', { name: 'Blocks archiving', customerId: c.id, value: '100.00' });
    expect(opp.status).toBe(201);
    expect((await mgr.post(`/crm/customers/${c.id}/archive`, { version: 1 })).body.error.code).toBe('CUSTOMER_HAS_OPEN_ITEMS');
    await rep1.post(`/crm/opportunities/${opp.body.data.id}/lose`, { version: 1, reason: 'Cancelled' });
    const arch = await mgr.post(`/crm/customers/${c.id}/archive`, { version: 1 });
    expect(arch.body.data).toMatchObject({ status: 'archived', version: 2 });
    expect(arch.body.data.archivedAt).not.toBeNull();
    expect((await mgr.get(`/crm/customers?q=${encodeURIComponent(c.name)}`)).body.data).toEqual([]);
    expect((await mgr.get(`/crm/customers?q=${encodeURIComponent(c.name)}&includeArchived=true`)).body.data).toHaveLength(1);
    expect((await mgr.get('/crm/customers?status=archived&pageSize=100')).body.data.map((x: { id: string }) => x.id)).toContain(c.id);
    expect((await mgr.patch(`/crm/customers/${c.id}`, { version: 2, name: 'x' })).body.error.code).toBe('CUSTOMER_ARCHIVED');
    expect((await mgr.post(`/crm/customers/${c.id}/contacts`, { name: 'x' })).body.error.code).toBe('CUSTOMER_ARCHIVED');
    expect((await rep1.post('/crm/opportunities', { name: 'No', customerId: c.id, value: '1.00' })).body.error.code).toBe('CUSTOMER_NOT_ACTIVE');
    expect((await mgr.post(`/crm/customers/${c.id}/archive`, { version: 2 })).body.error.code).toBe('CUSTOMER_ARCHIVED');
    const back = await mgr.post(`/crm/customers/${c.id}/restore`, { version: 2 });
    expect(back.body.data).toMatchObject({ status: 'active', archivedAt: null });
    expect((await mgr.post(`/crm/customers/${c.id}/restore`, { version: 3 })).body.error.code).toBe('CUSTOMER_NOT_ARCHIVED');
    expect((await mgr.del(`/crm/customers/${c.id}`)).status).toBe(404); // there is no delete route
  });

  it('lists with search, filters and server-side paging, and isolates companies', async () => {
    const marker = `Zq${uniq()}`;
    for (let i = 0; i < 3; i++) await rep1.post('/crm/customers', custBody({ name: `${marker} Trading ${i}`, type: i === 0 ? 'individual' : 'business' }));
    const page = await mgr.get(`/crm/customers?q=${marker}&pageSize=2&sort=name`);
    expect(page.body.meta).toMatchObject({ total: 3, pageSize: 2, totalPages: 2 });
    expect(page.body.data.map((x: { name: string }) => x.name)).toEqual([`${marker} Trading 0`, `${marker} Trading 1`]);
    expect((await mgr.get(`/crm/customers?q=${marker}&type=individual`)).body.meta.total).toBe(1);
    expect((await mgr.get('/crm/customers?sort=creditLimit')).status).toBe(400);
    const outsider = await h.as('outsider');
    expect((await outsider.get(`/crm/customers?q=${marker}`)).body.meta.total).toBe(0);
    expect((await outsider.get(`/crm/customers/${ids.cust1}`)).status).toBe(404);
    expect((await outsider.patch(`/crm/customers/${ids.cust1}`, { version: 1, name: 'x' })).status).toBe(404);
    expect((await outsider.post('/crm/tickets', { customerId: ids.cust1, subject: 'x', priority: 'low' })).status).toBe(404);
  });

  it('exposes a stable service contract for Sales and POS', async () => {
    const svc = h.app.get(CustomersService);
    const prisma = h.app.get(PrismaService);
    const live = (await rep1.post('/crm/customers', custBody({ name: `Contract ${uniq()}`, creditLimit: '99.00', taxId: 'T-9' }))).body.data;
    const quiet = (await rep1.post('/crm/customers', custBody())).body.data;
    await mgr.post(`/crm/customers/${quiet.id}/status`, { version: 1, status: 'inactive' });
    await prisma.withTenant({ companyId: h.A }, async (tx) => {
      expect(await svc.findById(tx, h.A, live.id)).toMatchObject({ id: live.id, customerCode: live.customerCode, status: 'active', creditLimit: '99.00', taxId: 'T-9' });
      expect(await svc.findById(tx, h.A, 'not-a-uuid')).toBeNull();
      expect(await svc.findById(tx, h.A, '019a0000-0000-7000-8000-000000000000')).toBeNull();
      expect((await svc.search(tx, h.A, live.name)).map((c) => c.id)).toContain(live.id);
      expect((await svc.search(tx, h.A, quiet.name)).map((c) => c.id)).not.toContain(quiet.id); // inactive customers are not offered by default
      expect((await svc.search(tx, h.A, quiet.name, { includeInactive: true })).map((c) => c.id)).toContain(quiet.id);
      expect((await svc.search(tx, h.A, '', { limit: 3 })).length).toBeLessThanOrEqual(3);
      expect((await svc.assertActive(tx, h.A, live.id)).customerCode).toBe(live.customerCode);
      await expect(svc.assertActive(tx, h.A, quiet.id)).rejects.toMatchObject({ response: { code: 'CUSTOMER_NOT_ACTIVE' } });
      await expect(svc.assertActive(tx, h.A, '019a0000-0000-7000-8000-000000000000')).rejects.toThrow(/not found/);
    });
    await prisma.withTenant({ companyId: h.B }, async (tx) => {
      expect(await svc.findById(tx, h.B, live.id)).toBeNull(); // another company's customer is invisible
      await expect(svc.assertActive(tx, h.B, live.id)).rejects.toThrow(/not found/);
    });
  });

  it('attaches documents through the customer policy', async () => {
    const PDF = Buffer.from('%PDF-1.4\n%customer contract\n');
    const up = await mgr.upload(PDF, 'contract.pdf', { ownerType: 'customer', ownerId: ids.cust1! });
    expect(up.status).toBe(201);
    expect((await mgr.upload(PDF, 'ghost.pdf', { ownerType: 'customer', ownerId: '019a0000-0000-7000-8000-000000000000' })).status).toBe(404); // must be a real customer
    expect((await (await h.as('outsider')).upload(PDF, 'x.pdf', { ownerType: 'customer', ownerId: ids.cust1! })).status).toBe(404);
    expect((await rep1.upload(PDF, 'x.pdf', { ownerType: 'customer', ownerId: ids.cust1! })).status).toBe(403); // viewing is allowed, uploading needs crm.customers.update
    expect((await rep1.get(`/documents?ownerType=customer&ownerId=${ids.cust1}`)).body.data).toHaveLength(1);
    expect((await (await h.as('emp')).get(`/documents?ownerType=customer&ownerId=${ids.cust1}`)).status).toBe(403);
    expect((await rep1.del(`/documents/${up.body.data.id}`)).status).toBe(403);
    expect((await mgr.del(`/documents/${up.body.data.id}`)).status).toBe(200);
  });
});

describe('permissions and integrity', () => {
  it('maps every role to the right CRM access', async () => {
    const emp = await h.as('emp');
    const cashier = await h.as('cashier');
    for (const path of ['/crm/leads', '/crm/opportunities', '/crm/tickets', '/crm/campaigns', '/crm/activities', '/crm/dashboard', '/crm/pipelines', '/crm/lead-sources']) {
      expect([path, (await emp.get(path)).status]).toEqual([path, 403]);
      expect([path, (await request(h.app.getHttpServer()).get(`/api/v1${path}`)).status]).toEqual([path, 401]);
    }
    expect((await cashier.get('/crm/customers')).status).toBe(200);
    expect((await cashier.get('/crm/leads')).status).toBe(403);
    expect((await rep1.get('/crm/dashboard')).status).toBe(200);
    expect((await rep1.get('/crm/campaigns')).status).toBe(200);
    expect((await rep1.post('/crm/campaigns', { name: 'x', channel: 'email' })).status).toBe(403);
    expect((await mgr.get('/crm/dashboard')).status).toBe(200);
  });

  it('keeps the tamper-evident audit chain valid after all customer activity', async () => {
    const v = await h.app.get(AuditService).verifyChain(h.A);
    expect(v.ok).toBe(true);
    expect(v.checked).toBeGreaterThan(30);
    const logs = (await admin.get('/audit-logs?module=crm&limit=100')).body.data as { action: string }[];
    expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(['create_customer', 'archive_customer', 'create_pipeline', 'create_opportunity']));
  });

  it('enforces row level security even with the application role', async () => {
    const prisma = h.app.get(PrismaService);
    // (PostgreSQL also hid every row from a connection with no tenant context; MySQL cannot, so only scoped access is asserted.)
    expect(await prisma.withTenant({ companyId: h.A }, (tx) => tx.crmCustomer.count())).toBeGreaterThan(5);
    await expect(prisma.withTenant({ companyId: h.B }, (tx) => tx.crmLead.create({ data: { companyId: h.A, leadNo: 'LD-HACK', firstName: 'x', lastName: 'y', nameKey: 'x y|' } }))).rejects.toThrow();
  });

  it('rejects impossible rows at the database level', async () => {
    const lead = (await rep1.post('/crm/leads', { firstName: 'Db', lastName: `Check${uniq()}` })).body.data;
    await expect(owner.crmLead.update({ where: { id: lead.id }, data: { status: 'bogus' } })).rejects.toThrow();
    await expect(owner.crmLead.update({ where: { id: lead.id }, data: { status: 'converted' } })).rejects.toThrow(); // converted needs a customer
    const cust = await owner.crmCustomer.findFirstOrThrow({ where: { companyId: h.A } });
    await expect(owner.crmCustomer.update({ where: { id: cust.id }, data: { creditLimit: '-1' } })).rejects.toThrow();
    await expect(owner.crmCustomer.update({ where: { id: cust.id }, data: { status: 'archived' } })).rejects.toThrow(); // archived needs archived_at
  });
});
