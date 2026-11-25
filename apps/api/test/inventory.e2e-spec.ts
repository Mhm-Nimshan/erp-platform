import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/database/prisma.service';
import { PrismaClient } from '../src/generated/prisma/client';
import { AuditService } from '../src/modules/audit/audit.service';
import { PasswordService } from '../src/modules/auth/password.service';
import { seedPermissionsAndRoles } from '../src/modules/rbac/seed';

const PASSWORD = 'Correct-Horse-Battery-9';
const owner = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_MIGRATOR_URL }) });
const passwords = new PasswordService();
const email = (n: string) => `${n}@inventory.invalid`;

let app: INestApplication;
let A: string;
let B: string;
let roles: Map<string, string>;
const ids: Record<string, string> = {};

async function cleanup() {
  const users = await owner.user.findMany({ where: { email: { endsWith: '@inventory.invalid' } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const cids = (await owner.company.findMany({ where: { name: { startsWith: 'InvTest' } }, select: { id: true } })).map((c) => c.id);
  const where = { companyId: { in: cids } };

  await owner.document.deleteMany({ where });
  await owner.outboxEvent.deleteMany({ where });
  await owner.notificationDelivery.deleteMany({ where });
  await owner.notification.deleteMany({ where });
  await owner.setting.deleteMany({ where });
  await owner.stockAdjustmentLine.deleteMany({ where });
  await owner.stockAdjustment.deleteMany({ where });
  await owner.stockTransferLine.deleteMany({ where });
  await owner.stockTransfer.deleteMany({ where });
  await owner.reorderLevel.deleteMany({ where });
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
      return r.attach('file', data, { filename, contentType: 'application/octet-stream' });
    },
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
  A = (await owner.company.create({ data: { name: 'InvTest A', timezone: 'Asia/Colombo' } })).id;
  B = (await owner.company.create({ data: { name: 'InvTest B', timezone: 'Asia/Colombo' } })).id;
  ids.br1 = (await owner.branch.create({ data: { companyId: A, code: 'BR1', name: 'Colombo' } })).id;
  ids.br2 = (await owner.branch.create({ data: { companyId: A, code: 'BR2', name: 'Kandy' } })).id;
  ids.brB = (await owner.branch.create({ data: { companyId: B, code: 'HQ', name: 'B HQ' } })).id;

  await mkUser('admin', 'Company Admin');
  await mkUser('manager', 'Inventory Manager');
  await mkUser('officer', 'Warehouse Officer');
  await mkUser('br1officer', 'Warehouse Officer', { branchId: ids.br1 });
  await mkUser('cashier', 'Cashier'); // inventory.view only
  await mkUser('outsider', 'Company Admin', { company: B });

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

describe('Inventory & Warehouse (e2e)', () => {
  // ------------------------------------------------------------------ 1. Catalog
  describe('Catalog: categories, units, products, variants & barcodes', () => {
    it('enforces permissions on catalog routes', async () => {
      const unauth = await request(app.getHttpServer()).get('/api/v1/inventory/products');
      expect(unauth.status).toBe(401);

      const officer = await as('officer');
      const r1 = await officer.post('/inventory/categories', { code: 'NOPE', name: 'Nope' });
      expect(r1.status).toBe(403);

      const cashier = await as('cashier');
      const r2 = await cashier.get('/inventory/products');
      expect(r2.status).toBe(200);
    });

    it('manages category hierarchy, optimistic locking, and prevents cycles', async () => {
      const mgr = await as('manager');
      const root = await mgr.post('/inventory/categories', { code: 'ELEC', name: 'Electronics' });
      expect(root.status).toBe(201);
      ids.catRoot = root.body.data.id;

      // Duplicate code
      const dup = await mgr.post('/inventory/categories', { code: 'elec', name: 'Duplicate' });
      expect(dup.status).toBe(409);
      expect(dup.body.error.code).toBe('DUPLICATE_CODE');

      const child = await mgr.post('/inventory/categories', { code: 'LAP', name: 'Laptops', parentId: ids.catRoot });
      expect(child.status).toBe(201);
      ids.catChild = child.body.data.id;

      const grand = await mgr.post('/inventory/categories', { code: 'ULTRA', name: 'Ultrabooks', parentId: ids.catChild });
      expect(grand.status).toBe(201);
      ids.catGrand = grand.body.data.id;

      // Cycle check: root cannot become child of grandchild
      const cycle = await mgr.patch(`/inventory/categories/${ids.catRoot}`, { version: 1, parentId: ids.catGrand });
      expect(cycle.status).toBe(422);
      expect(cycle.body.error.code).toBe('CATEGORY_CYCLE');

      // Optimistic locking
      const upd = await mgr.patch(`/inventory/categories/${ids.catRoot}`, { version: 1, name: 'Consumer Electronics' });
      expect(upd.status).toBe(200);
      expect(upd.body.data.version).toBe(2);

      const stale = await mgr.patch(`/inventory/categories/${ids.catRoot}`, { version: 1, name: 'Stale' });
      expect(stale.status).toBe(409);
      expect(stale.body.error.code).toBe('VERSION_MISMATCH');

      // Tree view
      const tree = await mgr.get('/inventory/categories/tree');
      expect(tree.status).toBe(200);
      expect(tree.body.data[0].code).toBe('ELEC');
      expect(tree.body.data[0].children[0].children[0].code).toBe('ULTRA');
    });

    it('manages units and unit conversions', async () => {
      const mgr = await as('manager');
      const ea = await mgr.post('/inventory/units', { code: 'EA', name: 'Each', decimals: 0 });
      expect(ea.status).toBe(201);
      ids.uEa = ea.body.data.id;

      const box = await mgr.post('/inventory/units', { code: 'BOX', name: 'Box of 12', decimals: 0 });
      expect(box.status).toBe(201);
      ids.uBox = box.body.data.id;

      const kg = await mgr.post('/inventory/units', { code: 'KG', name: 'Kilogram', decimals: 3 });
      expect(kg.status).toBe(201);
      ids.uKg = kg.body.data.id;

      // Same unit rejected
      const same = await mgr.post('/inventory/unit-conversions', { fromUnitId: ids.uEa, toUnitId: ids.uEa, factor: '1' });
      expect(same.status).toBe(422);
      expect(same.body.error.code).toBe('SAME_UNIT');

      const conv = await mgr.post('/inventory/unit-conversions', { fromUnitId: ids.uBox, toUnitId: ids.uEa, factor: '12' });
      expect(conv.status).toBe(201);
      expect(conv.body.data.factor).toBe('12.000000');

      const dup = await mgr.post('/inventory/unit-conversions', { fromUnitId: ids.uBox, toUnitId: ids.uEa, factor: '12' });
      expect(dup.status).toBe(409);

      const list = await mgr.get('/inventory/unit-conversions');
      expect(list.status).toBe(200);
      expect(list.body.data.length).toBe(1);
    });

    it('creates products with default variant, variants, barcodes, exact barcode lookup, documents, and soft delete', async () => {
      const mgr = await as('manager');
      const p1 = await mgr.post('/inventory/products', {
        code: 'LAP-01',
        name: 'ProBook 14',
        categoryId: ids.catChild,
        unitId: ids.uEa,
        costPrice: '100.0000',
        sellingPrice: '150.0000',
        barcode: '8901234560001',
      });
      expect(p1.status).toBe(201);
      ids.prod1 = p1.body.data.id;
      expect(p1.body.data.variants.length).toBe(1);
      expect(p1.body.data.variants[0].isDefault).toBe(true);
      ids.var1 = p1.body.data.variants[0].id;

      // Second variant with override price
      const v2 = await mgr.post(`/inventory/products/${ids.prod1}/variants`, {
        sku: 'LAP-01-SLV',
        name: 'ProBook 14 Silver 16GB',
        attributes: { color: 'silver', ram: '16GB' },
        sellingPrice: '175.0000',
        barcode: '8901234560002',
      });
      expect(v2.status).toBe(201);
      ids.var1b = v2.body.data.id;
      expect(v2.body.data.effectiveCostPrice).toBe('100.0000');
      expect(v2.body.data.effectiveSellingPrice).toBe('175.0000');

      // Secondary barcode & primary promotion
      const bc = await mgr.post(`/inventory/variants/${ids.var1}/barcodes`, { code: 'ALT-BAR-01', isPrimary: true });
      expect(bc.status).toBe(201);
      ids.bcAlt = bc.body.data.id;

      // Exact barcode lookup
      const cashier = await as('cashier');
      const lookup = await cashier.get('/inventory/barcodes/8901234560002');
      expect(lookup.status).toBe(200);
      expect(lookup.body.data.variant.sku).toBe('LAP-01-SLV');
      expect(lookup.body.data.variant.effectiveSellingPrice).toBe('175.0000');

      const missingBc = await cashier.get('/inventory/barcodes/DOES-NOT-EXIST');
      expect(missingBc.status).toBe(404);

      // Non-stock-tracked service product
      const svc = await mgr.post('/inventory/products', {
        code: 'SVC-INST',
        name: 'Installation Service',
        unitId: ids.uEa,
        isStockTracked: false,
        sellingPrice: '50.0000',
      });
      expect(svc.status).toBe(201);
      ids.prodSvc = svc.body.data.id;
      ids.varSvc = svc.body.data.variants[0].id;

      // Kilogram product (3 decimals)
      const pKg = await mgr.post('/inventory/products', {
        code: 'BULK-01',
        name: 'Coffee Beans',
        unitId: ids.uKg,
        costPrice: '20.0000',
        sellingPrice: '35.0000',
      });
      expect(pKg.status).toBe(201);
      ids.varKg = pKg.body.data.variants[0].id;

      // Document attachment via registered 'product' policy
      const up = await mgr.upload(Buffer.from('%PDF-1.4\nspec sheet pdf'), 'spec.pdf', { ownerType: 'product', ownerId: ids.prod1! });
      expect(up.status).toBe(201);

      // Soft delete a disposable product and verify barcode lookup disappears
      const temp = await mgr.post('/inventory/products', {
        code: 'TEMP-01',
        name: 'Disposable',
        unitId: ids.uEa,
        barcode: 'TEMP-BC-999',
      });
      expect(temp.status).toBe(201);
      const delRes = await mgr.del(`/inventory/products/${temp.body.data.id}`);
      expect(delRes.status).toBe(200);
      expect((await mgr.get('/inventory/barcodes/TEMP-BC-999')).status).toBe(404);

      // Bad sort field returns 400
      const badSort = await mgr.get('/inventory/products?sort=nonExistent');
      expect(badSort.status).toBe(400);
    });
  });

  // ------------------------------------------------------------------ 2. Warehouses & Branch Scope
  describe('Warehouses, locations & branch scoping', () => {
    it('creates company-wide and branch-scoped warehouses and enforces branch visibility', async () => {
      const mgr = await as('manager');
      const whMain = await mgr.post('/inventory/warehouses', { code: 'MAIN', name: 'Central Warehouse' });
      expect(whMain.status).toBe(201);
      ids.whMain = whMain.body.data.id;

      const whBr1 = await mgr.post('/inventory/warehouses', { code: 'CMB', name: 'Colombo Store', branchId: ids.br1 });
      expect(whBr1.status).toBe(201);
      ids.whBr1 = whBr1.body.data.id;

      const whBr2 = await mgr.post('/inventory/warehouses', { code: 'KDY', name: 'Kandy Store', branchId: ids.br2 });
      expect(whBr2.status).toBe(201);
      ids.whBr2 = whBr2.body.data.id;

      // Locations under MAIN
      const loc = await mgr.post(`/inventory/warehouses/${ids.whMain}/locations`, { code: 'A1-01', name: 'Aisle 1 Rack 1' });
      expect(loc.status).toBe(201);
      ids.locA1 = loc.body.data.id;

      // Branch-1 scoped officer sees MAIN (company-wide) + CMB (br1), NOT KDY (br2)
      const br1 = await as('br1officer');
      const list = await br1.get('/inventory/warehouses');
      expect(list.status).toBe(200);
      const codes = (list.body.data as { code: string }[]).map((w) => w.code);
      expect(codes).toContain('MAIN');
      expect(codes).toContain('CMB');
      expect(codes).not.toContain('KDY');

      expect((await br1.get(`/inventory/warehouses/${ids.whBr2}`)).status).toBe(404);
      expect((await br1.get(`/inventory/warehouses/${ids.whBr1}`)).status).toBe(200);

      // Officer without warehouses.manage gets 403 on create
      const officer = await as('officer');
      expect((await officer.post('/inventory/warehouses', { code: 'X', name: 'X' })).status).toBe(403);
    });
  });

  // ------------------------------------------------------------------ 3. Stock Movements & Weighted Average Cost
  describe('Stock ledger, weighted-average cost & business rules', () => {
    it('computes exact weighted average cost on receipts, issues at avgCost, and enforces idempotency & unit decimals', async () => {
      const officer = await as('officer');

      // Receive 10 @ 100.0000
      const r1 = await officer.post('/inventory/stock/receive', {
        variantId: ids.var1,
        warehouseId: ids.whMain,
        locationId: ids.locA1,
        qty: '10',
        unitCost: '100.0000',
        movementType: 'opening',
        refType: 'opening_balance',
        refId: 'OPEN-1',
        lineRef: 'line-1',
      });
      expect(r1.status).toBe(201);
      expect(r1.body.data.balance.qtyOnHand).toBe('10.0000');
      expect(r1.body.data.balance.avgCost).toBe('100.0000');
      expect(r1.body.data.idempotent).toBe(false);

      // Idempotent retry with same lineRef does NOT double-post
      const retry = await officer.post('/inventory/stock/receive', {
        variantId: ids.var1,
        warehouseId: ids.whMain,
        qty: '10',
        unitCost: '100.0000',
        movementType: 'opening',
        refType: 'opening_balance',
        refId: 'OPEN-1',
        lineRef: 'line-1',
      });
      expect(retry.status).toBe(201);
      expect(retry.body.data.idempotent).toBe(true);
      expect(retry.body.data.balance.qtyOnHand).toBe('10.0000');

      // Receive 20 @ 130.0000 -> weighted avg = (10*100 + 20*130)/30 = 120.0000
      const r2 = await officer.post('/inventory/stock/receive', {
        variantId: ids.var1,
        warehouseId: ids.whMain,
        qty: '20',
        unitCost: '130.0000',
        refType: 'grn',
        refId: 'GRN-1',
      });
      expect(r2.status).toBe(201);
      expect(r2.body.data.balance.qtyOnHand).toBe('30.0000');
      expect(r2.body.data.balance.avgCost).toBe('120.0000');

      // Issue 5 -> posts at 120.0000, balance = 25, avgCost stays 120.0000
      const iss = await officer.post('/inventory/stock/issue', {
        variantId: ids.var1,
        warehouseId: ids.whMain,
        qty: '5',
        refType: 'sales_dispatch',
        refId: 'DO-1',
      });
      expect(iss.status).toBe(201);
      expect(iss.body.data.ledger.unitCost).toBe('120.0000');
      expect(iss.body.data.ledger.qtyChange).toBe('-5.0000');
      expect(iss.body.data.balance.qtyOnHand).toBe('25.0000');
      expect(iss.body.data.balance.avgCost).toBe('120.0000');

      // Rejects fractional qty for EA (decimals=0)
      const badPrec = await officer.post('/inventory/stock/receive', {
        variantId: ids.var1,
        warehouseId: ids.whMain,
        qty: '1.5',
        unitCost: '100',
        refType: 'grn',
        refId: 'GRN-BAD',
      });
      expect(badPrec.status).toBe(422);
      expect(badPrec.body.error.code).toBe('INVALID_QUANTITY_PRECISION');

      // Accepts 3 decimals for KG
      const kgRecv = await officer.post('/inventory/stock/receive', {
        variantId: ids.varKg,
        warehouseId: ids.whMain,
        qty: '2.375',
        unitCost: '20.0000',
        refType: 'grn',
        refId: 'GRN-KG-1',
      });
      expect(kgRecv.status).toBe(201);
      expect(kgRecv.body.data.balance.qtyOnHand).toBe('2.3750');

      // Rejects non-stock-tracked product
      const svcRecv = await officer.post('/inventory/stock/receive', {
        variantId: ids.varSvc,
        warehouseId: ids.whMain,
        qty: '1',
        unitCost: '10',
        refType: 'grn',
        refId: 'GRN-SVC',
      });
      expect(svcRecv.status).toBe(422);
      expect(svcRecv.body.error.code).toBe('PRODUCT_NOT_STOCK_TRACKED');

      // Cannot soft-delete product that has stock on hand
      const mgr = await as('manager');
      const delWithStock = await mgr.del(`/inventory/products/${ids.prod1}`);
      expect(delWithStock.status).toBe(409);
      expect(delWithStock.body.error.code).toBe('PRODUCT_HAS_STOCK');

      // Refuses negative stock by default
      const overIssue = await officer.post('/inventory/stock/issue', {
        variantId: ids.var1,
        warehouseId: ids.whMain,
        qty: '26',
        refType: 'sales_dispatch',
        refId: 'DO-OVER',
      });
      expect(overIssue.status).toBe(409);
      expect(overIssue.body.error.code).toBe('INSUFFICIENT_STOCK');
    });
  });

  // ------------------------------------------------------------------ 4. Reservations & Race Protection
  describe('Reservations and concurrent stock race protection', () => {
    it('reserves, blocks excess issue, partially releases, and consumes reservations', async () => {
      const officer = await as('officer');
      // var1 @ whMain currently has 25 on hand, 0 reserved
      const resv = await officer.post('/inventory/stock/reservations', {
        variantId: ids.var1,
        warehouseId: ids.whMain,
        qty: '15',
        refType: 'sales_order',
        refId: 'SO-100',
      });
      expect(resv.status).toBe(201);
      const resId = resv.body.data.reservation.id as string;
      expect(resv.body.data.balance.qtyReserved).toBe('15.0000');
      expect(resv.body.data.balance.qtyAvailable).toBe('10.0000');

      // Cannot issue 11 when only 10 available
      const blocked = await officer.post('/inventory/stock/issue', {
        variantId: ids.var1,
        warehouseId: ids.whMain,
        qty: '11',
        refType: 'pos',
        refId: 'POS-1',
      });
      expect(blocked.status).toBe(409);
      expect(blocked.body.error.code).toBe('INSUFFICIENT_STOCK');

      // Partial release of 5
      const rel = await officer.post(`/inventory/stock/reservations/${resId}/release`, { qty: '5' });
      expect(rel.status).toBe(200);
      expect(rel.body.data.reservation.qtyOpen).toBe('10.0000');
      expect(rel.body.data.reservation.status).toBe('active');
      expect(rel.body.data.balance.qtyReserved).toBe('10.0000');

      // Consume remaining 10 -> onHand drops 25 -> 15, reserved drops 10 -> 0
      const cons = await officer.post(`/inventory/stock/reservations/${resId}/consume`, {});
      expect(cons.status).toBe(200);
      expect(cons.body.data.reservation.status).toBe('fulfilled');
      expect(cons.body.data.balance.qtyOnHand).toBe('15.0000');
      expect(cons.body.data.balance.qtyReserved).toBe('0.0000');
    });

    it('serialises concurrent issue & reserve requests under row locks so stock never goes negative', async () => {
      const officer = await as('officer');
      // Seed var1b @ whBr1 with exactly 5 units
      const seed = await officer.post('/inventory/stock/receive', {
        variantId: ids.var1b,
        warehouseId: ids.whBr1,
        qty: '5',
        unitCost: '80.0000',
        refType: 'opening_balance',
        refId: 'RACE-SEED',
      });
      expect(seed.status).toBe(201);

      // Fire 8 concurrent requests each trying to take/reserve 3 units (at most 1 can succeed!)
      const clients = await Promise.all(Array.from({ length: 8 }, () => as('officer')));
      const responses = await Promise.all(
        clients.map((c, idx) =>
          idx % 2 === 0
            ? c.post('/inventory/stock/issue', {
                variantId: ids.var1b,
                warehouseId: ids.whBr1,
                qty: '3',
                refType: 'race_issue',
                refId: `RI-${idx}`,
              })
            : c.post('/inventory/stock/reservations', {
                variantId: ids.var1b,
                warehouseId: ids.whBr1,
                qty: '3',
                refType: 'race_reserve',
                refId: `RR-${idx}`,
              }),
        ),
      );

      const succeeded = responses.filter((r) => r.status === 201);
      const conflicted = responses.filter((r) => r.status === 409 && r.body.error.code === 'INSUFFICIENT_STOCK');
      expect(succeeded.length).toBe(1);
      expect(conflicted.length).toBe(7);

      const bal = await owner.stockBalance.findUniqueOrThrow({
        where: { variantId_warehouseId: { variantId: ids.var1b!, warehouseId: ids.whBr1! } },
      });
      expect(bal.qtyOnHand.minus(bal.qtyReserved).toNumber()).toBe(2);
    });
  });

  // ------------------------------------------------------------------ 5. Append-Only DB Enforcement
  describe('Append-only stock_ledger enforcement', () => {
    it('blocks UPDATE via DB trigger even for owner, and blocks DELETE for application role', async () => {
      const row = await owner.stockLedger.findFirstOrThrow({ where: { companyId: A } });
      await expect(
        owner.$executeRaw`UPDATE stock_ledger SET qty_change = 999 WHERE id = ${row.id}::uuid`,
      ).rejects.toThrow(/append-only/i);

      const prismaApp = app.get(PrismaService);
      await expect(
        prismaApp.withTenant({ companyId: A }, (tx) =>
          tx.$executeRaw`DELETE FROM stock_ledger WHERE id = ${row.id}::uuid`,
        ),
      ).rejects.toThrow();
    });
  });

  // ------------------------------------------------------------------ 6. Two-Step Transfers
  describe('Two-step stock transfers', () => {
    it('dispatches from source, preserves weighted average cost on receive, and blocks invalid transitions', async () => {
      const officer = await as('officer');
      // var1 @ whMain has qty=15, avgCost=120.0000
      const created = await officer.post('/inventory/transfers', {
        fromWarehouseId: ids.whMain,
        toWarehouseId: ids.whBr2,
        note: 'Replenish Kandy store',
        lines: [{ variantId: ids.var1, qty: '4' }],
      });
      expect(created.status).toBe(201);
      expect(created.body.data.transferNo).toMatch(/^TRF-/);
      expect(created.body.data.status).toBe('draft');
      ids.trf1 = created.body.data.id;

      // Update draft qty from 4 -> 5
      const upd = await officer.patch(`/inventory/transfers/${ids.trf1}`, {
        version: 1,
        lines: [{ variantId: ids.var1, qty: '5' }],
      });
      expect(upd.status).toBe(200);
      expect(upd.body.data.version).toBe(2);

      // Dispatch -> in_transit; unitCost locked to 120.0000; whMain drops 15 -> 10
      const disp = await officer.post(`/inventory/transfers/${ids.trf1}/dispatch`, { version: 2 });
      expect(disp.status).toBe(200);
      expect(disp.body.data.status).toBe('in_transit');
      expect(disp.body.data.lines[0].unitCost).toBe('120.0000');

      // Cannot cancel once in_transit
      const badCancel = await officer.post(`/inventory/transfers/${ids.trf1}/cancel`, {});
      expect(badCancel.status).toBe(409);
      expect(badCancel.body.error.code).toBe('INVALID_STATE');

      // Receive at whBr2 -> whBr2 gets 5 @ 120.0000
      const recv = await officer.post(`/inventory/transfers/${ids.trf1}/receive`, {});
      expect(recv.status).toBe(200);
      expect(recv.body.data.status).toBe('received');

      // Double receive rejected
      expect((await officer.post(`/inventory/transfers/${ids.trf1}/receive`, {})).status).toBe(409);

      const destBal = await owner.stockBalance.findUniqueOrThrow({
        where: { variantId_warehouseId: { variantId: ids.var1!, warehouseId: ids.whBr2! } },
      });
      expect(destBal.qtyOnHand.toFixed(4)).toBe('5.0000');
      expect(destBal.avgCost.toFixed(4)).toBe('120.0000');

      // Cancel works on draft transfer
      const draft2 = await officer.post('/inventory/transfers', {
        fromWarehouseId: ids.whMain,
        toWarehouseId: ids.whBr1,
        lines: [{ variantId: ids.var1, qty: '1' }],
      });
      expect(draft2.status).toBe(201);
      const cancelled = await officer.post(`/inventory/transfers/${draft2.body.data.id}/cancel`, {});
      expect(cancelled.status).toBe(200);
      expect(cancelled.body.data.status).toBe('cancelled');
    });
  });

  // ------------------------------------------------------------------ 7. Adjustments (Direct & Workflow)
  describe('Stock adjustments (direct approval and workflow approval)', () => {
    it('supports direct approval without workflow and workflow-driven approval with outbox events', async () => {
      const officer = await as('officer');
      const mgr = await as('manager');
      const admin = await as('admin');

      // --- Part A: Direct approval (no workflow defined yet) ---
      const adj1 = await officer.post('/inventory/adjustments', {
        warehouseId: ids.whMain,
        reason: 'found',
        note: 'Found 2 extra units during shelf check',
        lines: [{ variantId: ids.var1, qtyChange: '2', unitCost: '120.0000' }],
      });
      expect(adj1.status).toBe(201);
      expect(adj1.body.data.adjustmentNo).toMatch(/^ADJ-/);
      const adj1Id = adj1.body.data.id as string;

      // Officer lacks inventory.adjust.approve -> submit moves to pending_approval
      const sub1 = await officer.post(`/inventory/adjustments/${adj1Id}/submit`, {});
      expect(sub1.status).toBe(200);
      expect(sub1.body.data.status).toBe('pending_approval');

      // Officer cannot approve directly (403)
      expect((await officer.post(`/inventory/adjustments/${adj1Id}/approve`, {})).status).toBe(403);

      // Manager approves directly -> posted; whMain var1 increases 10 -> 12
      const app1 = await mgr.post(`/inventory/adjustments/${adj1Id}/approve`, {});
      expect(app1.status).toBe(200);
      expect(app1.body.data.status).toBe('posted');
      expect(app1.body.data.postedAt).toBeTruthy();

      // --- Part B: Workflow approval ---
      const wfDef = await admin.post('/workflows/definitions', {
        entityType: 'stock_adjustment',
        name: 'Stock Adjustment Approval',
        steps: [{ name: 'Inventory Manager Approval', approverType: 'user', approverId: ids.manager }],
      });
      expect(wfDef.status).toBe(201);

      const adj2 = await officer.post('/inventory/adjustments', {
        warehouseId: ids.whMain,
        reason: 'damage',
        note: 'Water damage on 2 units',
        lines: [{ variantId: ids.var1, qtyChange: '-2' }],
      });
      expect(adj2.status).toBe(201);
      const adj2Id = adj2.body.data.id as string;

      const sub2 = await officer.post(`/inventory/adjustments/${adj2Id}/submit`, {});
      expect(sub2.status).toBe(200);
      expect(sub2.body.data.status).toBe('pending_approval');
      const wfInstId = sub2.body.data.workflowInstanceId as string;
      expect(wfInstId).toBeTruthy();

      // Direct /approve is blocked when workflow is attached
      const bypass = await mgr.post(`/inventory/adjustments/${adj2Id}/approve`, {});
      expect(bypass.status).toBe(409);
      expect(bypass.body.error.code).toBe('WORKFLOW_REQUIRED');

      // Manager approves via workflow engine -> adjustment posts in same tx!
      const wfAct = await mgr.post(`/workflows/instances/${wfInstId}/act`, { decision: 'approve', comment: 'Verified' });
      expect(wfAct.status).toBe(200);

      const adj2After = await officer.get(`/inventory/adjustments/${adj2Id}`);
      expect(adj2After.status).toBe(200);
      expect(adj2After.body.data.status).toBe('posted');

      // Outbox events published for both posted adjustments
      const outboxEvents = await owner.outboxEvent.findMany({
        where: { companyId: A, type: 'inventory.adjustment.posted' },
      });
      expect(outboxEvents.length).toBe(2);

      // Workflow rejection leaves adjustment rejected and stock untouched
      const adj3 = await officer.post('/inventory/adjustments', {
        warehouseId: ids.whMain,
        reason: 'loss',
        lines: [{ variantId: ids.var1, qtyChange: '-1' }],
      });
      const sub3 = await officer.post(`/inventory/adjustments/${adj3.body.data.id}/submit`, {});
      const wfRej = await mgr.post(`/workflows/instances/${sub3.body.data.workflowInstanceId}/act`, {
        decision: 'reject',
        comment: 'Recount needed',
      });
      expect(wfRej.status).toBe(200);
      const adj3After = await officer.get(`/inventory/adjustments/${adj3.body.data.id}`);
      expect(adj3After.body.data.status).toBe('rejected');
    });
  });

  // ------------------------------------------------------------------ 8. Low-Stock Notifications, Outbox & Reports
  describe('Low-stock alerts, valuation report & ledger reconciliation', () => {
    it('emits notification & outbox event when stock drops to/below reorder level, and reports valuation with zero drift', async () => {
      const admin = await as('admin');
      const mgr = await as('manager');
      const officer = await as('officer');

      // Configure low-stock notification recipient
      const setNotify = await admin.put('/settings/inventory.lowStockNotifyUserIds', { value: [ids.manager] });
      expect(setNotify.status).toBe(200);

      // Configure reorder level = 8 for var1 @ whMain (currently qtyOnHand = 10)
      const rl = await mgr.post('/inventory/reorder-levels', {
        variantId: ids.var1,
        warehouseId: ids.whMain,
        reorderLevel: '8',
        reorderQty: '20',
      });
      expect(rl.status).toBe(201);

      // Issue 3 units -> drops 10 -> 7 (<= 8) -> triggers low-stock notification & outbox event!
      const iss = await officer.post('/inventory/stock/issue', {
        variantId: ids.var1,
        warehouseId: ids.whMain,
        qty: '3',
        refType: 'pos',
        refId: 'POS-LOW-1',
      });
      expect(iss.status).toBe(201);
      expect(iss.body.data.balance.qtyOnHand).toBe('7.0000');

      // Verify manager notification
      const notifs = await mgr.get('/notifications');
      expect(notifs.status).toBe(200);
      const lowNotif = (notifs.body.data as { type: string; body: string }[]).find((n) => n.type === 'inventory.low_stock');
      expect(lowNotif).toBeTruthy();
      expect(lowNotif!.body).toContain('ProBook 14');

      // Verify outbox event
      const lowEvents = await owner.outboxEvent.findMany({ where: { companyId: A, type: 'inventory.low_stock' } });
      expect(lowEvents.length).toBeGreaterThanOrEqual(1);

      // Low-stock report includes var1 @ whMain with deficit 1.0000
      const lowRep = await mgr.get(`/inventory/reports/low-stock?warehouseId=${ids.whMain}`);
      expect(lowRep.status).toBe(200);
      const item = (lowRep.body.data as { variant: { id: string }; deficit: string; reorderQty: string }[]).find(
        (x) => x.variant.id === ids.var1,
      );
      expect(item).toBeTruthy();
      expect(item!.deficit).toBe('1.0000');
      expect(item!.reorderQty).toBe('20.0000');

      // Valuation report
      const valRep = await mgr.get('/inventory/reports/valuation');
      expect(valRep.status).toBe(200);
      expect(Number(valRep.body.data.totalValue)).toBeGreaterThan(0);
      expect(valRep.body.data.byWarehouse.length).toBeGreaterThanOrEqual(2);

      // Reconciliation report: zero drift across all balances & reservations!
      const rec = await mgr.get('/inventory/reports/reconcile');
      expect(rec.status).toBe(200);
      expect(rec.body.data.ok).toBe(true);
      expect(rec.body.data.drifts).toEqual([]);
      expect(rec.body.data.checked).toBeGreaterThan(0);
    });
  });

  // ------------------------------------------------------------------ 9. Isolation & Audit Chain
  describe('Cross-company isolation & audit chain integrity', () => {
    it('completely isolates tenants (404 / empty lists) and maintains a valid audit hash chain', async () => {
      const outsider = await as('outsider');

      expect((await outsider.get(`/inventory/categories/${ids.catRoot}`)).status).toBe(404);
      expect((await outsider.get(`/inventory/products/${ids.prod1}`)).status).toBe(404);
      expect((await outsider.get('/inventory/barcodes/8901234560002')).status).toBe(404);
      expect((await outsider.get(`/inventory/warehouses/${ids.whMain}`)).status).toBe(404);
      expect((await outsider.get(`/inventory/transfers/${ids.trf1}`)).status).toBe(404);

      const bProds = await outsider.get('/inventory/products');
      expect(bProds.status).toBe(200);
      expect(bProds.body.data).toEqual([]);

      const bBalances = await outsider.get('/inventory/stock/balances');
      expect(bBalances.status).toBe(200);
      expect(bBalances.body.data).toEqual([]);

      const audit = app.get(AuditService);
      const chain = await audit.verifyChain(A);
      expect(chain.ok).toBe(true);
    });
  });
});
