import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaClient } from '../src/generated/prisma/client';
import { AuditService } from '../src/modules/audit/audit.service';
import { PasswordService } from '../src/modules/auth/password.service';
import { seedPermissionsAndRoles } from '../src/modules/rbac/seed';
import { SalesPosModule } from '../src/modules/sales-pos/sales-pos.module';

const PASSWORD = 'Correct-Horse-Battery-9';
const owner = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_MIGRATOR_URL }) });
const passwords = new PasswordService();
const email = (n: string) => `${n.toLowerCase()}@salespos.invalid`;

const todayIso = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(),
  );

const addDaysIso = (days: number) => {
  const d = new Date(Date.now() + days * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
};

let app: INestApplication;
let A: string;
let B: string;
let roles: Map<string, string>;
const ids: Record<string, string> = {};

async function cleanup() {
  const users = await owner.user.findMany({ where: { email: { endsWith: '@salespos.invalid' } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const cids = (await owner.company.findMany({ where: { name: { startsWith: 'SpTest' } }, select: { id: true } })).map((c) => c.id);
  const where = { companyId: { in: cids } };

  // Sales & POS tables (children before parents)
  await owner.loyaltyLedger.deleteMany({ where });
  await owner.posRefund.deleteMany({ where });
  await owner.posPayment.deleteMany({ where });
  await owner.posSaleLine.deleteMany({ where });
  await owner.posSale.deleteMany({ where });
  await owner.posCashMovement.deleteMany({ where });
  await owner.posShift.deleteMany({ where });
  await owner.posReceiptTemplate.deleteMany({ where });
  await owner.posRegister.deleteMany({ where });
  await owner.salesCreditNote.deleteMany({ where });
  await owner.salesInvoiceLine.deleteMany({ where });
  await owner.salesInvoice.deleteMany({ where });
  await owner.salesDeliveryLine.deleteMany({ where });
  await owner.salesDelivery.deleteMany({ where });
  await owner.salesOrderLine.deleteMany({ where });
  await owner.salesOrder.deleteMany({ where });
  await owner.salesQuotationLine.deleteMany({ where });
  await owner.salesQuotation.deleteMany({ where });

  // Supporting Inventory & CRM fixtures for SpTest companies
  await owner.outboxEvent.deleteMany({ where });
  await owner.notificationDelivery.deleteMany({ where });
  await owner.notification.deleteMany({ where });
  await owner.setting.deleteMany({ where });
  await owner.stockReservation.deleteMany({ where });
  await owner.stockLedger.deleteMany({ where });
  await owner.stockBalance.deleteMany({ where });
  await owner.warehouseLocation.deleteMany({ where });
  await owner.warehouse.deleteMany({ where });
  await owner.barcode.deleteMany({ where });
  await owner.productVariant.deleteMany({ where });
  await owner.product.deleteMany({ where });
  await owner.unitConversion.deleteMany({ where });
  await owner.unit.deleteMany({ where });
  await owner.productCategory.updateMany({ where, data: { parentId: null } });
  await owner.productCategory.deleteMany({ where });

  await owner.crmCustomerContact.deleteMany({ where });
  await owner.crmCustomerAddress.deleteMany({ where });
  await owner.crmCustomer.deleteMany({ where });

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
  };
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
  A = (await owner.company.create({ data: { name: 'SpTest A', timezone: 'Asia/Colombo' } })).id;
  B = (await owner.company.create({ data: { name: 'SpTest B', timezone: 'Asia/Colombo' } })).id;
  ids.br1 = (await owner.branch.create({ data: { companyId: A, code: 'BR1', name: 'Colombo Main' } })).id;
  ids.br2 = (await owner.branch.create({ data: { companyId: A, code: 'BR2', name: 'Kandy Branch' } })).id;
  ids.brB = (await owner.branch.create({ data: { companyId: B, code: 'HQ', name: 'B HQ' } })).id;

  await mkUser('admin', 'Company Admin');
  await mkUser('salesMgr', 'Sales Manager');
  await mkUser('salesRep', 'Sales Representative');
  await mkUser('cashier1', 'Cashier', { branchId: ids.br1 });
  await mkUser('cashier2', 'Cashier', { branchId: ids.br2 });
  await mkUser('outsider', 'Company Admin', { company: B });

  const mod = await Test.createTestingModule({ imports: [AppModule, SalesPosModule] }).compile();
  app = mod.createNestApplication();
  configureApp(app, ['http://localhost:3000']);
  await app.init();

  // Seed inventory (unit, product/variant, warehouse, opening stock) & CRM customer via real HTTP APIs
  const admin = await as('admin');

  const unitRes = await admin.post('/inventory/units', { code: 'EA', name: 'Each', decimals: 0 });
  expect(unitRes.status).toBe(201);
  ids.unitId = unitRes.body.data.id;

  const prodRes = await admin.post('/inventory/products', {
    code: 'SP-LAPTOP',
    name: 'ProBook 15',
    unitId: ids.unitId,
    isStockTracked: true,
    costPrice: '800.0000',
    sellingPrice: '1000.0000',
  });
  expect(prodRes.status).toBe(201);
  ids.prod1 = prodRes.body.data.id;
  ids.var1 = prodRes.body.data.variants[0].id;

  const prod2Res = await admin.post('/inventory/products', {
    code: 'SP-MOUSE',
    name: 'Wireless Mouse',
    unitId: ids.unitId,
    isStockTracked: true,
    costPrice: '20.0000',
    sellingPrice: '50.0000',
  });
  expect(prod2Res.status).toBe(201);
  ids.var2 = prod2Res.body.data.variants[0].id;

  const whRes = await admin.post('/inventory/warehouses', { code: 'WH1', name: 'Colombo WH', branchId: ids.br1 });
  expect(whRes.status).toBe(201);
  ids.wh1 = whRes.body.data.id;

  // Receive opening stock: 20 units of var1 @ 800, 10 units of var2 @ 20
  const rcv1 = await admin.post('/inventory/stock/receive', {
    variantId: ids.var1,
    warehouseId: ids.wh1,
    qty: '20',
    unitCost: '800.0000',
    movementType: 'opening',
    refType: 'opening',
    refId: randomUUID(),
  });
  expect(rcv1.status).toBe(201);

  const rcv2 = await admin.post('/inventory/stock/receive', {
    variantId: ids.var2,
    warehouseId: ids.wh1,
    qty: '10',
    unitCost: '20.0000',
    movementType: 'opening',
    refType: 'opening',
    refId: randomUUID(),
  });
  expect(rcv2.status).toBe(201);

  const custRes = await admin.post('/crm/customers', {
    type: 'business',
    name: 'Acme Retail Pvt Ltd',
    email: 'buyer@acme.invalid',
    currency: 'USD',
  });
  expect(custRes.status).toBe(201);
  ids.cust1 = custRes.body.data.id;
});

afterAll(async () => {
  await cleanup();
  await app?.close();
  await owner.$disconnect();
});

describe('Sales & POS (e2e)', () => {
  // ------------------------------------------------------------------ 1. Sales Lifecycle (Quote -> Order I7 -> Delivery -> Invoice I8 -> Credit Note)
  describe('Sales: quotation -> order confirm (I7) -> delivery -> invoice (I8) -> credit note with restock', () => {
    it('enforces auth & permissions on sales endpoints', async () => {
      const unauth = await request(app.getHttpServer()).get('/api/v1/sales/orders');
      expect(unauth.status).toBe(401);

      const cashier = await as('cashier1');
      expect((await cashier.get('/sales/orders')).status).toBe(403);
      expect((await cashier.post('/sales/quotations', {})).status).toBe(403);
    });

    it('runs quotation CRUD, optimistic locking, approval, and conversion to Sales Order', async () => {
      const rep = await as('salesRep');
      const mgr = await as('salesMgr');

      const qRes = await rep.post('/sales/quotations', {
        branchId: ids.br1,
        customerId: ids.cust1,
        quoteDate: todayIso(),
        validUntil: addDaysIso(14),
        currency: 'USD',
        salesRepId: ids.salesRep,
        lines: [{ variantId: ids.var1, qty: '5', unitPrice: '1000.0000', discountPercent: '10', taxRate: '10' }],
      });
      expect(qRes.status).toBe(201);
      expect(qRes.body.data.quoteNo).toMatch(/^QT-/);
      // 5 * 1000 = 5000, 10% disc = 500 -> 4500 net, 10% tax = 450 -> 4950 total
      expect(qRes.body.data.subtotal).toBe('5000.0000');
      expect(qRes.body.data.discountAmount).toBe('500.0000');
      expect(qRes.body.data.taxAmount).toBe('450.0000');
      expect(qRes.body.data.totalAmount).toBe('4950.0000');
      ids.quote1 = qRes.body.data.id;

      // Optimistic lock update & stale version 409
      const upd = await rep.patch(`/sales/quotations/${ids.quote1}`, { version: 1, notes: 'Updated quote' });
      expect(upd.status).toBe(200);
      expect(upd.body.data.version).toBe(2);

      const stale = await rep.patch(`/sales/quotations/${ids.quote1}`, { version: 1, notes: 'Stale' });
      expect(stale.status).toBe(409);
      expect(stale.body.error.code).toBe('VERSION_MISMATCH');

      // Submit & approve
      const sub = await rep.post(`/sales/quotations/${ids.quote1}/submit`, { version: 2 });
      expect(sub.status).toBe(200);
      expect(sub.body.data.status).toBe('pending_approval');

      // Sales Rep lacks sales.quotes.approve
      const repApprove = await rep.post(`/sales/quotations/${ids.quote1}/approve`, {});
      expect(repApprove.status).toBe(403);

      const appr = await mgr.post(`/sales/quotations/${ids.quote1}/approve`, {});
      expect(appr.status).toBe(200);
      expect(appr.body.data.status).toBe('approved');

      // Convert to Sales Order
      const conv = await mgr.post(`/sales/quotations/${ids.quote1}/convert`, {
        warehouseId: ids.wh1,
        commissionRate: '5',
      });
      expect(conv.status).toBe(201);
      expect(conv.body.data.orderNo).toMatch(/^SO-/);
      expect(conv.body.data.quotationId).toBe(ids.quote1);
      expect(conv.body.data.status).toBe('draft');
      ids.order1 = conv.body.data.id;
      ids.order1Line1 = conv.body.data.lines[0].id;

      const qAfter = await mgr.get(`/sales/quotations/${ids.quote1}`);
      expect(qAfter.body.data.status).toBe('converted');
    });

    it('confirms Sales Order atomically reserving stock (I7) and releases reservation on cancel', async () => {
      const mgr = await as('salesMgr');

      // Confirm order1 (reserves 5 of 20 var1)
      const conf = await mgr.post(`/sales/orders/${ids.order1}/confirm`, {});
      expect(conf.status).toBe(200);
      expect(conf.body.data.status).toBe('confirmed');
      const resId = conf.body.data.lines[0].reservationId as string;
      expect(resId).toBeTruthy();

      // Verify Inventory balance shows qtyOnHand=20, qtyReserved=5, qtyAvailable=15
      const bal1 = await mgr.get(`/inventory/stock/balances?variantId=${ids.var1}&warehouseId=${ids.wh1}`);
      expect(bal1.status).toBe(200);
      expect(bal1.body.data[0].qtyOnHand).toBe('20.0000');
      expect(bal1.body.data[0].qtyReserved).toBe('5.0000');
      expect(bal1.body.data[0].qtyAvailable).toBe('15.0000');

      // Order exceeding available stock fails atomically with 409 INSUFFICIENT_STOCK and leaves draft untouched
      const bigOrder = await mgr.post('/sales/orders', {
        branchId: ids.br1,
        customerId: ids.cust1,
        warehouseId: ids.wh1,
        orderDate: todayIso(),
        currency: 'USD',
        lines: [{ variantId: ids.var1, qty: '16', unitPrice: '1000.0000' }],
      });
      expect(bigOrder.status).toBe(201);
      const failConf = await mgr.post(`/sales/orders/${bigOrder.body.data.id}/confirm`, {});
      expect(failConf.status).toBe(409);
      expect(failConf.body.error.code).toBe('INSUFFICIENT_STOCK');

      // Confirm a smaller order (2 units) then cancel it -> releases reservation back to 5
      const smallOrder = await mgr.post('/sales/orders', {
        branchId: ids.br1,
        customerId: ids.cust1,
        warehouseId: ids.wh1,
        orderDate: todayIso(),
        currency: 'USD',
        lines: [{ variantId: ids.var1, qty: '2', unitPrice: '1000.0000' }],
      });
      expect((await mgr.post(`/sales/orders/${smallOrder.body.data.id}/confirm`, {})).status).toBe(200);
      expect((await mgr.post(`/sales/orders/${smallOrder.body.data.id}/cancel`, { reason: 'Customer changed mind' })).status).toBe(200);

      const balAfterCancel = await mgr.get(`/inventory/stock/balances?variantId=${ids.var1}&warehouseId=${ids.wh1}`);
      expect(balAfterCancel.body.data[0].qtyReserved).toBe('5.0000');
      expect(balAfterCancel.body.data[0].qtyAvailable).toBe('15.0000');
    });

    it('posts partial and full deliveries consuming stock reservations', async () => {
      const mgr = await as('salesMgr');

      // Over-delivery rejected
      const over = await mgr.post('/sales/deliveries', {
        salesOrderId: ids.order1,
        deliveryDate: todayIso(),
        lines: [{ salesOrderLineId: ids.order1Line1, qtyDelivered: '6' }],
      });
      expect(over.status).toBe(422);
      expect(over.body.error.code).toBe('OVER_DELIVERY');

      // Partial delivery: 2 of 5
      const dn1 = await mgr.post('/sales/deliveries', {
        salesOrderId: ids.order1,
        deliveryDate: todayIso(),
        lines: [{ salesOrderLineId: ids.order1Line1, qtyDelivered: '2' }],
      });
      expect(dn1.status).toBe(201);
      expect(dn1.body.data.deliveryNo).toMatch(/^DN-/);
      expect(dn1.body.data.lines[0].unitCost).toBe('800.0000');

      const ordMid = await mgr.get(`/sales/orders/${ids.order1}`);
      expect(ordMid.body.data.status).toBe('partially_delivered');
      expect(ordMid.body.data.lines[0].qtyDelivered).toBe('2.0000');

      // Remaining delivery: 3 of 5
      const dn2 = await mgr.post('/sales/deliveries', {
        salesOrderId: ids.order1,
        deliveryDate: todayIso(),
        lines: [{ salesOrderLineId: ids.order1Line1, qtyDelivered: '3' }],
      });
      expect(dn2.status).toBe(201);

      const ordDone = await mgr.get(`/sales/orders/${ids.order1}`);
      expect(ordDone.body.data.status).toBe('delivered');

      // Stock balance: onHand = 15, reserved = 0, available = 15
      const bal = await mgr.get(`/inventory/stock/balances?variantId=${ids.var1}&warehouseId=${ids.wh1}`);
      expect(bal.body.data[0].qtyOnHand).toBe('15.0000');
      expect(bal.body.data[0].qtyReserved).toBe('0.0000');
    });

    it('issues invoice (I8), enforces DB immutability trigger, publishes invoice.issued, and issues credit note with restock', async () => {
      const mgr = await as('salesMgr');

      const invRes = await mgr.post('/sales/invoices', {
        salesOrderId: ids.order1,
        invoiceDate: todayIso(),
        dueDate: addDaysIso(30),
      });
      expect(invRes.status).toBe(201);
      expect(invRes.body.data.invoiceNo).toMatch(/^INV-/);
      expect(invRes.body.data.totalAmount).toBe('4950.0000');
      ids.inv1 = invRes.body.data.id;

      // Issue invoice -> computes 5% commission on subtotal 5000 = 250.0000 & publishes invoice.issued
      const issued = await mgr.post(`/sales/invoices/${ids.inv1}/issue`, {});
      expect(issued.status).toBe(200);
      expect(issued.body.data.status).toBe('issued');
      expect(issued.body.data.commissionAmt).toBe('250.0000');

      // API rejects editing issued invoice
      const editIssued = await mgr.patch(`/sales/invoices/${ids.inv1}`, { version: 2, dueDate: addDaysIso(60) });
      expect(editIssued.status).toBe(409);
      expect(editIssued.body.error.code).toBe('INVOICE_IMMUTABLE');

      // DB trigger `sales_invoices_immutable_guard` blocks direct total alteration even as owner
      await expect(
        owner.$executeRaw`UPDATE sales_invoices SET total_amount = 1 WHERE id = ${ids.inv1}::uuid`,
      ).rejects.toThrow(/immutable/i);

      // Verify `invoice.issued` outbox event published
      const invEvents = await owner.outboxEvent.findMany({ where: { companyId: A, type: 'invoice.issued' } });
      expect(invEvents.length).toBe(1);
      const invPayload = invEvents[0]!.payload as Record<string, unknown>;
      expect(invPayload.invoiceId).toBe(ids.inv1);
      expect(invPayload.totalAmount).toBe('4950.0000');

      // Issue credit note with restock=true (return 1 unit of var1 @ 990)
      const cnRes = await mgr.post('/sales/credit-notes', {
        invoiceId: ids.inv1,
        creditDate: todayIso(),
        reason: 'Damaged screen on 1 unit',
        restock: true,
        warehouseId: ids.wh1,
        lines: [{ variantId: ids.var1, description: 'ProBook 15 return', qty: '1', unitPrice: '900.0000', taxRate: '10' }],
      });
      expect(cnRes.status).toBe(201);
      expect(cnRes.body.data.creditNo).toMatch(/^CN-/);
      expect(cnRes.body.data.totalAmount).toBe('990.0000');
      expect(cnRes.body.data.restock).toBe(true);
      ids.cn1 = cnRes.body.data.id;

      // Verify stock increased from 15 -> 16 via `return_in`
      const balAfterCn = await mgr.get(`/inventory/stock/balances?variantId=${ids.var1}&warehouseId=${ids.wh1}`);
      expect(balAfterCn.body.data[0].qtyOnHand).toBe('16.0000');

      // Verify `sales.credit_note.issued` outbox event published
      const cnEvents = await owner.outboxEvent.findMany({ where: { companyId: A, type: 'sales.credit_note.issued' } });
      expect(cnEvents.length).toBe(1);
    });
  });

  // ------------------------------------------------------------------ 2. POS Config & Shift Lifecycle
  describe('POS: registers, receipt templates, shifts, cash movements & variance', () => {
    it('manages POS registers & receipt templates with optimistic locking and uniqueness', async () => {
      const mgr = await as('salesMgr');
      const cashier = await as('cashier1');

      // Cashier cannot manage POS config
      expect((await cashier.post('/pos/registers', { branchId: ids.br1, warehouseId: ids.wh1, code: 'NOPE', name: 'Nope' })).status).toBe(403);

      const reg = await mgr.post('/pos/registers', {
        branchId: ids.br1,
        warehouseId: ids.wh1,
        code: 'REG-01',
        name: 'Front Counter 1',
      });
      expect(reg.status).toBe(201);
      ids.reg1 = reg.body.data.id;

      // Duplicate register code
      const dupReg = await mgr.post('/pos/registers', {
        branchId: ids.br1,
        warehouseId: ids.wh1,
        code: 'reg-01',
        name: 'Dup',
      });
      expect(dupReg.status).toBe(409);
      expect(dupReg.body.error.code).toBe('DUPLICATE_CODE');

      // Receipt template
      const tpl = await mgr.post('/pos/receipt-templates', {
        name: 'Default Thermal 80mm',
        format: 'thermal_80mm',
        headerText: 'SP TEST STORE - COLOMBO',
        footerText: 'Goods sold are subject to store policy',
        isDefault: true,
      });
      expect(tpl.status).toBe(201);
      ids.tpl1 = tpl.body.data.id;
    });

    it('opens shift (enforcing one open per register), records cash movements, and computes close variance', async () => {
      const cashier = await as('cashier1');
      const mgr = await as('salesMgr');

      const s1 = await cashier.post('/pos/shifts', { registerId: ids.reg1, openingFloat: '500.0000' });
      expect(s1.status).toBe(201);
      expect(s1.body.data.shiftNo).toMatch(/^SHF-/);
      ids.shiftCloseTest = s1.body.data.id;

      // Second open shift on same register is refused (409 SHIFT_ALREADY_OPEN)
      const sDup = await cashier.post('/pos/shifts', { registerId: ids.reg1, openingFloat: '100.0000' });
      expect(sDup.status).toBe(409);
      expect(sDup.body.error.code).toBe('SHIFT_ALREADY_OPEN');

      // Cash in +200, Cash out -50
      expect((await cashier.post(`/pos/shifts/${ids.shiftCloseTest}/cash-movements`, { kind: 'cash_in', amount: '200.0000', reason: 'Change float' })).status).toBe(201);
      expect((await cashier.post(`/pos/shifts/${ids.shiftCloseTest}/cash-movements`, { kind: 'cash_out', amount: '50.0000', reason: 'Petty courier' })).status).toBe(201);

      // Close shift with actualCash = 640 -> expected = 500 + 200 - 50 = 650, variance = -10.0000
      const closed = await cashier.post(`/pos/shifts/${ids.shiftCloseTest}/close`, { actualCash: '640.0000' });
      expect(closed.status).toBe(200);
      expect(closed.body.data.status).toBe('closed');
      expect(closed.body.data.expectedCash).toBe('650.0000');
      expect(closed.body.data.actualCash).toBe('640.0000');
      expect(closed.body.data.variance).toBe('-10.0000');

      // Cashier cannot reconcile; manager reconciles
      expect((await cashier.post(`/pos/shifts/${ids.shiftCloseTest}/reconcile`, {})).status).toBe(403);
      const rec = await mgr.post(`/pos/shifts/${ids.shiftCloseTest}/reconcile`, { notes: 'Variance noted' });
      expect(rec.status).toBe(200);
      expect(rec.body.data.status).toBe('reconciled');
    });
  });

  // ------------------------------------------------------------------ 3. POS Checkout (I10), Discount Cap, Loyalty, Hold/Resume, Reprint
  describe('POS Checkout (I10): split payments, discount cap/override, loyalty trigger, hold/resume & audited reprint', () => {
    it('executes atomic POS sale, deducts stock, appends loyalty_ledger, publishes pos.sale.completed & enforces discount cap', async () => {
      const cashier = await as('cashier1');
      const mgr = await as('salesMgr');

      // Open active shift for sales
      const sh = await cashier.post('/pos/shifts', { registerId: ids.reg1, openingFloat: '1000.0000' });
      expect(sh.status).toBe(201);
      ids.shiftActive = sh.body.data.id;

      // Cashier discount > 10% (default pos.maxCashierDiscountPercent) blocked with 403 DISCOUNT_LIMIT_EXCEEDED
      const overDisc = await cashier.post('/pos/sales', {
        shiftId: ids.shiftActive,
        customerId: ids.cust1,
        currency: 'USD',
        lines: [{ variantId: ids.var2, qty: '2', unitPrice: '50.0000', discountPercent: '20' }],
        payments: [{ method: 'cash', amount: '80.0000' }],
      });
      expect(overDisc.status).toBe(403);
      expect(overDisc.body.error.code).toBe('DISCOUNT_LIMIT_EXCEEDED');

      // Manager with pos.discounts.override succeeds with 20% discount
      const mgrSale = await mgr.post('/pos/sales', {
        shiftId: ids.shiftActive,
        customerId: ids.cust1,
        currency: 'USD',
        lines: [{ variantId: ids.var2, qty: '2', unitPrice: '50.0000', discountPercent: '20' }],
        payments: [
          { method: 'card', amount: '50.0000', reference: 'AUTH-123' },
          { method: 'cash', amount: '40.0000' },
        ],
      });
      expect(mgrSale.status).toBe(201);
      expect(mgrSale.body.data.receiptNo).toMatch(/^R-/);
      expect(mgrSale.body.data.totalAmount).toBe('80.0000');
      expect(mgrSale.body.data.changeDue).toBe('10.0000');
      expect(mgrSale.body.data.cogsAmount).toBe('40.0000'); // 2 * 20 avgCost
      // Loyalty default 0.01 per unit -> 80 * 0.01 = 0.8000
      expect(mgrSale.body.data.loyaltyEarned).toBe('0.8000');
      ids.posSale1 = mgrSale.body.data.id;
      ids.posSale1Line1 = mgrSale.body.data.lines[0].id;

      // Check var2 stock dropped from 10 -> 8
      const bal = await mgr.get(`/inventory/stock/balances?variantId=${ids.var2}&warehouseId=${ids.wh1}`);
      expect(bal.body.data[0].qtyOnHand).toBe('8.0000');

      // Verify loyalty balance endpoint & append-only DB trigger on loyalty_ledger
      const loy = await cashier.get(`/pos/customers/${ids.cust1}/loyalty`);
      expect(loy.status).toBe(200);
      expect(loy.body.data.balance).toBe('0.8000');
      expect(loy.body.data.entries.length).toBe(1);
      const loyaltyRowId = loy.body.data.entries[0].id as string;

      await expect(
        owner.$executeRaw`UPDATE loyalty_ledger SET points = 999 WHERE id = ${loyaltyRowId}::uuid`,
      ).rejects.toThrow(/append-only/i);

      // Verify `pos.sale.completed` outbox event published
      const posEvents = await owner.outboxEvent.findMany({ where: { companyId: A, type: 'pos.sale.completed' } });
      expect(posEvents.length).toBeGreaterThanOrEqual(1);
      expect(posEvents.some((e) => (e.payload as Record<string, unknown>).saleId === ids.posSale1)).toBe(true);

      // Hold cart (no stock deducted) -> complete held cart
      const held = await cashier.post('/pos/sales', {
        shiftId: ids.shiftActive,
        currency: 'USD',
        hold: true,
        lines: [{ variantId: ids.var2, qty: '1', unitPrice: '50.0000' }],
      });
      expect(held.status).toBe(201);
      expect(held.body.data.status).toBe('held');

      // Stock still 8 while held
      const balHeld = await mgr.get(`/inventory/stock/balances?variantId=${ids.var2}&warehouseId=${ids.wh1}`);
      expect(balHeld.body.data[0].qtyOnHand).toBe('8.0000');

      const completedHeld = await cashier.post(`/pos/sales/${held.body.data.id}/complete`, {
        payments: [{ method: 'cash', amount: '50.0000' }],
      });
      expect(completedHeld.status).toBe(200);
      expect(completedHeld.body.data.status).toBe('completed');

      // Stock now 7
      const balAfterComplete = await mgr.get(`/inventory/stock/balances?variantId=${ids.var2}&warehouseId=${ids.wh1}`);
      expect(balAfterComplete.body.data[0].qtyOnHand).toBe('7.0000');

      // Audited receipt reprint using active default template
      const reprint = await cashier.post(`/pos/sales/${ids.posSale1}/reprint`, { reason: 'Customer lost copy' });
      expect(reprint.status).toBe(200);
      expect(reprint.body.data.reprint).toBe(true);
      expect(reprint.body.data.template.headerText).toBe('SP TEST STORE - COLOMBO');
      expect(reprint.body.data.renderedText).toContain('*** REPRINT ***');

      const reprintAudits = await owner.auditLog.findMany({
        where: { companyId: A, module: 'pos', action: 'reprint', entityId: ids.posSale1 },
      });
      expect(reprintAudits.length).toBe(1);
    });
  });

  // ------------------------------------------------------------------ 4. Offline Sync Idempotency & Stock Conflict (POS-05)
  describe('POS Offline Sync (POS-05): idempotency by client UUID & conflict flagging', () => {
    it('deduplicates repeated client UUIDs (stock deducted once) and flags insufficient stock as conflict without dropping sale', async () => {
      const cashier = await as('cashier1');
      const mgr = await as('salesMgr');

      // Current var2 stock is 7. Sync offline sale for 2 units -> created (stock 7 -> 5)
      const offlineId1 = randomUUID();
      const batchPayload = {
        sales: [
          {
            id: offlineId1,
            shiftId: ids.shiftActive,
            deviceId: 'TABLET-POS-01',
            soldAt: new Date().toISOString(),
            currency: 'USD',
            lines: [{ variantId: ids.var2, qty: '2', unitPrice: '50.0000' }],
            payments: [{ method: 'cash', amount: '100.0000' }],
          },
        ],
      };

      const sync1 = await cashier.post('/pos/sync', batchPayload);
      expect(sync1.status).toBe(200);
      expect(sync1.body.data.created).toBe(1);
      expect(sync1.body.data.results[0].status).toBe('created');
      const receipt1 = sync1.body.data.results[0].receiptNo as string;

      // Re-send exact same UUID -> duplicate, stock MUST NOT be deducted a second time!
      const sync2 = await cashier.post('/pos/sync', batchPayload);
      expect(sync2.status).toBe(200);
      expect(sync2.body.data.duplicates).toBe(1);
      expect(sync2.body.data.results[0].status).toBe('duplicate');
      expect(sync2.body.data.results[0].receiptNo).toBe(receipt1);

      const balAfterSync = await mgr.get(`/inventory/stock/balances?variantId=${ids.var2}&warehouseId=${ids.wh1}`);
      expect(balAfterSync.body.data[0].qtyOnHand).toBe('5.0000');

      // Offline sale requesting 99 units when only 5 available -> persisted with syncStatus='conflict' (never dropped!)
      const conflictId = randomUUID();
      const syncConflict = await cashier.post('/pos/sync', {
        sales: [
          {
            id: conflictId,
            shiftId: ids.shiftActive,
            deviceId: 'TABLET-POS-01',
            soldAt: new Date().toISOString(),
            currency: 'USD',
            lines: [{ variantId: ids.var2, qty: '99', unitPrice: '50.0000' }],
            payments: [{ method: 'cash', amount: '4950.0000' }],
          },
        ],
      });
      expect(syncConflict.status).toBe(200);
      expect(syncConflict.body.data.conflicts).toBe(1);
      expect(syncConflict.body.data.results[0].status).toBe('conflict');
      expect(syncConflict.body.data.results[0].syncStatus).toBe('conflict');
      expect(syncConflict.body.data.results[0].conflictDetails.reason).toBe('INSUFFICIENT_STOCK');

      // Stock must remain 5.0000 (not negative!) and the conflicted sale exists in DB
      const balNoNeg = await mgr.get(`/inventory/stock/balances?variantId=${ids.var2}&warehouseId=${ids.wh1}`);
      expect(balNoNeg.body.data[0].qtyOnHand).toBe('5.0000');

      const fetchedConflict = await cashier.get(`/pos/sales/${conflictId}`);
      expect(fetchedConflict.status).toBe(200);
      expect(fetchedConflict.body.data.syncStatus).toBe('conflict');
      expect(fetchedConflict.body.data.isOffline).toBe(true);
    });
  });

  // ------------------------------------------------------------------ 5. Concurrent POS Checkout Race Test
  describe('POS Checkout Concurrency: race test proving no negative stock', () => {
    it('allows exactly one winner when 4 simultaneous POS checkouts compete for the last unit in stock', async () => {
      const admin = await as('admin');
      const cashier = await as('cashier1');

      // Create a scarce variant with exactly 1 unit in stock
      const scarceProd = await admin.post('/inventory/products', {
        code: 'SP-SCARCE',
        name: 'Limited Edition Watch',
        unitId: ids.unitId,
        isStockTracked: true,
        costPrice: '100.0000',
        sellingPrice: '250.0000',
      });
      expect(scarceProd.status).toBe(201);
      const scarceVarId = scarceProd.body.data.variants[0].id as string;

      const rcv = await admin.post('/inventory/stock/receive', {
        variantId: scarceVarId,
        warehouseId: ids.wh1,
        qty: '1',
        unitCost: '100.0000',
        movementType: 'opening',
        refType: 'opening',
        refId: randomUUID(),
      });
      expect(rcv.status).toBe(201);

      // Fire 4 concurrent POS checkouts for 1 unit each
      const payload = {
        shiftId: ids.shiftActive,
        currency: 'USD',
        lines: [{ variantId: scarceVarId, qty: '1', unitPrice: '250.0000' }],
        payments: [{ method: 'cash', amount: '250.0000' }],
      };
      const results = await Promise.all([
        cashier.post('/pos/sales', payload),
        cashier.post('/pos/sales', payload),
        cashier.post('/pos/sales', payload),
        cashier.post('/pos/sales', payload),
      ]);

      const succeeded = results.filter((r) => r.status === 201);
      const failedStock = results.filter((r) => r.status === 409 && r.body.error.code === 'INSUFFICIENT_STOCK');
      expect(succeeded.length).toBe(1);
      expect(failedStock.length).toBe(3);

      // Final stock balance MUST be exactly 0.0000 (never negative)
      const bal = await admin.get(`/inventory/stock/balances?variantId=${scarceVarId}&warehouseId=${ids.wh1}`);
      expect(bal.body.data[0].qtyOnHand).toBe('0.0000');
    });
  });

  // ------------------------------------------------------------------ 6. POS Refund Approval (I11)
  describe('POS Refunds (I11): request -> refuse self-approval -> approve reverses stock & loyalty', () => {
    it('reverses stock and loyalty atomically on approval and publishes pos.refund.completed', async () => {
      const cashier = await as('cashier1');
      const mgr = await as('salesMgr');

      // Cashier requests refund for 1 of 2 units on posSale1 (total 80 -> refund 40)
      const req = await cashier.post('/pos/refunds', {
        saleId: ids.posSale1,
        shiftId: ids.shiftActive,
        reason: 'Customer returned 1 mouse',
        refundMethod: 'cash',
        lines: [{ saleLineId: ids.posSale1Line1, qty: '1' }],
      });
      expect(req.status).toBe(201);
      expect(req.body.data.refundNo).toMatch(/^PRFD-/);
      expect(req.body.data.totalAmount).toBe('40.0000');
      expect(req.body.data.status).toBe('pending');
      ids.refund1 = req.body.data.id;

      // Cashier lacks pos.refunds.approve
      expect((await cashier.post(`/pos/refunds/${ids.refund1}/approve`, {})).status).toBe(403);

      // Manager requests a separate refund on remaining 1 unit and attempts self-approval -> 403 SELF_APPROVAL
      const mgrSelfReq = await mgr.post('/pos/refunds', {
        saleId: ids.posSale1,
        shiftId: ids.shiftActive,
        reason: 'Self test',
        refundMethod: 'cash',
        lines: [{ saleLineId: ids.posSale1Line1, qty: '1' }],
      });
      expect(mgrSelfReq.status).toBe(201);
      const selfApprove = await mgr.post(`/pos/refunds/${mgrSelfReq.body.data.id}/approve`, {});
      expect(selfApprove.status).toBe(403);
      expect(selfApprove.body.error.code).toBe('SELF_APPROVAL');
      // Reject manager's test refund so only cashier's refund stays
      expect((await mgr.post(`/pos/refunds/${mgrSelfReq.body.data.id}/reject`, { reason: 'Cancel self test' })).status).toBe(200);

      // Manager approves cashier's refund
      const appr = await mgr.post(`/pos/refunds/${ids.refund1}/approve`, {});
      expect(appr.status).toBe(200);
      expect(appr.body.data.status).toBe('approved');

      // Sale status is now partially_refunded
      const saleAfter = await mgr.get(`/pos/sales/${ids.posSale1}`);
      expect(saleAfter.body.data.status).toBe('partially_refunded');

      // Stock for var2 increased from 5 -> 6 via return_in
      const bal = await mgr.get(`/inventory/stock/balances?variantId=${ids.var2}&warehouseId=${ids.wh1}`);
      expect(bal.body.data[0].qtyOnHand).toBe('6.0000');

      // Loyalty balance dropped from 0.8000 -> 0.4000 via reversal entry
      const loy = await cashier.get(`/pos/customers/${ids.cust1}/loyalty`);
      expect(loy.body.data.balance).toBe('0.4000');
      expect(loy.body.data.entries.some((e: { kind: string; points: string }) => e.kind === 'reversal' && e.points === '-0.4000')).toBe(
        true,
      );

      // Outbox event `pos.refund.completed` published
      const refEvents = await owner.outboxEvent.findMany({ where: { companyId: A, type: 'pos.refund.completed' } });
      expect(refEvents.length).toBe(1);
      expect((refEvents[0]!.payload as Record<string, unknown>).refundId).toBe(ids.refund1);
    });
  });

  // ------------------------------------------------------------------ 7. Isolation, Branch Scope & Audit Chain
  describe('Cross-company isolation, branch scope & audit hash chain', () => {
    it('isolates tenants completely (404 / empty lists), enforces branch scope, and verifies audit hash chain', async () => {
      const outsider = await as('outsider');
      const cashier2 = await as('cashier2'); // scoped to br2

      // Cross-company isolation
      expect((await outsider.get(`/sales/quotations/${ids.quote1}`)).status).toBe(404);
      expect((await outsider.get(`/sales/orders/${ids.order1}`)).status).toBe(404);
      expect((await outsider.get(`/sales/invoices/${ids.inv1}`)).status).toBe(404);
      expect((await outsider.get(`/sales/credit-notes/${ids.cn1}`)).status).toBe(404);
      expect((await outsider.get(`/pos/registers/${ids.reg1}`)).status).toBe(404);
      expect((await outsider.get(`/pos/sales/${ids.posSale1}`)).status).toBe(404);
      expect((await outsider.get(`/pos/customers/${ids.cust1}/loyalty`)).status).toBe(404);

      expect((await outsider.get('/sales/orders')).body.data).toEqual([]);
      expect((await outsider.get('/pos/sales')).body.data).toEqual([]);

      // Branch scoping: cashier2 (branch BR2) cannot see BR1 register or BR1 POS sale
      expect((await cashier2.get(`/pos/registers/${ids.reg1}`)).status).toBe(404);
      expect((await cashier2.get(`/pos/sales/${ids.posSale1}`)).status).toBe(404);

      // Verify full cryptographic audit chain for company A
      const audit = app.get(AuditService);
      const chain = await audit.verifyChain(A);
      expect(chain.ok).toBe(true);
    });
  });
});
