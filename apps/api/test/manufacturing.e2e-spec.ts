import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createOwnerClient } from '../src/database/owner-client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { AuditService } from '../src/modules/audit/audit.service';
import { PasswordService } from '../src/modules/auth/password.service';
import { ManufacturingModule } from '../src/modules/manufacturing/manufacturing.module';
import { seedPermissionsAndRoles } from '../src/modules/rbac/seed';
import { asOwner } from './trigger-tools';

const PASSWORD = 'Correct-Horse-Battery-9';
const owner = createOwnerClient();
const passwords = new PasswordService();
const email = (n: string) => `${n.toLowerCase()}@manufacturing.invalid`;

let app: INestApplication;
let A: string;
let B: string;
let roles: Map<string, string>;
const ids: Record<string, string> = {};

async function cleanup() {
  const users = await owner.user.findMany({
    where: { email: { endsWith: '@manufacturing.invalid' } },
    select: { id: true },
  });
  const uids = users.map((u) => u.id);
  const cids = (
    await owner.company.findMany({ where: { name: { startsWith: 'MfgTest' } }, select: { id: true } })
  ).map((c) => c.id);
  const where = { companyId: { in: cids } };

  // Manufacturing tables first (FK order)
  await owner.manufacturingTransfer.deleteMany({ where });
  await owner.workOrderCost.deleteMany({ where });
  await owner.workOrderMaterial.deleteMany({ where });
  await owner.workOrder.deleteMany({ where });
  await owner.bomCostItem.deleteMany({ where });
  await owner.bomLine.deleteMany({ where });
  await owner.billOfMaterial.deleteMany({ where });
  await owner.mfgConfigVersion.deleteMany({ where });
  await owner.mfgDepartment.deleteMany({ where });

  // Inventory & platform tables for MfgTest companies
  await owner.outboxEvent.deleteMany({ where });
  await owner.notificationDelivery.deleteMany({ where });
  await owner.notification.deleteMany({ where });
  await owner.setting.deleteMany({ where });
  await owner.stockTransferLine.deleteMany({ where });
  await owner.stockTransfer.deleteMany({ where });
  await owner.stockReservation.deleteMany({ where });
  await asOwner('stock_ledger', () => owner.stockLedger.deleteMany({ where }));
  await owner.stockBalance.deleteMany({ where });
  await owner.warehouseLocation.deleteMany({ where });
  await owner.warehouse.deleteMany({ where });
  await owner.barcode.deleteMany({ where });
  await owner.productVariant.deleteMany({ where });
  await owner.product.deleteMany({ where });
  await owner.unit.deleteMany({ where });
  await owner.productCategory.updateMany({ where, data: { parentId: null } });
  await owner.productCategory.deleteMany({ where });
  await owner.numberSequence.deleteMany({ where });
  await owner.numberSequenceConfig.deleteMany({ where });
  await owner.userSession.deleteMany({ where: { userId: { in: uids } } });
  await owner.userRoleAssignment.deleteMany({
    where: { OR: [{ userId: { in: uids } }, { companyId: { in: cids } }] },
  });
  await owner.user.deleteMany({ where: { id: { in: uids } } });
  await owner.branch.deleteMany({ where });
  await owner.company.deleteMany({ where: { id: { in: cids } } });
}

async function mkUser(name: string, role: string, opts: { company?: string; branchId?: string } = {}) {
  const u = await owner.user.create({
    data: { email: email(name), fullName: name, passwordHash: await passwords.hash(PASSWORD) },
  });
  await owner.userRoleAssignment.create({
    data: {
      userId: u.id,
      roleId: roles.get(role)!,
      companyId: opts.company ?? A,
      branchId: opts.branchId ?? null,
    },
  });
  ids[name] = u.id;
  return u.id;
}

async function as(who: string) {
  const agent = request.agent(app.getHttpServer());
  const res = await agent.post('/api/v1/auth/login').send({ email: email(who), password: PASSWORD });
  expect(res.status).toBe(200);
  const csrf = /(?:^|; )erp_csrf=([^;]*)/.exec((res.headers["set-cookie"] as unknown as string[]).join("; "))![1]!;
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
  A = (await owner.company.create({ data: { name: 'MfgTest A', timezone: 'Asia/Colombo' } })).id;
  B = (await owner.company.create({ data: { name: 'MfgTest B', timezone: 'Asia/Colombo' } })).id;

  ids.brFactory = (await owner.branch.create({ data: { companyId: A, code: 'FAC', name: 'Colombo Factory' } })).id;
  ids.brRetail = (await owner.branch.create({ data: { companyId: A, code: 'RET', name: 'Kandy Retail' } })).id;
  ids.brB = (await owner.branch.create({ data: { companyId: B, code: 'HQ', name: 'Company B HQ' } })).id;

  await mkUser('admin', 'Company Admin');
  await mkUser('manager', 'Inventory Manager'); // manufacturing.view, manufacturing.bom.manage, manufacturing.orders.manage
  await mkUser('officer', 'Warehouse Officer'); // manufacturing.view, manufacturing.orders.manage (NO bom.manage)
  await mkUser('retOfficer', 'Warehouse Officer', { branchId: ids.brRetail }); // branch-scoped to Kandy Retail
  await mkUser('cashier', 'Cashier'); // no manufacturing permissions
  await mkUser('outsider', 'Company Admin', { company: B });

  const mod = await Test.createTestingModule({ imports: [AppModule, ManufacturingModule] }).compile();
  app = mod.createNestApplication();
  configureApp(app, ['http://localhost:3000']);
  await app.init();
});

afterAll(async () => {
  await cleanup();
  await app?.close();
  await owner.$disconnect();
});

describe('Manufacturing module (e2e)', () => {
  // ------------------------------------------------------------------ 1. Setup Inventory Fixtures
  describe('Fixture setup (products, warehouses & opening raw material stock)', () => {
    it('creates raw materials, finished good, warehouses across branches, and receives raw stock', async () => {
      const mgr = await as('manager');

      const uKg = await mgr.post('/inventory/units', { code: 'KG', name: 'Kilogram', decimals: 3 });
      expect(uKg.status).toBe(201);
      ids.uKg = uKg.body.data.id;

      const uEa = await mgr.post('/inventory/units', { code: 'EA', name: 'Each', decimals: 0 });
      expect(uEa.status).toBe(201);
      ids.uEa = uEa.body.data.id;

      // Raw material 1: Timber (cost 10.00/kg)
      const pTimber = await mgr.post('/inventory/products', {
        code: 'RM-TIMBER',
        productType: 'raw_material',
        name: 'Oak Timber',
        unitId: ids.uKg,
        costPrice: '10.0000',
        sellingPrice: '15.0000',
      });
      expect(pTimber.status).toBe(201);
      ids.vTimber = pTimber.body.data.variants[0].id;

      // Raw material 2: Screws (cost 0.50/ea)
      const pScrew = await mgr.post('/inventory/products', {
        code: 'RM-SCREW',
        productType: 'raw_material',
        name: 'Steel Screws',
        unitId: ids.uEa,
        costPrice: '0.5000',
        sellingPrice: '1.0000',
      });
      expect(pScrew.status).toBe(201);
      ids.vScrew = pScrew.body.data.variants[0].id;

      // Finished good: Wooden Chair
      const pChair = await mgr.post('/inventory/products', {
        code: 'FG-CHAIR',
        name: 'Oak Dining Chair',
        unitId: ids.uEa,
        costPrice: '0.0000',
        sellingPrice: '100.0000',
      });
      expect(pChair.status).toBe(201);
      ids.vChair = pChair.body.data.variants[0].id;

      // Warehouses:
      // 1) Factory Raw Materials WH (Colombo Factory branch)
      const whRaw = await mgr.post('/inventory/warehouses', {
        code: 'WH-RAW',
        name: 'Factory Raw Store',
        branchId: ids.brFactory,
      });
      expect(whRaw.status).toBe(201);
      ids.whRaw = whRaw.body.data.id;

      // 2) Factory Finished Goods WH (Colombo Factory branch)
      const whFg = await mgr.post('/inventory/warehouses', {
        code: 'WH-FG',
        name: 'Factory Finished Store',
        branchId: ids.brFactory,
      });
      expect(whFg.status).toBe(201);
      ids.whFg = whFg.body.data.id;

      // 3) Central Distribution WH (Colombo Factory branch - inter-warehouse same branch)
      const whDist = await mgr.post('/inventory/warehouses', {
        code: 'WH-DIST',
        name: 'Central Distribution',
        branchId: ids.brFactory,
      });
      expect(whDist.status).toBe(201);
      ids.whDist = whDist.body.data.id;

      // 4) Kandy Retail Store WH (Kandy Retail branch - inter-branch)
      const whRetail = await mgr.post('/inventory/warehouses', {
        code: 'WH-KANDY',
        name: 'Kandy Retail Store',
        branchId: ids.brRetail,
      });
      expect(whRetail.status).toBe(201);
      ids.whRetail = whRetail.body.data.id;

      // Receive opening raw materials into WH-RAW:
      // 500 kg Timber @ 12.00 (different from variant default 10.00 so we prove live stock avgCost is used!)
      const r1 = await mgr.post('/inventory/stock/receive', {
        variantId: ids.vTimber,
        warehouseId: ids.whRaw,
        qty: '500',
        unitCost: '12.0000',
        movementType: 'opening',
        refType: 'opening',
        refId: 'OPEN-MFG-1',
      });
      expect(r1.status).toBe(201);

      // 2000 Screws @ 0.50
      const r2 = await mgr.post('/inventory/stock/receive', {
        variantId: ids.vScrew,
        warehouseId: ids.whRaw,
        qty: '2000',
        unitCost: '0.5000',
        movementType: 'opening',
        refType: 'opening',
        refId: 'OPEN-MFG-2',
      });
      expect(r2.status).toBe(201);
    });
  });

  // ------------------------------------------------------------------ 2. Permissions & BOM CRUD
  describe('Permissions & Bills of Materials (BOM)', () => {
    it('enforces authentication and permissions across BOM and work-order routes', async () => {
      const unauth = await request(app.getHttpServer()).get('/api/v1/manufacturing/boms');
      expect(unauth.status).toBe(401);

      const cashier = await as('cashier');
      expect((await cashier.get('/manufacturing/boms')).status).toBe(403);
      expect((await cashier.get('/manufacturing/work-orders')).status).toBe(403);
      expect((await cashier.get('/manufacturing/transfers')).status).toBe(403);
      expect((await cashier.get('/manufacturing/reports/costing')).status).toBe(403);

      // Warehouse Officer has manufacturing.view & manufacturing.orders.manage, NOT manufacturing.bom.manage
      const officer = await as('officer');
      expect((await officer.get('/manufacturing/boms')).status).toBe(200);
      const deniedBom = await officer.post('/manufacturing/boms', {
        name: 'Forbidden BOM',
        finishedVariantId: ids.vChair,
        lines: [{ componentVariantId: ids.vTimber, qtyRequired: '2' }],
      });
      expect(deniedBom.status).toBe(403);
    });

    it('rejects self-component BOM, creates BOM with default margin from settings, estimates live cost/margin, and enforces optimistic locking', async () => {
      const mgr = await as('manager');

      // Self-component rejected with 422 SELF_COMPONENT
      const selfRes = await mgr.post('/manufacturing/boms', {
        name: 'Recursive Chair',
        finishedVariantId: ids.vChair,
        lines: [{ componentVariantId: ids.vChair, qtyRequired: '1' }],
      });
      expect(selfRes.status).toBe(422);
      expect(selfRes.body.error.code).toBe('SELF_COMPONENT');

      // Create BOM: 1 Oak Chair requires 5 kg Timber (0% scrap -> 5 * 12 = 60) + 20 Screws (0% scrap -> 20 * 0.50 = 10)
      // Material cost / unit = 70.0000
      // Additional costs: Labour 15.00 per_unit + Machine setup 50.00 per_batch (outputQty=1 => 50/unit, wait let's set outputQty=10 -> 50/10 = 5/unit!)
      // Let's make BOM outputQty = 10 chairs per standard batch:
      //   Timber: 50 kg per 10 chairs (5 kg/chair @ 12 = 60/chair)
      //   Screws: 200 ea per 10 chairs (20 ea/chair @ 0.50 = 10/chair)
      //   Labour: 15.00 per_unit
      //   Machine setup: 50.00 per_batch (= 5.00 per unit for outputQty 10)
      //   Total unit cost = 70 + 20 = 90.0000
      //   Default marginValue omitted -> defaults from manufacturing.defaultMarginPercent (20%)
      //   unitMargin = 90 * 20% = 18.0000 -> suggestedSellingPrice = 108.0000
      const created = await mgr.post('/manufacturing/boms', {
        name: 'Oak Dining Chair Standard BOM',
        finishedVariantId: ids.vChair,
        outputQty: '10',
        lines: [
          { componentVariantId: ids.vTimber, qtyRequired: '50', scrapPercent: '0' },
          { componentVariantId: ids.vScrew, qtyRequired: '200', scrapPercent: '0' },
        ],
        costItems: [
          { costType: 'labour', description: 'Carpentry labour', amount: '15.0000', basis: 'per_unit' },
          { costType: 'machine', description: 'CNC router setup', amount: '50.0000', basis: 'per_batch' },
        ],
      });
      expect(created.status).toBe(201);
      const bom = created.body.data;
      ids.bomChair = bom.id;
      expect(bom.code).toMatch(/^BOM-\d{5}$/);
      expect(bom.marginType).toBe('percent');
      expect(bom.marginValue).toBe('20.0000');
      expect(bom.estimate.materialCostPerUnit).toBe('70.0000');
      expect(bom.estimate.additionalCostPerUnit).toBe('20.0000');
      expect(bom.estimate.totalUnitCost).toBe('90.0000');
      expect(bom.estimate.unitMargin).toBe('18.0000');
      expect(bom.estimate.suggestedSellingPrice).toBe('108.0000');
      // 18 / 108 * 100 = 16.6667%
      expect(bom.estimate.effectiveMarginPercent).toBe('16.6667');

      // Update BOM with optimistic lock check
      const upd = await mgr.patch(`/manufacturing/boms/${ids.bomChair}`, {
        version: 1,
        marginValue: '25.0000',
      });
      expect(upd.status).toBe(200);
      expect(upd.body.data.version).toBe(2);
      expect(upd.body.data.estimate.unitMargin).toBe('22.5000');
      expect(upd.body.data.estimate.suggestedSellingPrice).toBe('112.5000');

      const stale = await mgr.patch(`/manufacturing/boms/${ids.bomChair}`, {
        version: 1,
        name: 'Stale overwrite',
      });
      expect(stale.status).toBe(409);
      expect(stale.body.error.code).toBe('VERSION_MISMATCH');

      // Paginated list with search & filter
      const list = await mgr.get(`/manufacturing/boms?search=Oak&finishedVariantId=${ids.vChair}&isActive=true`);
      expect(list.status).toBe(200);
      expect(list.body.data.length).toBe(1);
      expect(list.body.data[0].id).toBe(ids.bomChair);
    });
  });

  // ------------------------------------------------------------------ 3. Work Order Lifecycle, Costs, Margin & Stock
  describe('Work Orders: lifecycle, material issue, costs, margin & completion', () => {
    it('executes full production run, adjusts costs & margin, receives finished goods at exact unit cost, updates variant price, and emits outbox event', async () => {
      const mgr = await as('manager');

      // Create Work Order for 20 chairs (2 standard batches of outputQty=10)
      // Scaled materials: 100 kg Timber, 400 Screws
      // Copied costs:
      //   Labour: 15/unit -> computedTotal = 300.0000
      //   CNC setup: 50/batch * (20/10) = 100.0000 flat batch
      const createWo = await mgr.post('/manufacturing/work-orders', {
        bomId: ids.bomChair,
        sourceWarehouseId: ids.whRaw,
        destinationWarehouseId: ids.whFg,
        plannedQty: '20',
        plannedStartDate: '2026-06-01',
        plannedEndDate: '2026-06-05',
        batchNo: 'BATCH-CH-01',
      });
      expect(createWo.status).toBe(201);
      const wo = createWo.body.data;
      ids.wo1 = wo.id;
      expect(wo.workOrderNo).toMatch(/^WO-\d{4}-\d{5}$/);
      expect(wo.status).toBe('draft');
      expect(wo.branchId).toBe(ids.brFactory);
      expect(wo.materials.length).toBe(2);
      const timberMat = wo.materials.find((m: { componentVariantId: string }) => m.componentVariantId === ids.vTimber);
      const screwMat = wo.materials.find((m: { componentVariantId: string }) => m.componentVariantId === ids.vScrew);
      expect(timberMat.plannedQty).toBe('100.0000');
      expect(screwMat.plannedQty).toBe('400.0000');
      expect(wo.additionalCost).toBe('400.0000');

      // Cannot complete draft work order
      const badComplete = await mgr.post(`/manufacturing/work-orders/${ids.wo1}/complete`, { version: 1 });
      expect(badComplete.status).toBe(409);
      expect(badComplete.body.error.code).toBe('INVALID_STATE');

      // Release (draft -> released, version 1 -> 2)
      const rel = await mgr.post(`/manufacturing/work-orders/${ids.wo1}/release`, { version: 1 });
      expect(rel.status).toBe(200);
      expect(rel.body.data.status).toBe('released');
      expect(rel.body.data.version).toBe(2);

      // Completing without issuing materials (and autoIssueMaterials omitted) fails with 409 MATERIALS_NOT_ISSUED
      const noMat = await mgr.post(`/manufacturing/work-orders/${ids.wo1}/complete`, { version: 2 });
      expect(noMat.status).toBe(409);
      expect(noMat.body.error.code).toBe('MATERIALS_NOT_ISSUED');

      // Issue raw materials (released -> in_progress, version 2 -> 3)
      // Timber: 100 kg @ 12.00 = 1200.00; Screws: 400 @ 0.50 = 200.00 -> materialCost = 1400.0000
      const iss = await mgr.post(`/manufacturing/work-orders/${ids.wo1}/issue-materials`, { version: 2 });
      expect(iss.status).toBe(200);
      expect(iss.body.data.status).toBe('in_progress');
      expect(iss.body.data.materialsIssued).toBe(true);
      expect(iss.body.data.materialCost).toBe('1400.0000');
      expect(iss.body.data.additionalCost).toBe('400.0000');
      expect(iss.body.data.totalManufacturingCost).toBe('1800.0000');
      expect(iss.body.data.unitManufacturingCost).toBe('90.0000');
      expect(iss.body.data.version).toBe(3);

      // Verify raw material stock was actually deducted from WH-RAW (500 - 100 = 400 Timber; 2000 - 400 = 1600 Screws)
      const rawBalances = await mgr.get(`/inventory/stock/balances?warehouseId=${ids.whRaw}`);
      expect(rawBalances.status).toBe(200);
      const bTimber = (rawBalances.body.data as { variant: { id: string }; qtyOnHand: string }[]).find(
        (b) => b.variant.id === ids.vTimber,
      );
      const bScrew = (rawBalances.body.data as { variant: { id: string }; qtyOnHand: string }[]).find(
        (b) => b.variant.id === ids.vScrew,
      );
      expect(bTimber!.qtyOnHand).toBe('400.0000');
      expect(bScrew!.qtyOnHand).toBe('1600.0000');

      // Cannot cancel after materials have been issued
      const badCancel = await mgr.post(`/manufacturing/work-orders/${ids.wo1}/cancel`, { version: 3 });
      expect(badCancel.status).toBe(409);
      expect(badCancel.body.error.code).toBe('MATERIALS_ALREADY_ISSUED');

      // Add extra packaging cost (5.00 per_unit => +100.00) and a temporary utility cost (200.00 per_batch) then remove utility
      const addPack = await mgr.post(`/manufacturing/work-orders/${ids.wo1}/costs`, {
        costType: 'packaging',
        description: 'Protective wrap & carton',
        amount: '5.0000',
        basis: 'per_unit',
      });
      expect(addPack.status).toBe(201);
      expect(addPack.body.data.additionalCost).toBe('500.0000');
      expect(addPack.body.data.totalManufacturingCost).toBe('1900.0000');
      expect(addPack.body.data.unitManufacturingCost).toBe('95.0000');
      expect(addPack.body.data.version).toBe(4);

      const addTemp = await mgr.post(`/manufacturing/work-orders/${ids.wo1}/costs`, {
        costType: 'utility',
        description: 'Temporary generator',
        amount: '200.0000',
        basis: 'per_batch',
      });
      expect(addTemp.status).toBe(201);
      expect(addTemp.body.data.additionalCost).toBe('700.0000');
      const tempCostId = (addTemp.body.data.costs as { id: string; description: string }[]).find(
        (c) => c.description === 'Temporary generator',
      )!.id;

      const delTemp = await mgr.del(`/manufacturing/work-orders/${ids.wo1}/costs/${tempCostId}`);
      expect(delTemp.status).toBe(200);
      expect(delTemp.body.data.additionalCost).toBe('500.0000');
      expect(delTemp.body.data.unitManufacturingCost).toBe('95.0000');
      const vAfterCost = delTemp.body.data.version as number;

      // Adjust margin to 30% before completion -> unitMargin = 95 * 30% = 28.5000, unitSellingPrice = 123.5000
      const adjMargin = await mgr.patch(`/manufacturing/work-orders/${ids.wo1}/margin`, {
        version: vAfterCost,
        marginType: 'percent',
        marginValue: '30.0000',
      });
      expect(adjMargin.status).toBe(200);
      expect(adjMargin.body.data.unitMargin).toBe('28.5000');
      expect(adjMargin.body.data.unitSellingPrice).toBe('123.5000');
      const vBeforeComplete = adjMargin.body.data.version as number;

      // Complete work order (20 chairs produced, updateSellingPrice = true)
      const comp = await mgr.post(`/manufacturing/work-orders/${ids.wo1}/complete`, {
        version: vBeforeComplete,
        producedQty: '20',
        scrapQty: '0',
        updateSellingPrice: true,
        batchNo: 'BATCH-CH-01',
      });
      expect(comp.status).toBe(200);
      expect(comp.body.data.status).toBe('completed');
      expect(comp.body.data.producedQty).toBe('20.0000');
      expect(comp.body.data.unitManufacturingCost).toBe('95.0000');
      expect(comp.body.data.unitMargin).toBe('28.5000');
      expect(comp.body.data.unitSellingPrice).toBe('123.5000');
      const vCompleted = comp.body.data.version as number;

      // Verify finished goods stock received in WH-FG at exact unitManufacturingCost = 95.0000
      const fgBal = await mgr.get(`/inventory/stock/balances?warehouseId=${ids.whFg}&variantId=${ids.vChair}`);
      expect(fgBal.status).toBe(200);
      expect(fgBal.body.data[0].qtyOnHand).toBe('20.0000');
      expect(fgBal.body.data[0].avgCost).toBe('95.0000');

      // Verify variant sellingPrice & costPrice updated
      const variantRow = await owner.productVariant.findUniqueOrThrow({ where: { id: ids.vChair } });
      expect(variantRow.sellingPrice!.toFixed(4)).toBe('123.5000');
      expect(variantRow.costPrice!.toFixed(4)).toBe('95.0000');

      // Verify outbox event manufacturing.work_order.completed emitted
      const events = await owner.outboxEvent.findMany({
        where: { companyId: A, type: 'manufacturing.work_order.completed' },
      });
      expect(events.length).toBe(1);
      expect((events[0]!.payload as { workOrderId: string; unitManufacturingCost: string }).workOrderId).toBe(ids.wo1);
      expect((events[0]!.payload as { unitManufacturingCost: string }).unitManufacturingCost).toBe('95.0000');

      // Margin can STILL be adjusted after completion (e.g. fixed +25.00 -> selling = 120.0000)
      const postMargin = await mgr.patch(`/manufacturing/work-orders/${ids.wo1}/margin`, {
        version: vCompleted,
        marginType: 'fixed',
        marginValue: '25.0000',
      });
      expect(postMargin.status).toBe(200);
      expect(postMargin.body.data.unitMargin).toBe('25.0000');
      expect(postMargin.body.data.unitSellingPrice).toBe('120.0000');

      // Adding costs after completion is blocked
      const postCost = await mgr.post(`/manufacturing/work-orders/${ids.wo1}/costs`, {
        costType: 'other',
        description: 'Late cost',
        amount: '10.0000',
      });
      expect(postCost.status).toBe(409);
      expect(postCost.body.error.code).toBe('INVALID_STATE');
    });

    it('supports cancelling a draft/released work order without issued materials, and branch scoping hides other branches', async () => {
      const mgr = await as('manager');
      const woDraft = await mgr.post('/manufacturing/work-orders', {
        bomId: ids.bomChair,
        sourceWarehouseId: ids.whRaw,
        destinationWarehouseId: ids.whFg,
        plannedQty: '5',
      });
      expect(woDraft.status).toBe(201);
      ids.woCancel = woDraft.body.data.id;

      // Branch-scoped Kandy Retail officer cannot see Colombo Factory work orders
      const retOfficer = await as('retOfficer');
      const listRet = await retOfficer.get('/manufacturing/work-orders');
      expect(listRet.status).toBe(200);
      expect(listRet.body.data).toEqual([]);
      expect((await retOfficer.get(`/manufacturing/work-orders/${ids.wo1}`)).status).toBe(404);

      // Cancel draft work order cleanly
      const cancelled = await mgr.post(`/manufacturing/work-orders/${ids.woCancel}/cancel`, { version: 1 });
      expect(cancelled.status).toBe(200);
      expect(cancelled.body.data.status).toBe('cancelled');
    });
  });

  // ------------------------------------------------------------------ 4. Inter-Warehouse & Inter-Branch Transfers
  describe('Finished-Goods Transfers to Warehouses & Other Branches', () => {
    it('executes 2-step inter-warehouse transfer at cost, instant inter-branch transfer WITH margin, blocks over-transfer, and reconciles with zero drift', async () => {
      const mgr = await as('manager');

      // Same-warehouse transfer rejected
      const sameWh = await mgr.post(`/manufacturing/work-orders/${ids.wo1}/transfers`, {
        toWarehouseId: ids.whFg,
        qty: '5',
      });
      expect(sameWh.status).toBe(422);
      expect(sameWh.body.error.code).toBe('SAME_WAREHOUSE');

      // 1) Two-step transfer of 8 chairs from WH-FG -> WH-DIST at manufacturing cost (95.0000, includeMargin=false)
      const trf1Res = await mgr.post(`/manufacturing/work-orders/${ids.wo1}/transfers`, {
        toWarehouseId: ids.whDist,
        qty: '8',
        includeMargin: false,
        notes: 'Move to Central Distribution at cost',
      });
      expect(trf1Res.status).toBe(201);
      const trf1 = trf1Res.body.data;
      ids.trf1 = trf1.id;
      expect(trf1.transferNo).toMatch(/^MTR-\d{4}-\d{5}$/);
      expect(trf1.status).toBe('draft');
      expect(trf1.unitManufacturingCost).toBe('95.0000');
      expect(trf1.unitMargin).toBe('0.0000');
      expect(trf1.unitTransferPrice).toBe('95.0000');
      expect(trf1.totalCost).toBe('760.0000');
      expect(trf1.totalTransferValue).toBe('760.0000');

      const disp1 = await mgr.post(`/manufacturing/transfers/${ids.trf1}/dispatch`, { version: 1 });
      expect(disp1.status).toBe(200);
      expect(disp1.body.data.status).toBe('in_transit');

      const recv1 = await mgr.post(`/manufacturing/transfers/${ids.trf1}/receive`, { version: 2 });
      expect(recv1.status).toBe(200);
      expect(recv1.body.data.status).toBe('received');

      // Verify WH-DIST received 8 chairs at avgCost = 95.0000
      const distBal = await mgr.get(`/inventory/stock/balances?warehouseId=${ids.whDist}&variantId=${ids.vChair}`);
      expect(distBal.status).toBe(200);
      expect(distBal.body.data[0].qtyOnHand).toBe('8.0000');
      expect(distBal.body.data[0].avgCost).toBe('95.0000');

      // 2) Instant inter-branch transfer of 10 chairs from WH-FG (Colombo Factory) -> WH-KANDY (Kandy Retail)
      //    WITH manufacturing margin applied (defaults to WO's fixed +25.00 -> unitTransferPrice = 120.0000)!
      const trf2Res = await mgr.post(`/manufacturing/work-orders/${ids.wo1}/transfers`, {
        toWarehouseId: ids.whRetail,
        qty: '10',
        includeMargin: true,
        instantTransfer: true,
        notes: 'Inter-branch dispatch to Kandy Retail with margin',
      });
      expect(trf2Res.status).toBe(201);
      const trf2 = trf2Res.body.data;
      ids.trf2 = trf2.id;
      expect(trf2.status).toBe('received');
      expect(trf2.fromBranchId).toBe(ids.brFactory);
      expect(trf2.toBranchId).toBe(ids.brRetail);
      expect(trf2.fromBranch.name).toBe('Colombo Factory');
      expect(trf2.toBranch.name).toBe('Kandy Retail');
      expect(trf2.unitManufacturingCost).toBe('95.0000');
      expect(trf2.unitMargin).toBe('25.0000');
      expect(trf2.unitTransferPrice).toBe('120.0000');
      expect(trf2.totalCost).toBe('950.0000');
      expect(trf2.totalMargin).toBe('250.0000');
      expect(trf2.totalTransferValue).toBe('1200.0000');

      // Verify Kandy Retail WH-KANDY balance has 10 chairs at avgCost === unitTransferPrice (120.0000)!
      const kandyBal = await mgr.get(`/inventory/stock/balances?warehouseId=${ids.whRetail}&variantId=${ids.vChair}`);
      expect(kandyBal.status).toBe(200);
      expect(kandyBal.body.data[0].qtyOnHand).toBe('10.0000');
      expect(kandyBal.body.data[0].avgCost).toBe('120.0000');

      // Verify Factory WH-FG remaining stock is 20 - 8 - 10 = 2 chairs
      const fgBal = await mgr.get(`/inventory/stock/balances?warehouseId=${ids.whFg}&variantId=${ids.vChair}`);
      expect(fgBal.status).toBe(200);
      expect(fgBal.body.data[0].qtyOnHand).toBe('2.0000');

      // Verify outbox events manufacturing.transfer.received emitted for BOTH transfers
      const trfEvents = await owner.outboxEvent.findMany({
        where: { companyId: A, type: 'manufacturing.transfer.received' },
      });
      expect(trfEvents.length).toBe(2);

      // 3) Over-transfer blocked (8 + 10 = 18 already transferred out of 20; trying to transfer 3 -> 409 EXCEEDS_PRODUCED_QTY)
      const overTrf = await mgr.post(`/manufacturing/work-orders/${ids.wo1}/transfers`, {
        toWarehouseId: ids.whRetail,
        qty: '3',
      });
      expect(overTrf.status).toBe(409);
      expect(overTrf.body.error.code).toBe('EXCEEDS_PRODUCED_QTY');

      // 4) Draft transfer can be created for remaining 2 and cancelled (freeing the 2 again)
      const trfCancelRes = await mgr.post(`/manufacturing/work-orders/${ids.wo1}/transfers`, {
        toWarehouseId: ids.whDist,
        qty: '2',
      });
      expect(trfCancelRes.status).toBe(201);
      const cancelTrf = await mgr.post(`/manufacturing/transfers/${trfCancelRes.body.data.id}/cancel`, { version: 1 });
      expect(cancelTrf.status).toBe(200);
      expect(cancelTrf.body.data.status).toBe('cancelled');

      // Kandy Retail branch officer CAN see the inter-branch transfer addressed to their branch
      const retOfficer = await as('retOfficer');
      const retList = await retOfficer.get(`/manufacturing/transfers?toBranchId=${ids.brRetail}`);
      expect(retList.status).toBe(200);
      expect(retList.body.data.length).toBe(1);
      expect(retList.body.data[0].id).toBe(ids.trf2);

      // 5) Inventory Reconciliation proves ZERO drift across all ledger entries and stock_balances!
      const rec = await mgr.get('/inventory/reports/reconcile');
      expect(rec.status).toBe(200);
      expect(rec.body.data.ok).toBe(true);
      expect(rec.body.data.drifts).toEqual([]);
    });
  });

  // ------------------------------------------------------------------ 5. Costing & Margin Report, Isolation & Audit Chain
  describe('Costing & Margin Report, Cross-Company Isolation & Audit Chain', () => {
    it('returns accurate costing & margin KPIs', async () => {
      const mgr = await as('manager');
      const rep = await mgr.get('/manufacturing/reports/costing?status=completed');
      expect(rep.status).toBe(200);
      const { summary, orders } = rep.body.data;
      expect(summary.totalOrders).toBe(1);
      expect(summary.completedOrders).toBe(1);
      expect(summary.totalUnitsProduced).toBe('20.0000');
      expect(summary.totalMaterialCost).toBe('1400.0000');
      expect(summary.totalAdditionalCost).toBe('500.0000');
      expect(summary.totalManufacturingCost).toBe('1900.0000');
      // 20 chairs * 25.00 fixed margin = 500.0000; selling value = 20 * 120.00 = 2400.0000
      expect(summary.totalMarginValue).toBe('500.0000');
      expect(summary.totalSellingValue).toBe('2400.0000');
      // 500 / 2400 * 100 = 20.8333%
      expect(summary.averageMarginPercent).toBe('20.8333');
      // 2 non-cancelled transfers: 760 + 1200 = 1960.0000
      expect(summary.totalTransfersCount).toBe(2);
      expect(summary.totalTransferredValue).toBe('1960.0000');
      expect(orders.length).toBe(1);
      expect(orders[0].workOrderNo).toMatch(/^WO-/);
    });

    it('isolates Company B completely (404 / empty lists) and maintains a valid audit hash chain', async () => {
      const outsider = await as('outsider');

      expect((await outsider.get(`/manufacturing/boms/${ids.bomChair}`)).status).toBe(404);
      expect((await outsider.get(`/manufacturing/work-orders/${ids.wo1}`)).status).toBe(404);
      expect((await outsider.get(`/manufacturing/transfers/${ids.trf1}`)).status).toBe(404);

      const bBoms = await outsider.get('/manufacturing/boms');
      expect(bBoms.status).toBe(200);
      expect(bBoms.body.data).toEqual([]);

      const bWos = await outsider.get('/manufacturing/work-orders');
      expect(bWos.status).toBe(200);
      expect(bWos.body.data).toEqual([]);

      const bTrfs = await outsider.get('/manufacturing/transfers');
      expect(bTrfs.status).toBe(200);
      expect(bTrfs.body.data).toEqual([]);

      const audit = app.get(AuditService);
      const chain = await audit.verifyChain(A);
      expect(chain.ok).toBe(true);
    });
  });

  // ------------------------------------------------------------------ 6. Production units -> semi-finished items -> final product
  describe('Production-unit items combined into a final product BOM', () => {
    const mkProduct = async (code: string, productType: string) => {
      const res = await (await as('admin')).post('/inventory/products', { code, name: code, productType, unitId: ids.uEa });
      expect(res.status).toBe(201);
      ids[`p${code}`] = res.body.data.id;
      return res.body.data.variants[0].id as string;
    };

    it('lets an admin create units, and each unit has BOMs for its own items', async () => {
      const admin = await as('admin');
      for (const code of ['FRAME', 'SEAT', 'ASSEMBLY']) {
        const res = await admin.post('/manufacturing/config/departments', { code, name: `${code} unit` });
        expect(res.status).toBe(201);
        ids[`d${code}`] = res.body.data.id;
      }
      ids.vFrame = await mkProduct('SF-FRAME', 'semi_finished');
      ids.vSeat = await mkProduct('SF-SEAT', 'semi_finished');
      ids.vStool = await mkProduct('FG-STOOL', 'finished_good');

      const frame = {
        name: 'Stool frame',
        finishedVariantId: ids.vFrame,
        lines: [{ componentVariantId: ids.vTimber, qtyRequired: '2' }, { componentVariantId: ids.vScrew, qtyRequired: '8' }],
        costItems: [{ costType: 'labour', description: 'Frame labour', amount: '6' }],
      };
      const noUnit = await admin.post('/manufacturing/boms', frame);
      expect(noUnit.status).toBe(422);
      expect(noUnit.body.error.code).toBe('PRODUCTION_UNIT_REQUIRED');
      const badUnit = await admin.post('/manufacturing/boms', { ...frame, departmentId: ids.brFactory });
      expect(badUnit.body.error.code).toBe('DEPARTMENT_NOT_FOUND');

      const f = await admin.post('/manufacturing/boms', { ...frame, departmentId: ids.dFRAME });
      expect(f.status).toBe(201);
      expect(f.body.data.department.code).toBe('FRAME');
      expect(f.body.data.estimate.totalUnitCost).toBe('34.0000'); // 2*12 + 8*0.5 + 6
      ids.bomFrame = f.body.data.id;

      const s = await admin.post('/manufacturing/boms', {
        name: 'Stool seat',
        finishedVariantId: ids.vSeat,
        departmentId: ids.dSEAT,
        lines: [{ componentVariantId: ids.vTimber, qtyRequired: '1' }],
      });
      expect(s.status).toBe(201);

      const list = await admin.get(`/manufacturing/boms?departmentId=${ids.dFRAME}`);
      expect(list.body.data.map((b: { id: string }) => b.id)).toEqual([ids.bomFrame]);
    });

    it('combines unit items into the final BOM and breaks it down per unit', async () => {
      const admin = await as('admin');
      const res = await admin.post('/manufacturing/boms', {
        name: 'Stool',
        finishedVariantId: ids.vStool,
        departmentId: ids.dASSEMBLY,
        lines: [
          { componentVariantId: ids.vFrame, qtyRequired: '1' },
          { componentVariantId: ids.vSeat, qtyRequired: '1' },
          { componentVariantId: ids.vScrew, qtyRequired: '4' },
        ],
      });
      expect(res.status).toBe(201);
      ids.bomStool = res.body.data.id;
      expect(res.body.data.estimate.totalUnitCost).toBe('48.0000'); // frame 34 + seat 12 + 4*0.5, no item stock yet

      const bd = await admin.get(`/manufacturing/boms/${ids.bomStool}/breakdown?qty=10`);
      expect(bd.status).toBe(200);
      expect(
        bd.body.data.items.map((i: { sku: string; qty: string; department: { code: string } }) => [i.department.code, i.sku, i.qty]),
      ).toEqual([['FRAME', 'SF-FRAME', '10.0000'], ['SEAT', 'SF-SEAT', '10.0000'], ['ASSEMBLY', 'FG-STOOL', '10.0000']]);
      const raw = Object.fromEntries(bd.body.data.rawMaterials.map((m: { sku: string; qty: string }) => [m.sku, m.qty]));
      expect(raw).toEqual({ 'RM-TIMBER': '30.0000', 'RM-SCREW': '120.0000' });
      expect(bd.body.data.totalCost).toBe('480.0000');
      expect((await admin.get(`/manufacturing/boms/${ids.bomStool}/breakdown?qty=0`)).status).toBe(400);
      expect((await (await as('outsider')).get(`/manufacturing/boms/${ids.bomStool}/breakdown`)).status).toBe(404);
    });

    it('rejects circular items, complete products as components, and type changes that break BOMs', async () => {
      const admin = await as('admin');
      const vJig = await mkProduct('SF-JIG', 'semi_finished');
      const jig = await admin.post('/manufacturing/boms', {
        name: 'Jig', finishedVariantId: vJig, departmentId: ids.dFRAME, lines: [{ componentVariantId: ids.vFrame, qtyRequired: '1' }],
      });
      expect(jig.status).toBe(201);
      const loop = await admin.patch(`/manufacturing/boms/${ids.bomFrame}`, { version: 1, lines: [{ componentVariantId: vJig, qtyRequired: '1' }] });
      expect(loop.status).toBe(422);
      expect(loop.body.error.code).toBe('CIRCULAR_BOM');
      const cleared = await admin.patch(`/manufacturing/boms/${ids.bomFrame}`, { version: 1, departmentId: null });
      expect(cleared.body.error.code).toBe('PRODUCTION_UNIT_REQUIRED');
      const complete = await admin.post('/manufacturing/boms', {
        name: 'Bad', finishedVariantId: ids.vChair, lines: [{ componentVariantId: ids.vStool, qtyRequired: '1' }],
      });
      expect(complete.body.error.code).toBe('INVALID_BOM_COMPONENT');
      for (const productType of ['raw_material', 'finished_good']) {
        const change = await admin.patch(`/inventory/products/${ids['pSF-FRAME']}`, { version: 1, productType });
        expect(change.status).toBe(409);
        expect(change.body.error.code).toBe('PRODUCT_TYPE_IN_USE');
      }
    });

    it('makes items in their units, stocks them, and consumes them in the final work order at actual cost', async () => {
      const admin = await as('admin');
      const make = async (bomId: string, from: string, autoIssueMaterials = true) => {
        const wo = await admin.post('/manufacturing/work-orders', { bomId, sourceWarehouseId: from, destinationWarehouseId: ids.whRaw, plannedQty: '5' });
        expect(wo.status).toBe(201);
        const rel = await admin.post(`/manufacturing/work-orders/${wo.body.data.id}/release`, { version: 1 });
        expect(rel.status).toBe(200);
        return admin.post(`/manufacturing/work-orders/${wo.body.data.id}/complete`, { version: 2, autoIssueMaterials });
      };
      // The final product cannot be made before its items exist.
      const early = await make(ids.bomStool!, ids.whRaw!);
      expect(early.status).toBe(409);
      expect(early.body.error.code).toBe('INSUFFICIENT_STOCK');

      const frame = await make(ids.bomFrame!, ids.whRaw!);
      expect(frame.status).toBe(200);
      expect(frame.body.data.unitManufacturingCost).toBe('34.0000');
      const seatBom = (await admin.get(`/manufacturing/boms?departmentId=${ids.dSEAT}`)).body.data[0].id;
      expect((await make(seatBom, ids.whRaw!)).status).toBe(200);
      const stool = await make(ids.bomStool!, ids.whRaw!);
      expect(stool.status).toBe(200);
      expect(stool.body.data.unitManufacturingCost).toBe('48.0000');

      const unitOrders = await admin.get(`/manufacturing/work-orders?departmentId=${ids.dFRAME}`);
      expect(unitOrders.body.data).toHaveLength(1);
      expect(unitOrders.body.data[0].bom.department.code).toBe('FRAME');
      expect((await admin.get('/inventory/reports/reconcile')).body.data.ok).toBe(true);
    });

    it('submits a branch order with materials scaled by batch size and scrap, and takes it to completion', async () => {
      const admin = await as('admin');
      const bom = await admin.post('/manufacturing/boms', {
        name: 'Stool batch of 4',
        finishedVariantId: ids.vStool,
        outputQty: '4',
        lines: [
          { componentVariantId: ids.vTimber, qtyRequired: '8', scrapPercent: '10' },
          { componentVariantId: ids.vScrew, qtyRequired: '16', scrapPercent: '0' },
        ],
        costItems: [
          { costType: 'labour', description: 'Labour', amount: '3', basis: 'per_unit' },
          { costType: 'machine', description: 'Setup', amount: '50', basis: 'per_batch' },
        ],
      });
      expect(bom.status).toBe(201);
      const res = await admin.post('/manufacturing/orders/branch-submit', {
        bomId: bom.body.data.id,
        sourceWarehouseId: ids.whRaw,
        destinationWarehouseId: ids.whFg,
        plannedQty: '10',
      });
      expect(res.status).toBe(201);
      const wo = await admin.get(`/manufacturing/work-orders/${res.body.data.id}`);
      const planned = Object.fromEntries(
        wo.body.data.materials.map((m: { componentVariantId: string; plannedQty: string }) => [m.componentVariantId, m.plannedQty]),
      );
      // 10 / 4 batches: timber 2.5 * 8 * 1.10, screws 2.5 * 16
      expect(planned).toEqual({ [ids.vTimber!]: '22.0000', [ids.vScrew!]: '40.0000' });
      expect(wo.body.data.status).toBe('submitted');
      expect(wo.body.data.additionalCost).toBe('155.0000'); // 10 * 3 labour + 2.5 batches * 50 setup
      const regular = await admin.post('/manufacturing/work-orders', {
        bomId: bom.body.data.id,
        sourceWarehouseId: ids.whRaw,
        destinationWarehouseId: ids.whFg,
        plannedQty: '10',
      });
      expect(regular.body.data.additionalCost).toBe(wo.body.data.additionalCost);

      for (const toStatus of ['approved', 'scheduled', 'in_progress']) {
        const moved = await admin.post(`/manufacturing/orders/${res.body.data.id}/transition`, { toStatus });
        expect(moved.status).toBe(201);
        expect(moved.body.data.status).toBe(toStatus);
      }
      const done = await admin.post(`/manufacturing/work-orders/${res.body.data.id}/complete`, { version: 4, autoIssueMaterials: true });
      expect(done.status).toBe(200);
      expect(done.body.data.materialCost).toBe('284.0000'); // 22 * 12 + 40 * 0.5
      expect(done.body.data.additionalCost).toBe('155.0000');
    });
  });
});
