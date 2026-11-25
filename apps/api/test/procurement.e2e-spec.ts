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
const email = (n: string) => `${n}@procurement.invalid`;

let app: INestApplication;
let A: string;
let B: string;
let roles: Map<string, string>;
const ids: Record<string, string> = {};

async function cleanup() {
  const users = await owner.user.findMany({ where: { email: { endsWith: '@procurement.invalid' } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const cids = (await owner.company.findMany({ where: { name: { startsWith: 'ProTest' } }, select: { id: true } })).map(
    (c) => c.id,
  );
  const where = { companyId: { in: cids } };

  await owner.document.deleteMany({ where });
  await owner.outboxEvent.deleteMany({ where });
  await owner.notificationDelivery.deleteMany({ where });
  await owner.notification.deleteMany({ where });
  await owner.setting.deleteMany({ where });

  // Procurement tables (children before parents)
  await owner.purchaseReturnLine.deleteMany({ where });
  await owner.purchaseReturn.deleteMany({ where });
  await owner.supplierInvoiceLine.deleteMany({ where });
  await owner.supplierInvoice.deleteMany({ where });
  await owner.goodsReceivedNoteLine.deleteMany({ where });
  await owner.goodsReceivedNote.deleteMany({ where });
  await owner.purchaseOrderLine.deleteMany({ where });
  await owner.purchaseOrder.deleteMany({ where });
  await owner.supplierQuotation.deleteMany({ where });
  await owner.rfq.deleteMany({ where });
  await owner.purchaseRequisitionLine.deleteMany({ where });
  await owner.purchaseRequisition.deleteMany({ where });
  await owner.supplierContact.deleteMany({ where });
  await owner.supplier.deleteMany({ where });

  // Inventory fixtures created by this test
  await owner.stockReservation.deleteMany({ where });
  await owner.stockLedger.deleteMany({ where });
  await owner.stockBalance.deleteMany({ where });
  await owner.warehouseLocation.deleteMany({ where });
  await owner.warehouse.deleteMany({ where });
  await owner.barcode.deleteMany({ where });
  await owner.productVariant.deleteMany({ where });
  await owner.product.deleteMany({ where });
  await owner.unit.deleteMany({ where });
  await owner.productCategory.deleteMany({ where });

  await owner.workflowInstance.deleteMany({ where });
  await owner.workflowDefinition.deleteMany({ where });
  await owner.numberSequence.deleteMany({ where });
  await owner.numberSequenceConfig.deleteMany({ where });
  await owner.userSession.deleteMany({ where: { userId: { in: uids } } });
  await owner.userRoleAssignment.deleteMany({ where: { OR: [{ userId: { in: uids } }, { companyId: { in: cids } }] } });
  await owner.user.deleteMany({ where: { id: { in: uids } } });
  await owner.branch.deleteMany({ where });
  await owner.company.deleteMany({ where: { id: { in: cids } } });
}

async function mkUser(name: string, role: string, opts: { company?: string; branchId?: string } = {}) {
  const u = await owner.user.create({
    data: { email: email(name), fullName: name, passwordHash: await passwords.hash(PASSWORD) },
  });
  await owner.userRoleAssignment.create({
    data: { userId: u.id, roleId: roles.get(role)!, companyId: opts.company ?? A, branchId: opts.branchId ?? null },
  });
  ids[name] = u.id;
  return u.id;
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

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

beforeAll(async () => {
  for (let attempt = 1; ; attempt++) {
    try {
      await owner.$queryRaw`SELECT 1`;
      break;
    } catch (e) {
      if (attempt >= 8) throw e;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
  await cleanup();
  roles = await seedPermissionsAndRoles(owner);
  A = (await owner.company.create({ data: { name: 'ProTest A', timezone: 'Asia/Colombo' } })).id;
  B = (await owner.company.create({ data: { name: 'ProTest B', timezone: 'Asia/Colombo' } })).id;
  ids.br1 = (await owner.branch.create({ data: { companyId: A, code: 'PBR1', name: 'Colombo HQ' } })).id;
  ids.br2 = (await owner.branch.create({ data: { companyId: A, code: 'PBR2', name: 'Galle Branch' } })).id;
  ids.brB = (await owner.branch.create({ data: { companyId: B, code: 'BHQ', name: 'B HQ' } })).id;

  await mkUser('admin', 'Company Admin');
  await mkUser('approver', 'Company Admin');
  await mkUser('buyer', 'Procurement Manager');
  await mkUser('br1buyer', 'Procurement Manager', { branchId: ids.br1 });
  await mkUser('warehouse', 'Warehouse Officer'); // has procurement.grn.manage only
  await mkUser('employee', 'Employee'); // no procurement permissions
  await mkUser('outsider', 'Company Admin', { company: B });

  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  configureApp(app, ['http://localhost:3000']);
  await app.init();

  // Seed inventory master data via real HTTP endpoints (unit, product + 2 variants, 2 warehouses)
  const admin = await as('admin');
  const uRes = await admin.post('/inventory/units', { code: 'EA', name: 'Each', decimals: 0 });
  expect(uRes.status).toBe(201);
  ids.unitEa = uRes.body.data.id;

  const p1 = await admin.post('/inventory/products', {
    code: 'PRO-ITEM-1',
    name: 'Industrial Pump',
    unitId: ids.unitEa,
    costPrice: '100.0000',
    sellingPrice: '160.0000',
  });
  expect(p1.status).toBe(201);
  ids.prod1 = p1.body.data.id;
  ids.var1 = p1.body.data.variants[0].id;

  const p2 = await admin.post('/inventory/products', {
    code: 'PRO-ITEM-2',
    name: 'Copper Valve',
    unitId: ids.unitEa,
    costPrice: '25.0000',
    sellingPrice: '45.0000',
  });
  expect(p2.status).toBe(201);
  ids.var2 = p2.body.data.variants[0].id;

  const wh1 = await admin.post('/inventory/warehouses', {
    code: 'WH-BR1',
    name: 'Colombo Warehouse',
    branchId: ids.br1,
  });
  expect(wh1.status).toBe(201);
  ids.wh1 = wh1.body.data.id;

  const wh2 = await admin.post('/inventory/warehouses', {
    code: 'WH-BR2',
    name: 'Galle Warehouse',
    branchId: ids.br2,
  });
  expect(wh2.status).toBe(201);
  ids.wh2 = wh2.body.data.id;
});

afterAll(async () => {
  await cleanup();
  await app.close();
  await owner.$disconnect();
});

describe('Procurement Module (e2e)', () => {
  // ------------------------------------------------------------------ 1. Permissions & Suppliers
  describe('Suppliers, contacts, documents & permissions', () => {
    it('enforces authentication and permissions across procurement routes', async () => {
      const unauth = await request(app.getHttpServer()).get('/api/v1/procurement/suppliers');
      expect(unauth.status).toBe(401);

      const emp = await as('employee');
      expect((await emp.get('/procurement/suppliers')).status).toBe(403);
      expect((await emp.post('/procurement/suppliers', { name: 'Blocked', currency: 'USD' })).status).toBe(403);

      const wh = await as('warehouse');
      expect((await wh.post('/procurement/suppliers', { name: 'Blocked', currency: 'USD' })).status).toBe(403);
      expect((await wh.post('/procurement/purchase-orders', { warehouseId: ids.wh1 })).status).toBe(403);
    });

    it('creates suppliers with SUP- numbers, manages single primary contact, optimistic locking, documents, and soft delete', async () => {
      const buyer = await as('buyer');

      const s1 = await buyer.post('/procurement/suppliers', {
        name: 'Acme Components Ltd',
        category: 'Hardware',
        taxId: 'TAX-ACME-01',
        email: 'sales@acme.invalid',
        paymentTermDays: 30,
        currency: 'USD',
        contacts: [
          { name: 'Alice Primary', role: 'Account Manager', email: 'alice@acme.invalid', isPrimary: true },
          { name: 'Bob Secondary', role: 'Logistics', isPrimary: true }, // normalized so only 1 primary
        ],
      });
      expect(s1.status).toBe(201);
      expect(s1.body.data.supplierNo).toMatch(/^SUP-\d{5}$/);
      expect(s1.body.data.contacts.filter((c: { isPrimary: boolean }) => c.isPrimary)).toHaveLength(1);
      ids.sup1 = s1.body.data.id;

      // Second supplier for RFQ comparison
      const s2 = await buyer.post('/procurement/suppliers', {
        name: 'Beta Industrial Supply',
        category: 'Hardware',
        currency: 'USD',
        paymentTermDays: 45,
      });
      expect(s2.status).toBe(201);
      ids.sup2 = s2.body.data.id;

      // Third supplier to test soft delete
      const s3 = await buyer.post('/procurement/suppliers', {
        name: 'Temporary Vendor',
        currency: 'USD',
      });
      expect(s3.status).toBe(201);
      ids.supTemp = s3.body.data.id;

      // Add a new primary contact -> demotes previous primary
      const cAdd = await buyer.post(`/procurement/suppliers/${ids.sup1}/contacts`, {
        name: 'Carol Director',
        role: 'Director',
        isPrimary: true,
      });
      expect(cAdd.status).toBe(201);
      ids.contactCarol = cAdd.body.data.id;

      const s1Get = await buyer.get(`/procurement/suppliers/${ids.sup1}`);
      expect(s1Get.status).toBe(200);
      const primaries = s1Get.body.data.contacts.filter((c: { isPrimary: boolean }) => c.isPrimary);
      expect(primaries).toHaveLength(1);
      expect(primaries[0].id).toBe(ids.contactCarol);

      // Optimistic locking on update
      const upd = await buyer.patch(`/procurement/suppliers/${ids.sup1}`, {
        version: 1,
        name: 'Acme Components International',
      });
      expect(upd.status).toBe(200);
      expect(upd.body.data.version).toBe(2);

      const stale = await buyer.patch(`/procurement/suppliers/${ids.sup1}`, {
        version: 1,
        name: 'Stale Update',
      });
      expect(stale.status).toBe(409);
      expect(stale.body.error.code).toBe('VERSION_MISMATCH');

      // Document policy for 'supplier'
      const upload = await buyer.upload(Buffer.from('%PDF-1.4 tax cert'), 'tax-cert.pdf', {
        ownerType: 'supplier',
        ownerId: ids.sup1!,
      });
      expect(upload.status).toBe(201);

      const docs = await buyer.get(`/documents?ownerType=supplier&ownerId=${ids.sup1}`);
      expect(docs.status).toBe(200);
      expect(docs.body.data.length).toBe(1);

      // Unknown sort rejected with 400
      const badSort = await buyer.get('/procurement/suppliers?sort=nonExistentField');
      expect(badSort.status).toBe(400);

      // Soft delete supplier with no open POs
      const del = await buyer.del(`/procurement/suppliers/${ids.supTemp}`);
      expect(del.status).toBe(200);
      expect((await buyer.get(`/procurement/suppliers/${ids.supTemp}`)).status).toBe(404);
    });
  });

  // ------------------------------------------------------------------ 2. Requisitions & Workflow Approval (I12)
  describe('Purchase Requisitions & workflow approval (Integration I12)', () => {
    it('submits requisition into workflow engine and approves via workflow inbox', async () => {
      const admin = await as('admin');
      const buyer = await as('buyer');
      const approver = await as('approver');

      // Configure workflow for purchase_requisition
      const wfDef = await admin.post('/workflows/definitions', {
        entityType: 'purchase_requisition',
        name: 'Requisition Approval',
        steps: [{ name: 'Manager Approval', approverType: 'user', approverId: ids.approver }],
      });
      expect(wfDef.status).toBe(201);

      // Create requisition
      const pr = await buyer.post('/procurement/requisitions', {
        branchId: ids.br1,
        neededBy: addDaysIso(14),
        justification: 'Q3 Pump restock',
        lines: [
          { variantId: ids.var1, description: 'Industrial Pump', qty: '10', estimatedUnitCost: '100.0000' },
          { variantId: ids.var2, description: 'Copper Valve', qty: '20', estimatedUnitCost: '25.0000' },
        ],
      });
      expect(pr.status).toBe(201);
      expect(pr.body.data.reqNo).toMatch(/^PR-/);
      expect(pr.body.data.estimatedTotal).toBe('1500.0000');
      ids.pr1 = pr.body.data.id;

      // Direct approve blocked while active workflow exists
      const directBlocked = await admin.post(`/procurement/requisitions/${ids.pr1}/approve`, {});
      expect(directBlocked.status).toBe(409);
      expect(directBlocked.body.error.code).toBe('WORKFLOW_REQUIRED');

      // Submit into workflow
      const sub = await buyer.post(`/procurement/requisitions/${ids.pr1}/submit`, { version: 1 });
      expect(sub.status).toBe(200);
      expect(sub.body.data.status).toBe('pending_approval');
      expect(sub.body.data.workflowInstanceId).toBeTruthy();
      const wfInstId = sub.body.data.workflowInstanceId as string;

      // Approve in workflow inbox
      const act = await approver.post(`/workflows/instances/${wfInstId}/act`, {
        decision: 'approve',
        comment: 'Budget approved',
      });
      expect(act.status).toBe(200);

      const prAfter = await buyer.get(`/procurement/requisitions/${ids.pr1}`);
      expect(prAfter.status).toBe(200);
      expect(prAfter.body.data.status).toBe('approved');
    });
  });

  // ------------------------------------------------------------------ 3. RFQs, Quotations, Comparison & Award
  describe('RFQ, Supplier Quotations, Comparison & Award', () => {
    it('creates RFQ from approved requisition, records quotations, ranks comparison, and awards winner', async () => {
      const buyer = await as('buyer');

      const rfq = await buyer.post('/procurement/rfqs', {
        requisitionId: ids.pr1,
        title: 'Pumps & Valves Q3 Tender',
        dueDate: addDaysIso(7),
      });
      expect(rfq.status).toBe(201);
      expect(rfq.body.data.rfqNo).toMatch(/^RFQ-/);
      expect(rfq.body.data.items).toHaveLength(2);
      ids.rfq1 = rfq.body.data.id;

      // Quote 1: Acme -> $1,500 total, 7 days lead time
      const q1 = await buyer.post(`/procurement/rfqs/${ids.rfq1}/quotations`, {
        supplierId: ids.sup1,
        quoteRef: 'ACME-Q-01',
        currency: 'USD',
        leadTimeDays: 7,
        validUntil: addDaysIso(30),
        lines: [
          { variantId: ids.var1, description: 'Industrial Pump', qty: '10', unitCost: '100.0000' },
          { variantId: ids.var2, description: 'Copper Valve', qty: '20', unitCost: '25.0000' },
        ],
      });
      expect(q1.status).toBe(201);
      expect(q1.body.data.totalAmount).toBe('1500.0000');
      ids.quote1 = q1.body.data.id;

      // Duplicate supplier quotation rejected
      const dupQ = await buyer.post(`/procurement/rfqs/${ids.rfq1}/quotations`, {
        supplierId: ids.sup1,
        currency: 'USD',
        lines: [{ variantId: ids.var1, qty: '10', unitCost: '95.0000' }],
      });
      expect(dupQ.status).toBe(409);
      expect(dupQ.body.error.code).toBe('DUPLICATE_QUOTATION');

      // Quote 2: Beta -> $1,650 total, 3 days lead time (faster delivery, higher price)
      const q2 = await buyer.post(`/procurement/rfqs/${ids.rfq1}/quotations`, {
        supplierId: ids.sup2,
        quoteRef: 'BETA-Q-99',
        currency: 'USD',
        leadTimeDays: 3,
        lines: [
          { variantId: ids.var1, description: 'Industrial Pump', qty: '10', unitCost: '115.0000' },
          { variantId: ids.var2, description: 'Copper Valve', qty: '20', unitCost: '25.0000' },
        ],
      });
      expect(q2.status).toBe(201);
      ids.quote2 = q2.body.data.id;

      // Compare quotations
      const cmp = await buyer.get(`/procurement/rfqs/${ids.rfq1}/compare`);
      expect(cmp.status).toBe(200);
      expect(cmp.body.data.count).toBe(2);
      expect(cmp.body.data.lowestTotalQuotationId).toBe(ids.quote1);
      expect(cmp.body.data.fastestDeliveryQuotationId).toBe(ids.quote2);
      expect(cmp.body.data.ranked[0].rank).toBe(1);
      expect(cmp.body.data.ranked[0].id).toBe(ids.quote1);
      expect(cmp.body.data.ranked[1].varianceFromLowestAmount).toBe('150.0000');
      expect(cmp.body.data.ranked[1].varianceFromLowestPercent).toBe('10.00');

      // Award winning quotation
      const award = await buyer.post(`/procurement/rfqs/${ids.rfq1}/award`, { quotationId: ids.quote1, version: 1 });
      expect(award.status).toBe(200);
      expect(award.body.data.status).toBe('awarded');
      const selected = award.body.data.quotations.find((q: { isSelected: boolean }) => q.isSelected);
      expect(selected.id).toBe(ids.quote1);
    });
  });

  // ------------------------------------------------------------------ 4. Purchase Orders & Revisions
  describe('Purchase Orders, revisions & approvals', () => {
    it('creates PO from awarded RFQ, revises before receipt, and approves', async () => {
      const buyer = await as('buyer');

      const poRes = await buyer.post('/procurement/purchase-orders', {
        warehouseId: ids.wh1,
        rfqId: ids.rfq1,
        orderDate: todayUtc(),
        expectedDate: addDaysIso(10),
        notes: 'Deliver to Colombo Dock B',
      });
      expect(poRes.status).toBe(201);
      expect(poRes.body.data.poNo).toMatch(/^PO-/);
      expect(poRes.body.data.supplierId).toBe(ids.sup1);
      expect(poRes.body.data.branchId).toBe(ids.br1);
      expect(poRes.body.data.revision).toBe(1);
      expect(poRes.body.data.totalAmount).toBe('1500.0000');
      ids.po1 = poRes.body.data.id;

      // Linked requisition transitioned to 'ordered'
      const prCheck = await buyer.get(`/procurement/requisitions/${ids.pr1}`);
      expect(prCheck.body.data.status).toBe('ordered');

      // Cannot soft-delete supplier while open PO exists
      const delBlocked = await buyer.del(`/procurement/suppliers/${ids.sup1}`);
      expect(delBlocked.status).toBe(409);
      expect(delBlocked.body.error.code).toBe('SUPPLIER_HAS_OPEN_POS');

      // Revise PO (increments revision 1 -> 2, adds 10% tax on line 1)
      const rev = await buyer.post(`/procurement/purchase-orders/${ids.po1}/revise`, {
        version: 1,
        reason: 'Updated quantity & tax',
        lines: [
          { variantId: ids.var1, description: 'Industrial Pump', qtyOrdered: '10', unitCost: '100.0000', taxRate: '10' },
          { variantId: ids.var2, description: 'Copper Valve', qtyOrdered: '20', unitCost: '25.0000', taxRate: '0' },
        ],
      });
      expect(rev.status).toBe(200);
      expect(rev.body.data.revision).toBe(2);
      expect(rev.body.data.subtotal).toBe('1500.0000');
      expect(rev.body.data.taxAmount).toBe('100.0000');
      expect(rev.body.data.totalAmount).toBe('1600.0000');
      ids.po1Line1 = rev.body.data.lines.find((l: { variantId: string }) => l.variantId === ids.var1).id;
      ids.po1Line2 = rev.body.data.lines.find((l: { variantId: string }) => l.variantId === ids.var2).id;

      // Direct approve (no PO workflow configured; buyer has procurement.po.approve)
      const appr = await buyer.post(`/procurement/purchase-orders/${ids.po1}/approve`, { version: rev.body.data.version });
      expect(appr.status).toBe(200);
      expect(appr.body.data.status).toBe('approved');
    });
  });

  // ------------------------------------------------------------------ 5. GRN & Inventory Integration (I13)
  describe('Goods Received Notes, Inventory StockLedger integration (I13) & Over-Receipt Race', () => {
    it('posts partial GRN atomically updating inventory balances, weighted-avg cost, PO status & grn.posted outbox', async () => {
      const wh = await as('warehouse');
      const buyer = await as('buyer');

      // Over-receipt blocked at creation
      const overCreate = await wh.post('/procurement/grns', {
        purchaseOrderId: ids.po1,
        lines: [{ purchaseOrderLineId: ids.po1Line1, qtyReceived: '11' }],
      });
      expect(overCreate.status).toBe(409);
      expect(overCreate.body.error.code).toBe('OVER_RECEIPT');

      // Create partial GRN: 4 pumps @ 100, 20 valves @ 25
      const grn1 = await wh.post('/procurement/grns', {
        purchaseOrderId: ids.po1,
        receivedDate: todayUtc(),
        notes: 'Partial shipment 1',
        lines: [
          { purchaseOrderLineId: ids.po1Line1, qtyReceived: '4', unitCost: '100.0000', batchNo: 'BATCH-A1' },
          { purchaseOrderLineId: ids.po1Line2, qtyReceived: '20', unitCost: '25.0000' },
        ],
      });
      expect(grn1.status).toBe(201);
      expect(grn1.body.data.grnNo).toMatch(/^GRN-/);
      expect(grn1.body.data.totalCost).toBe('900.0000');
      ids.grn1 = grn1.body.data.id;

      // Post GRN 1
      const posted1 = await wh.post(`/procurement/grns/${ids.grn1}/post`, { version: 1 });
      expect(posted1.status).toBe(200);
      expect(posted1.body.data.status).toBe('posted');
      expect(posted1.body.data.postedAt).toBeTruthy();

      // Verify PO status transitioned to partially_received & line qtyReceived updated
      const poAfter1 = await buyer.get(`/procurement/purchase-orders/${ids.po1}`);
      expect(poAfter1.body.data.status).toBe('partially_received');
      const l1 = poAfter1.body.data.lines.find((l: { id: string }) => l.id === ids.po1Line1);
      expect(l1.qtyReceived).toBe('4.0000');

      // Verify PO cannot be revised after goods receipt
      const revBlocked = await buyer.post(`/procurement/purchase-orders/${ids.po1}/revise`, {
        version: poAfter1.body.data.version,
        lines: [{ variantId: ids.var1, qtyOrdered: '10', unitCost: '100' }],
      });
      expect(revBlocked.status).toBe(409);

      // Verify real Inventory stock_balances & stock_ledger updated atomically!
      const bal1 = await owner.stockBalance.findFirst({
        where: { companyId: A, variantId: ids.var1, warehouseId: ids.wh1 },
      });
      expect(bal1).not.toBeNull();
      expect(bal1!.qtyOnHand.toFixed(4)).toBe('4.0000');
      expect(bal1!.avgCost.toFixed(4)).toBe('100.0000');

      const ledgerRows = await owner.stockLedger.findMany({
        where: { companyId: A, refType: 'grn', refId: ids.grn1 },
      });
      expect(ledgerRows).toHaveLength(2);

      // Verify grn.posted outbox event emitted
      const outboxEvents = await owner.outboxEvent.findMany({
        where: { companyId: A, type: 'grn.posted' },
      });
      expect(outboxEvents.length).toBeGreaterThanOrEqual(1);
      const evtPayload = outboxEvents[outboxEvents.length - 1]!.payload as Record<string, unknown>;
      expect(evtPayload.grnId).toBe(ids.grn1);
      expect(evtPayload.totalCost).toBe('900.0000');
    });

    it('serializes concurrent GRN postings under PO lock so over-receipt is impossible and transitions PO to received', async () => {
      const wh1 = await as('warehouse');
      const wh2 = await as('warehouse');
      const buyer = await as('buyer');

      // Create TWO draft GRNs each attempting to receive the remaining 6 pumps @ 120.0000
      const gA = await wh1.post('/procurement/grns', {
        purchaseOrderId: ids.po1,
        lines: [{ purchaseOrderLineId: ids.po1Line1, qtyReceived: '6', unitCost: '120.0000' }],
      });
      const gB = await wh2.post('/procurement/grns', {
        purchaseOrderId: ids.po1,
        lines: [{ purchaseOrderLineId: ids.po1Line1, qtyReceived: '6', unitCost: '120.0000' }],
      });
      expect(gA.status).toBe(201);
      expect(gB.status).toBe(201);

      // Post both simultaneously
      const [rA, rB] = await Promise.all([
        wh1.post(`/procurement/grns/${gA.body.data.id}/post`, {}),
        wh2.post(`/procurement/grns/${gB.body.data.id}/post`, {}),
      ]);

      const statuses = [rA.status, rB.status].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 409]);
      const winner = rA.status === 200 ? rA : rB;
      const loser = rA.status === 409 ? rA : rB;
      expect(['OVER_RECEIPT', 'INVALID_STATE']).toContain(loser.body.error.code);
      ids.grn2 = winner.body.data.id;

      // PO is now fully 'received'
      const poFull = await buyer.get(`/procurement/purchase-orders/${ids.po1}`);
      expect(poFull.body.data.status).toBe('received');

      // Inventory qtyOnHand = 4 + 6 = 10; weighted avg cost = (4*100 + 6*120) / 10 = 112.0000
      const bal = await owner.stockBalance.findFirst({
        where: { companyId: A, variantId: ids.var1, warehouseId: ids.wh1 },
      });
      expect(bal!.qtyOnHand.toFixed(4)).toBe('10.0000');
      expect(bal!.avgCost.toFixed(4)).toBe('112.0000');
    });
  });

  // ------------------------------------------------------------------ 6. Supplier Invoices & 3-Way Match (I14)
  describe('Supplier Invoices, 3-Way Match & Finance Outbox (Integration I14)', () => {
    it('evaluates matched, variance_warning, and mismatch (block + override) and emits supplier_invoice.approved', async () => {
      const buyer = await as('buyer');

      // 1. Exact matched invoice against GRN 1 (4 pumps @ 100, 20 valves @ 25)
      const invMatched = await buyer.post('/procurement/invoices', {
        supplierId: ids.sup1,
        supplierRef: 'ACME-INV-001',
        purchaseOrderId: ids.po1,
        grnId: ids.grn1,
        invoiceDate: todayUtc(),
        lines: [
          {
            purchaseOrderLineId: ids.po1Line1,
            variantId: ids.var1,
            description: 'Industrial Pump',
            qty: '4',
            unitCost: '100.0000',
            taxRate: '10',
          },
          {
            purchaseOrderLineId: ids.po1Line2,
            variantId: ids.var2,
            description: 'Copper Valve',
            qty: '20',
            unitCost: '25.0000',
          },
        ],
      });
      expect(invMatched.status).toBe(201);
      expect(invMatched.body.data.invoiceNo).toMatch(/^SINV-/);
      expect(invMatched.body.data.matchStatus).toBe('matched');
      ids.inv1 = invMatched.body.data.id;

      // Duplicate supplierRef rejected
      const dupRef = await buyer.post('/procurement/invoices', {
        supplierId: ids.sup1,
        supplierRef: 'ACME-INV-001',
        lines: [{ description: 'Dup', qty: '1', unitCost: '10' }],
      });
      expect(dupRef.status).toBe(409);
      expect(dupRef.body.error.code).toBe('DUPLICATE_SUPPLIER_REF');

      // Approve matched invoice
      const appr1 = await buyer.post(`/procurement/invoices/${ids.inv1}/approve`, { version: 1 });
      expect(appr1.status).toBe(200);
      expect(appr1.body.data.status).toBe('approved');
      expect(appr1.body.data.approvedAt).toBeTruthy();

      // Verify PO qtyInvoiced incremented and outbox event published
      const poCheck = await buyer.get(`/procurement/purchase-orders/${ids.po1}`);
      const line1After = poCheck.body.data.lines.find((l: { id: string }) => l.id === ids.po1Line1);
      expect(line1After.qtyInvoiced).toBe('4.0000');

      const sinvEvents = await owner.outboxEvent.findMany({
        where: { companyId: A, type: 'supplier_invoice.approved' },
      });
      expect(sinvEvents.some((e) => (e.payload as Record<string, unknown>).invoiceId === ids.inv1)).toBe(true);

      // 2. Variance warning within default 2% tolerance (PO unitCost 100 -> Invoice 101.50 = 1.5%)
      const invWarn = await buyer.post('/procurement/invoices', {
        supplierId: ids.sup1,
        supplierRef: 'ACME-INV-002',
        purchaseOrderId: ids.po1,
        grnId: ids.grn2,
        lines: [
          {
            purchaseOrderLineId: ids.po1Line1,
            variantId: ids.var1,
            description: 'Industrial Pump (minor price variance)',
            qty: '6',
            unitCost: '101.5000',
          },
        ],
      });
      expect(invWarn.status).toBe(201);
      expect(invWarn.body.data.matchStatus).toBe('variance_warning');

      // Approve variance_warning succeeds without override
      const apprWarn = await buyer.post(`/procurement/invoices/${invWarn.body.data.id}/approve`, {});
      expect(apprWarn.status).toBe(200);
      expect(apprWarn.body.data.status).toBe('approved');

      // Void invWarn so PO qtyInvoiced returns to 4 before testing mismatch override
      const voidWarn = await buyer.post(`/procurement/invoices/${invWarn.body.data.id}/void`, {
        comment: 'Re-issuing with corrected surcharge',
      });
      expect(voidWarn.status).toBe(200);
      expect(voidWarn.body.data.status).toBe('voided');

      // 3. Mismatch (>2% tolerance: PO unitCost 100 -> Invoice 118 = 18%)
      const invMis = await buyer.post('/procurement/invoices', {
        supplierId: ids.sup1,
        supplierRef: 'ACME-INV-003',
        purchaseOrderId: ids.po1,
        grnId: ids.grn2,
        lines: [
          {
            purchaseOrderLineId: ids.po1Line1,
            variantId: ids.var1,
            description: 'Industrial Pump (price spike)',
            qty: '6',
            unitCost: '118.0000',
          },
        ],
      });
      expect(invMis.status).toBe(201);
      expect(invMis.body.data.matchStatus).toBe('mismatch');
      ids.invMis = invMis.body.data.id;

      // Approval blocked without overrideMismatch
      const blocked = await buyer.post(`/procurement/invoices/${ids.invMis}/approve`, {});
      expect(blocked.status).toBe(422);
      expect(blocked.body.error.code).toBe('THREE_WAY_MATCH_MISMATCH');

      // Approval succeeds with overrideMismatch: true
      const overridden = await buyer.post(`/procurement/invoices/${ids.invMis}/approve`, {
        overrideMismatch: true,
        overrideReason: 'Approved emergency air-freight price increase',
      });
      expect(overridden.status).toBe(200);
      expect(overridden.body.data.status).toBe('approved');
      expect(overridden.body.data.matchDetails.override.reason).toBe('Approved emergency air-freight price increase');
    });
  });

  // ------------------------------------------------------------------ 7. Purchase Returns (PRET-)
  describe('Purchase Returns & Inventory Issue', () => {
    it('posts purchase return atomically issuing stock out and emitting purchase_return.posted; rolls back on insufficient stock', async () => {
      const buyer = await as('buyer');

      // Create return exceeding on-hand stock (10 on hand, trying to return 50) -> post fails atomically
      const badRet = await buyer.post('/procurement/returns', {
        supplierId: ids.sup1,
        warehouseId: ids.wh1,
        grnId: ids.grn1,
        reason: 'Defective batch',
        lines: [{ variantId: ids.var1, qty: '50', unitCost: '100.0000' }],
      });
      expect(badRet.status).toBe(201);
      expect(badRet.body.data.returnNo).toMatch(/^PRET-/);

      const badPost = await buyer.post(`/procurement/returns/${badRet.body.data.id}/post`, {});
      expect(badPost.status).toBe(409);
      expect(badPost.body.error.code).toBe('INSUFFICIENT_STOCK');
      // Still draft after rollback
      expect((await buyer.get(`/procurement/returns/${badRet.body.data.id}`)).body.data.status).toBe('draft');

      // Valid return of 2 units
      const ret = await buyer.post('/procurement/returns', {
        supplierId: ids.sup1,
        warehouseId: ids.wh1,
        grnId: ids.grn1,
        returnDate: todayUtc(),
        reason: 'Damaged casing on 2 pumps',
        lines: [{ variantId: ids.var1, qty: '2', unitCost: '100.0000' }],
      });
      expect(ret.status).toBe(201);
      ids.ret1 = ret.body.data.id;

      const posted = await buyer.post(`/procurement/returns/${ids.ret1}/post`, { version: 1 });
      expect(posted.status).toBe(200);
      expect(posted.body.data.status).toBe('posted');

      // Stock reduced from 10 to 8
      const bal = await owner.stockBalance.findFirst({
        where: { companyId: A, variantId: ids.var1, warehouseId: ids.wh1 },
      });
      expect(bal!.qtyOnHand.toFixed(4)).toBe('8.0000');

      const retLedger = await owner.stockLedger.findFirst({
        where: { companyId: A, refType: 'purchase_return', refId: ids.ret1 },
      });
      expect(retLedger).not.toBeNull();
      expect(retLedger!.movementType).toBe('return_out');
      expect(retLedger!.qtyChange.toFixed(4)).toBe('-2.0000');

      const retEvents = await owner.outboxEvent.findMany({
        where: { companyId: A, type: 'purchase_return.posted' },
      });
      expect(retEvents.some((e) => (e.payload as Record<string, unknown>).returnId === ids.ret1)).toBe(true);
    });
  });

  // ------------------------------------------------------------------ 8. Branch Scoping, Tenant Isolation & Audit Chain
  describe('Branch scoping, cross-company isolation & audit chain', () => {
    it('enforces branch scope for branch-restricted users and isolates tenants (404)', async () => {
      const buyer = await as('buyer');
      const br1Buyer = await as('br1buyer');
      const outsider = await as('outsider');

      // Create a Branch 2 PO
      const poBr2 = await buyer.post('/procurement/purchase-orders', {
        warehouseId: ids.wh2,
        supplierId: ids.sup1,
        lines: [{ variantId: ids.var2, qtyOrdered: '5', unitCost: '25.0000' }],
      });
      expect(poBr2.status).toBe(201);
      expect(poBr2.body.data.branchId).toBe(ids.br2);
      ids.poBr2 = poBr2.body.data.id;

      // Branch 1 user sees Branch 1 PO, gets 404 on Branch 2 PO
      expect((await br1Buyer.get(`/procurement/purchase-orders/${ids.po1}`)).status).toBe(200);
      expect((await br1Buyer.get(`/procurement/purchase-orders/${ids.poBr2}`)).status).toBe(404);
      const br1List = await br1Buyer.get('/procurement/purchase-orders');
      expect(br1List.body.data.some((p: { id: string }) => p.id === ids.poBr2)).toBe(false);

      // Outsider in Company B cannot see any Company A procurement records (404, empty lists)
      expect((await outsider.get(`/procurement/suppliers/${ids.sup1}`)).status).toBe(404);
      expect((await outsider.get(`/procurement/requisitions/${ids.pr1}`)).status).toBe(404);
      expect((await outsider.get(`/procurement/rfqs/${ids.rfq1}`)).status).toBe(404);
      expect((await outsider.get(`/procurement/purchase-orders/${ids.po1}`)).status).toBe(404);
      expect((await outsider.get(`/procurement/grns/${ids.grn1}`)).status).toBe(404);
      expect((await outsider.get(`/procurement/invoices/${ids.inv1}`)).status).toBe(404);
      expect((await outsider.get(`/procurement/returns/${ids.ret1}`)).status).toBe(404);
      expect((await outsider.get('/procurement/suppliers')).body.data).toHaveLength(0);
    });

    it('maintains a valid tamper-evident audit hash chain for all procurement actions', async () => {
      const audit = app.get(AuditService);
      const chain = await audit.verifyChain(A);
      expect(chain.ok).toBe(true);
    });
  });
});
