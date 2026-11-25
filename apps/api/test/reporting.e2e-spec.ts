import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { Prisma, PrismaClient } from '../src/generated/prisma/client';
import { AuditService } from '../src/modules/audit/audit.service';
import { PasswordService } from '../src/modules/auth/password.service';
import { seedPermissionsAndRoles } from '../src/modules/rbac/seed';
import { ReportingModule } from '../src/modules/reporting/reporting.module';
import { ReportingService } from '../src/modules/reporting/reporting.service';

const PASSWORD = 'Correct-Horse-Battery-9';
const owner = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_MIGRATOR_URL }),
});
const passwords = new PasswordService();
const email = (n: string) => `${n.toLowerCase()}@reporting.invalid`;

// Dates relative to "today" in Asia/Colombo so the suite passes on any calendar day.
const todayIso = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Colombo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());
const currentYear = Number(todayIso.slice(0, 4));
const currentMonth = Number(todayIso.slice(5, 7));
const monthStartIso = `${todayIso.slice(0, 7)}-01`;
const utcDate = (s: string) => new Date(`${s}T00:00:00Z`);

let app: INestApplication;
let audit: AuditService;
let reportingService: ReportingService;
let A: string;
let B: string;
let roles: Map<string, string>;
const ids: Record<string, string> = {};

async function cleanup() {
  const users = await owner.user.findMany({
    where: { email: { endsWith: '@reporting.invalid' } },
    select: { id: true },
  });
  const uids = users.map((u) => u.id);
  const cids = (
    await owner.company.findMany({
      where: { name: { startsWith: 'RptTest ' } },
      select: { id: true },
    })
  ).map((c) => c.id);

  if (cids.length > 0) {
    const where = { companyId: { in: cids } };
    await owner.$transaction(async (tx) => {
      // Disable user immutability triggers inside this teardown transaction only.
      await tx.$executeRaw`ALTER TABLE journal_lines DISABLE TRIGGER USER`;
      await tx.$executeRaw`ALTER TABLE journal_entries DISABLE TRIGGER USER`;
      await tx.$executeRaw`ALTER TABLE project_cost_entries DISABLE TRIGGER USER`;
      await tx.$executeRaw`ALTER TABLE payroll_items DISABLE TRIGGER USER`;
      await tx.$executeRaw`ALTER TABLE sales_invoices DISABLE TRIGGER USER`;
      await tx.$executeRaw`ALTER TABLE audit_logs DISABLE TRIGGER USER`;

      await tx.reportExecution.deleteMany({ where });
      await tx.scheduledReport.deleteMany({ where });

      await tx.posPayment.deleteMany({ where });
      await tx.posSaleLine.deleteMany({ where });
      await tx.posSale.deleteMany({ where });
      await tx.posShift.deleteMany({ where });
      await tx.posRegister.deleteMany({ where });

      await tx.salesInvoiceLine.deleteMany({ where });
      await tx.salesInvoice.deleteMany({ where });

      await tx.purchaseOrderLine.deleteMany({ where });
      await tx.purchaseOrder.deleteMany({ where });
      await tx.purchaseRequisitionLine.deleteMany({ where });
      await tx.purchaseRequisition.deleteMany({ where });
      await tx.supplier.deleteMany({ where });

      await tx.timesheet.updateMany({ where, data: { status: 'draft', reversedAt: null } });
      await tx.projectCostEntry.deleteMany({ where });
      await tx.timeEntry.deleteMany({ where });
      await tx.timesheet.deleteMany({ where });
      await tx.projectBudgetLine.deleteMany({ where });
      await tx.project.deleteMany({ where });

      await tx.finSubledgerDoc.deleteMany({ where });
      await tx.journalLine.deleteMany({ where });
      await tx.journalEntry.updateMany({ where, data: { reversesId: null, reversedById: null } });
      await tx.journalEntry.deleteMany({ where });
      await tx.fiscalPeriod.deleteMany({ where });
      await tx.fiscalYear.deleteMany({ where });
      await tx.glAccount.updateMany({ where, data: { parentId: null } });
      await tx.glAccount.deleteMany({ where });

      await tx.reorderLevel.deleteMany({ where });
      await tx.stockBalance.deleteMany({ where });
      await tx.productVariant.deleteMany({ where });
      await tx.product.deleteMany({ where });
      await tx.unit.deleteMany({ where });
      await tx.productCategory.deleteMany({ where });
      await tx.warehouse.deleteMany({ where });

      await tx.crmTicket.deleteMany({ where });
      await tx.crmOpportunity.deleteMany({ where });
      await tx.crmPipelineStage.deleteMany({ where });
      await tx.crmPipeline.deleteMany({ where });
      await tx.crmLead.deleteMany({ where });
      await tx.crmCustomer.deleteMany({ where });

      await tx.payrollItem.deleteMany({ where });
      await tx.payrollRun.deleteMany({ where });

      await tx.attendanceRecord.deleteMany({ where });
      await tx.leaveRequest.deleteMany({ where });
      await tx.leaveType.deleteMany({ where });

      await tx.employee.updateMany({ where, data: { managerId: null } });
      await tx.employee.deleteMany({ where });
      await tx.department.deleteMany({ where });
      await tx.designation.deleteMany({ where });

      await tx.auditLog.deleteMany({ where });
      await tx.auditChainHead.deleteMany({ where });
      await tx.branch.deleteMany({ where });

      await tx.$executeRaw`ALTER TABLE journal_lines ENABLE TRIGGER USER`;
      await tx.$executeRaw`ALTER TABLE journal_entries ENABLE TRIGGER USER`;
      await tx.$executeRaw`ALTER TABLE project_cost_entries ENABLE TRIGGER USER`;
      await tx.$executeRaw`ALTER TABLE payroll_items ENABLE TRIGGER USER`;
      await tx.$executeRaw`ALTER TABLE sales_invoices ENABLE TRIGGER USER`;
      await tx.$executeRaw`ALTER TABLE audit_logs ENABLE TRIGGER USER`;
    });
  }

  if (uids.length > 0 || cids.length > 0) {
    await owner.userSession.deleteMany({ where: { userId: { in: uids } } });
    await owner.userRoleAssignment.deleteMany({
      where: { OR: [{ userId: { in: uids } }, { companyId: { in: cids } }] },
    });
    await owner.user.deleteMany({ where: { id: { in: uids } } });
    await owner.company.deleteMany({ where: { id: { in: cids } } });
  }
}

async function mkUser(name: string, role: string, company = A, branchId?: string) {
  const u = await owner.user.create({
    data: { email: email(name), fullName: name, passwordHash: await passwords.hash(PASSWORD) },
  });
  await owner.userRoleAssignment.create({
    data: { userId: u.id, roleId: roles.get(role)!, companyId: company, branchId: branchId ?? null },
  });
  ids[name] = u.id;
}

async function as(who: string) {
  const agent = request.agent(app.getHttpServer());
  const res = await agent.post('/api/v1/auth/login').send({ email: email(who), password: PASSWORD });
  expect(res.status).toBe(200);
  const csrf = /erp_csrf=([^;]*)/.exec(
    (res.headers['set-cookie'] as unknown as string[]).join(';'),
  )![1]!;
  return {
    get: (u: string) => agent.get(`/api/v1${u}`),
    post: (u: string, b: object = {}) =>
      agent.post(`/api/v1${u}`).set('x-csrf-token', csrf).send(b),
    patch: (u: string, b: object) => agent.patch(`/api/v1${u}`).set('x-csrf-token', csrf).send(b),
    del: (u: string) => agent.delete(`/api/v1${u}`).set('x-csrf-token', csrf),
  };
}

beforeAll(async () => {
  await cleanup();
  roles = await seedPermissionsAndRoles(owner);

  A = (await owner.company.create({ data: { name: 'RptTest Alpha', timezone: 'Asia/Colombo', baseCurrency: 'LKR' } })).id;
  B = (await owner.company.create({ data: { name: 'RptTest Beta', timezone: 'Asia/Colombo', baseCurrency: 'LKR' } })).id;

  // Branches, departments, designations
  ids.branchHO = (await owner.branch.create({ data: { companyId: A, code: 'HO', name: 'Head Office' } })).id;
  ids.branchKandy = (await owner.branch.create({ data: { companyId: A, code: 'KDY', name: 'Kandy Branch' } })).id;
  ids.branchB = (await owner.branch.create({ data: { companyId: B, code: 'HO', name: 'Beta HQ' } })).id;

  ids.deptEng = (await owner.department.create({ data: { companyId: A, code: 'ENG', name: 'Engineering' } })).id;
  ids.deptSales = (await owner.department.create({ data: { companyId: A, code: 'SLS', name: 'Sales' } })).id;
  ids.deptB = (await owner.department.create({ data: { companyId: B, code: 'OPS', name: 'Beta Ops' } })).id;

  ids.desig = (await owner.designation.create({ data: { companyId: A, code: 'SE', name: 'Engineer' } })).id;
  ids.desigB = (await owner.designation.create({ data: { companyId: B, code: 'SE', name: 'Engineer' } })).id;

  // Users spanning all reporting permission levels:
  // - admin (Company Admin): reports.view + reports.export + reports.schedules.manage
  // - exporter (HR Manager): reports.view + reports.export (NO schedules.manage)
  // - viewer (HR Officer): reports.view ONLY
  // - branchViewer (HR Officer scoped to branchKandy): reports.view ONLY, branch-restricted
  // - plainEmp (Employee): NO reports.* permissions
  // - outsider (Company Admin in Company B)
  await mkUser('admin', 'Company Admin', A);
  await mkUser('exporter', 'HR Manager', A);
  await mkUser('viewer', 'HR Officer', A);
  await mkUser('branchViewer', 'HR Officer', A, ids.branchKandy);
  await mkUser('plainEmp', 'Employee', A);
  await mkUser('outsider', 'Company Admin', B);

  // ---- Seed HR + Attendance + Leave + Payroll ----
  // Include a formula-injection payload in an employee's name to test CSV neutralisation!
  const emp1 = await owner.employee.create({
    data: {
      companyId: A,
      employeeNo: 'RPT-EMP-001',
      firstName: '=SUM(A1)',
      lastName: 'FormulaUser',
      dateOfBirth: utcDate('1992-03-10'),
      departmentId: ids.deptEng!,
      designationId: ids.desig!,
      branchId: ids.branchHO!,
      employmentType: 'permanent',
      status: 'active',
      hireDate: utcDate('2024-01-10'),
    },
  });
  const emp2 = await owner.employee.create({
    data: {
      companyId: A,
      employeeNo: 'RPT-EMP-002',
      firstName: 'Kandy',
      lastName: 'Staff',
      dateOfBirth: utcDate('1994-07-20'),
      departmentId: ids.deptSales!,
      designationId: ids.desig!,
      branchId: ids.branchKandy!,
      employmentType: 'permanent',
      status: 'active',
      hireDate: utcDate('2024-02-01'),
    },
  });
  // Terminated employee (should NOT count in activeEmployees)
  await owner.employee.create({
    data: {
      companyId: A,
      employeeNo: 'RPT-EMP-003',
      firstName: 'Former',
      lastName: 'Worker',
      dateOfBirth: utcDate('1990-01-01'),
      departmentId: ids.deptEng!,
      designationId: ids.desig!,
      branchId: ids.branchHO!,
      employmentType: 'permanent',
      status: 'terminated',
      hireDate: utcDate('2023-01-01'),
      terminationDate: utcDate('2025-01-01'),
    },
  });
  // Company B employee (must never leak into Company A reports)
  await owner.employee.create({
    data: {
      companyId: B,
      employeeNo: 'BETA-EMP-001',
      firstName: 'Secret',
      lastName: 'Beta',
      dateOfBirth: utcDate('1990-01-01'),
      departmentId: ids.deptB!,
      designationId: ids.desigB!,
      branchId: ids.branchB!,
      employmentType: 'permanent',
      status: 'active',
      hireDate: utcDate('2024-01-01'),
    },
  });
  ids.emp1 = emp1.id;
  ids.emp2 = emp2.id;

  const leaveType = await owner.leaveType.create({
    data: { companyId: A, code: 'ANNUAL', name: 'Annual Leave', annualDays: new Prisma.Decimal('14.00') },
  });
  await owner.leaveRequest.create({
    data: {
      companyId: A,
      requestNo: 'LR-RPT-001',
      employeeId: emp1.id,
      leaveTypeId: leaveType.id,
      startDate: utcDate(todayIso),
      endDate: utcDate(todayIso),
      days: new Prisma.Decimal('1.00'),
      status: 'pending',
      createdBy: ids.admin!,
    },
  });

  await owner.attendanceRecord.createMany({
    data: [
      {
        companyId: A,
        employeeId: emp1.id,
        date: utcDate(todayIso),
        workedMinutes: 480,
        lateMinutes: 0,
        overtimeMinutes: 30,
        status: 'present',
        source: 'punches',
      },
      {
        companyId: A,
        employeeId: emp2.id,
        date: utcDate(todayIso),
        workedMinutes: 450,
        lateMinutes: 15,
        overtimeMinutes: 0,
        status: 'late',
        source: 'punches',
      },
    ],
  });

  const payRun = await owner.payrollRun.create({
    data: {
      companyId: A,
      runNo: 'PR-RPT-001',
      year: currentYear,
      month: currentMonth,
      payDate: utcDate(todayIso),
      currency: 'LKR',
      status: 'approved',
      totalGross: new Prisma.Decimal('300000.00'),
      totalDeductions: new Prisma.Decimal('30000.00'),
      totalNet: new Prisma.Decimal('270000.00'),
      totalEmployerContrib: new Prisma.Decimal('45000.00'),
      createdBy: ids.admin!,
    },
  });
  await owner.payrollItem.createMany({
    data: [
      {
        companyId: A,
        runId: payRun.id,
        payslipNo: 'PS-RPT-001',
        employeeId: emp1.id,
        basicSalary: new Prisma.Decimal('180000.00'),
        grossPay: new Prisma.Decimal('200000.00'),
        totalDeductions: new Prisma.Decimal('20000.00'),
        netPay: new Prisma.Decimal('180000.00'),
        employerContrib: new Prisma.Decimal('30000.00'),
      },
      {
        companyId: A,
        runId: payRun.id,
        payslipNo: 'PS-RPT-002',
        employeeId: emp2.id,
        basicSalary: new Prisma.Decimal('90000.00'),
        grossPay: new Prisma.Decimal('100000.00'),
        totalDeductions: new Prisma.Decimal('10000.00'),
        netPay: new Prisma.Decimal('90000.00'),
        employerContrib: new Prisma.Decimal('15000.00'),
      },
    ],
  });

  // ---- Seed CRM ----
  const cust = await owner.crmCustomer.create({
    data: {
      companyId: A,
      customerCode: 'CUST-RPT-1',
      type: 'business',
      name: 'Acme Corp',
      branchId: ids.branchHO!,
    },
  });
  ids.cust = cust.id;
  await owner.crmLead.createMany({
    data: [
      {
        companyId: A,
        leadNo: 'LD-RPT-001',
        firstName: 'Lead',
        lastName: 'HO',
        nameKey: 'lead ho|',
        status: 'qualified',
        branchId: ids.branchHO!,
      },
      {
        companyId: A,
        leadNo: 'LD-RPT-002',
        firstName: 'Lead',
        lastName: 'Kandy',
        nameKey: 'lead kandy|',
        status: 'new',
        branchId: ids.branchKandy!,
      },
      {
        companyId: A,
        leadNo: 'LD-RPT-003',
        firstName: 'Lead',
        lastName: 'Converted',
        nameKey: 'lead converted|',
        status: 'converted',
        convertedAt: new Date(),
        convertedCustomerId: cust.id,
        branchId: ids.branchHO!,
      },
    ],
  });
  const pipeline = await owner.crmPipeline.create({
    data: { companyId: A, name: 'Main Sales', isDefault: true },
  });
  const stage = await owner.crmPipelineStage.create({
    data: {
      companyId: A,
      pipelineId: pipeline.id,
      name: 'Proposal',
      position: 1,
      probability: new Prisma.Decimal('50.000000'),
    },
  });
  await owner.crmOpportunity.createMany({
    data: [
      {
        companyId: A,
        name: 'HO Enterprise Deal',
        pipelineId: pipeline.id,
        stageId: stage.id,
        customerId: cust.id,
        value: new Prisma.Decimal('100000.00'),
        probability: new Prisma.Decimal('50.000000'),
        currency: 'LKR',
        status: 'open',
        branchId: ids.branchHO!,
      },
      {
        companyId: A,
        name: 'Kandy SMB Deal',
        pipelineId: pipeline.id,
        stageId: stage.id,
        customerId: cust.id,
        value: new Prisma.Decimal('40000.00'),
        probability: new Prisma.Decimal('25.000000'),
        currency: 'LKR',
        status: 'open',
        branchId: ids.branchKandy!,
      },
    ],
  });
  await owner.crmTicket.create({
    data: {
      companyId: A,
      ticketNo: 'TKT-RPT-001',
      customerId: cust.id,
      subject: 'Urgent help',
      priority: 'high',
      status: 'open',
      branchId: ids.branchHO!,
      slaDueAt: new Date(Date.now() + 86_400_000),
    },
  });

  // ---- Seed Inventory ----
  const cat = await owner.productCategory.create({
    data: { companyId: A, code: 'HW', name: 'Hardware' },
  });
  const unit = await owner.unit.create({
    data: { companyId: A, code: 'EA', name: 'Each', decimals: 0 },
  });
  const whHO = await owner.warehouse.create({
    data: { companyId: A, branchId: ids.branchHO!, code: 'WH-HO', name: 'HO Warehouse' },
  });
  const whKdy = await owner.warehouse.create({
    data: { companyId: A, branchId: ids.branchKandy!, code: 'WH-KDY', name: 'Kandy Warehouse' },
  });
  const prod = await owner.product.create({
    data: {
      companyId: A,
      code: 'PRD-RPT-1',
      name: 'Barcode Scanner',
      categoryId: cat.id,
      unitId: unit.id,
      costPrice: new Prisma.Decimal('2500.00'),
      sellingPrice: new Prisma.Decimal('4000.00'),
    },
  });
  const variant = await owner.productVariant.create({
    data: {
      companyId: A,
      productId: prod.id,
      sku: 'SKU-RPT-001',
      name: 'Standard',
      isDefault: true,
    },
  });
  await owner.stockBalance.createMany({
    data: [
      {
        companyId: A,
        variantId: variant.id,
        warehouseId: whHO.id,
        qtyOnHand: new Prisma.Decimal('10.0000'),
        qtyReserved: new Prisma.Decimal('2.0000'),
        avgCost: new Prisma.Decimal('2500.0000'),
      },
      {
        companyId: A,
        variantId: variant.id,
        warehouseId: whKdy.id,
        qtyOnHand: new Prisma.Decimal('3.0000'),
        qtyReserved: new Prisma.Decimal('0.0000'),
        avgCost: new Prisma.Decimal('2500.0000'),
      },
    ],
  });
  // Low stock alert at Kandy (qty 3 <= reorderLevel 5), OK at HO (qty 10 > reorderLevel 5)
  await owner.reorderLevel.createMany({
    data: [
      {
        companyId: A,
        variantId: variant.id,
        warehouseId: whHO.id,
        reorderLevel: new Prisma.Decimal('5.0000'),
        reorderQty: new Prisma.Decimal('10.0000'),
      },
      {
        companyId: A,
        variantId: variant.id,
        warehouseId: whKdy.id,
        reorderLevel: new Prisma.Decimal('5.0000'),
        reorderQty: new Prisma.Decimal('10.0000'),
      },
    ],
  });

  // ---- Seed Procurement ----
  const sup = await owner.supplier.create({
    data: {
      companyId: A,
      supplierNo: 'SUP-RPT-001',
      name: 'Global Supplies',
      currency: 'LKR',
      createdBy: ids.admin!,
    },
  });
  await owner.purchaseRequisition.create({
    data: {
      companyId: A,
      branchId: ids.branchHO!,
      reqNo: 'PRQ-RPT-001',
      requestedBy: ids.admin!,
      status: 'pending_approval',
      estimatedTotal: new Prisma.Decimal('15000.00'),
    },
  });
  await owner.purchaseOrder.create({
    data: {
      companyId: A,
      branchId: ids.branchHO!,
      poNo: 'PO-RPT-001',
      supplierId: sup.id,
      warehouseId: whHO.id,
      orderDate: utcDate(todayIso),
      currency: 'LKR',
      subtotal: new Prisma.Decimal('50000.00'),
      totalAmount: new Prisma.Decimal('50000.00'),
      status: 'approved',
      createdBy: ids.admin!,
    },
  });

  // ---- Seed Sales & POS ----
  await owner.salesInvoice.create({
    data: {
      companyId: A,
      branchId: ids.branchHO!,
      invoiceNo: 'INV-RPT-001',
      customerId: cust.id,
      invoiceDate: utcDate(todayIso),
      dueDate: utcDate(todayIso),
      currency: 'LKR',
      subtotal: new Prisma.Decimal('80000.00'),
      taxAmount: new Prisma.Decimal('12000.00'),
      totalAmount: new Prisma.Decimal('92000.00'),
      paidAmount: new Prisma.Decimal('20000.00'),
      status: 'partially_paid',
      createdBy: ids.admin!,
    },
  });

  const reg = await owner.posRegister.create({
    data: {
      companyId: A,
      branchId: ids.branchKandy!,
      warehouseId: whKdy.id,
      code: 'REG-KDY-1',
      name: 'Kandy Counter 1',
    },
  });
  const shift = await owner.posShift.create({
    data: {
      companyId: A,
      branchId: ids.branchKandy!,
      registerId: reg.id,
      shiftNo: 'SHF-RPT-001',
      cashierId: ids.admin!,
      openingFloat: new Prisma.Decimal('5000.00'),
      status: 'open',
    },
  });
  await owner.posSale.create({
    data: {
      companyId: A,
      branchId: ids.branchKandy!,
      warehouseId: whKdy.id,
      shiftId: shift.id,
      receiptNo: 'RCP-RPT-001',
      currency: 'LKR',
      subtotal: new Prisma.Decimal('10000.00'),
      discountAmount: new Prisma.Decimal('500.00'),
      taxAmount: new Prisma.Decimal('500.00'),
      totalAmount: new Prisma.Decimal('10000.00'),
      cogsAmount: new Prisma.Decimal('6000.00'),
      status: 'completed',
      soldAt: new Date(),
      createdBy: ids.admin!,
    },
  });

  // ---- Seed Finance (GL + Posted Journal + AR/AP subledger) ----
  const cashAcc = await owner.glAccount.create({
    data: {
      companyId: A,
      code: '1010',
      name: 'Cash in Bank',
      type: 'asset',
      normalBalance: 'debit',
      isCash: true,
    },
  });
  const revAcc = await owner.glAccount.create({
    data: {
      companyId: A,
      code: '4010',
      name: 'Sales Revenue',
      type: 'revenue',
      normalBalance: 'credit',
    },
  });
  const fy = await owner.fiscalYear.create({
    data: {
      companyId: A,
      name: `FY ${currentYear}`,
      startDate: utcDate(`${currentYear}-01-01`),
      endDate: utcDate(`${currentYear}-12-31`),
    },
  });
  const fp = await owner.fiscalPeriod.create({
    data: {
      companyId: A,
      fiscalYearId: fy.id,
      number: currentMonth,
      name: `Period ${currentMonth}`,
      startDate: utcDate(monthStartIso),
      endDate: utcDate(`${currentYear}-12-31`),
      status: 'open',
    },
  });
  const je = await owner.journalEntry.create({
    data: {
      companyId: A,
      entryNo: 'JE-RPT-001',
      entryDate: utcDate(todayIso),
      periodId: fp.id,
      status: 'draft',
      description: 'Cash sale posting',
      lines: {
        create: [
          {
            companyId: A,
            lineNo: 1,
            accountId: cashAcc.id,
            debit: new Prisma.Decimal('75000.00'),
            credit: new Prisma.Decimal('0.00'),
            branchId: ids.branchHO!,
          },
          {
            companyId: A,
            lineNo: 2,
            accountId: revAcc.id,
            debit: new Prisma.Decimal('0.00'),
            credit: new Prisma.Decimal('75000.00'),
            branchId: ids.branchHO!,
          },
        ],
      },
    },
  });
  await owner.journalEntry.update({
    where: { id: je.id },
    data: { status: 'posted', postedAt: new Date() },
  });
  await owner.finSubledgerDoc.createMany({
    data: [
      {
        companyId: A,
        ledger: 'ar',
        kind: 'invoice',
        docNo: 'AR-RPT-001',
        partyId: cust.id,
        partyName: 'Acme Corp',
        docDate: utcDate(todayIso),
        dueDate: utcDate(todayIso),
        amount: new Prisma.Decimal('92000.00'),
        allocated: new Prisma.Decimal('20000.00'),
        status: 'partial',
        journalEntryId: je.id,
      },
      {
        companyId: A,
        ledger: 'ap',
        kind: 'bill',
        docNo: 'AP-RPT-001',
        partyId: sup.id,
        partyName: 'Global Supplies',
        docDate: utcDate(todayIso),
        dueDate: utcDate(todayIso),
        amount: new Prisma.Decimal('50000.00'),
        allocated: new Prisma.Decimal('0.00'),
        status: 'open',
        journalEntryId: je.id,
      },
    ],
  });

  // ---- Seed Projects ----
  const proj = await owner.project.create({
    data: {
      companyId: A,
      projectNo: 'PRJ-RPT-001',
      name: 'ERP Rollout',
      clientName: 'Acme Corp',
      status: 'active',
      branchId: ids.branchHO!,
      budgetHours: new Prisma.Decimal('100.00'),
      createdBy: ids.admin!,
    },
  });
  ids.proj = proj.id;
  await owner.projectBudgetLine.create({
    data: {
      companyId: A,
      projectId: proj.id,
      category: 'labour',
      amount: new Prisma.Decimal('200000.00'),
    },
  });
  const ts = await owner.timesheet.create({
    data: {
      companyId: A,
      timesheetNo: 'TS-RPT-001',
      employeeId: emp1.id,
      periodStart: utcDate(monthStartIso),
      periodEnd: utcDate(todayIso),
      status: 'draft',
      totalHours: new Prisma.Decimal('12.50'),
      createdBy: ids.admin!,
    },
  });
  await owner.timeEntry.create({
    data: {
      companyId: A,
      timesheetId: ts.id,
      employeeId: emp1.id,
      projectId: proj.id,
      workDate: utcDate(todayIso),
      hours: new Prisma.Decimal('12.50'),
      costRate: new Prisma.Decimal('2000.00'),
      costAmount: new Prisma.Decimal('25000.00'),
    },
  });
  await owner.timesheet.update({
    where: { id: ts.id },
    data: { status: 'approved' },
  });
  await owner.projectCostEntry.create({
    data: {
      companyId: A,
      projectId: proj.id,
      employeeId: emp1.id,
      category: 'labour',
      kind: 'posting',
      sourceType: 'time_entry',
      sourceId: ts.id,
      amount: new Prisma.Decimal('25000.00'),
      hours: new Prisma.Decimal('12.50'),
      effectiveDate: utcDate(todayIso),
    },
  });

  const mod = await Test.createTestingModule({
    imports: [AppModule, ReportingModule],
  }).compile();
  app = mod.createNestApplication();
  configureApp(app, ['http://localhost:3000']);
  await app.init();
  audit = app.get(AuditService);
  reportingService = app.get(ReportingService);
}, 120_000);

afterAll(async () => {
  await cleanup();
  await app?.close();
  await owner.$disconnect();
});

describe('Reporting & Analytics (RPT-01..05)', () => {
  describe('Executive Dashboard (GET /reports/dashboard)', () => {
    it('aggregates live KPIs matching seeded source records across all modules', async () => {
      const admin = await as('admin');
      const res = await admin.get(`/reports/dashboard?from=${monthStartIso}&to=${todayIso}`);
      expect(res.status).toBe(200);
      const d = res.body.data;

      expect(d.currency).toBe('LKR');
      expect(d.range).toEqual({ from: monthStartIso, to: todayIso });

      // HR: 2 active (1 terminated excluded), 1 pending leave, 2 today attendance (1 present, 1 late)
      expect(d.hr.activeEmployees).toBe(2);
      expect(d.hr.pendingLeaveRequests).toBe(1);
      expect(d.hr.todayAttendance.total).toBe(2);
      expect(d.hr.todayAttendance.present).toBe(1);
      expect(d.hr.todayAttendance.late).toBe(1);

      // CRM: 2 open leads (converted excluded), open pipeline 140000.00, weighted 50000 + 10000 = 60000.00, 1 open ticket
      expect(d.crm.openLeads).toBe(2);
      expect(d.crm.openOpportunities).toBe(2);
      expect(d.crm.openPipelineValue).toBe('140000.00');
      expect(d.crm.weightedForecast).toBe('60000.00');
      expect(d.crm.openSupportTickets).toBe(1);

      // Inventory: 1 product, 1 variant, valuation (10 + 3) * 2500 = 32500.00, 1 low-stock (Kandy: 3 <= 5)
      expect(d.inventory.totalProducts).toBe(1);
      expect(d.inventory.totalVariants).toBe(1);
      expect(d.inventory.totalValuation).toBe('32500.00');
      expect(d.inventory.lowStockItems).toBe(1);

      // Procurement: 1 open PO of 50000.00, 1 pending requisition
      expect(d.procurement.openPurchaseOrders).toBe(1);
      expect(d.procurement.openPurchaseOrdersValue).toBe('50000.00');
      expect(d.procurement.pendingRequisitions).toBe(1);

      // Sales & POS: 92000.00 invoice + 10000.00 POS = 102000.00
      expect(d.salesAndPos.salesInvoicesCount).toBe(1);
      expect(d.salesAndPos.salesInvoicesTotal).toBe('92000.00');
      expect(d.salesAndPos.posSalesCount).toBe(1);
      expect(d.salesAndPos.posSalesTotal).toBe('10000.00');
      expect(d.salesAndPos.combinedSalesTotal).toBe('102000.00');

      // Finance: 1 posted journal, cash 75000.00, AR open 92000-20000 = 72000.00, AP open 50000.00
      expect(d.finance.postedJournalsCount).toBe(1);
      expect(d.finance.cashBalance).toBe('75000.00');
      expect(d.finance.arOpenTotal).toBe('72000.00');
      expect(d.finance.apOpenTotal).toBe('50000.00');

      // Projects: 1 active project, 12.50 logged hours
      expect(d.projects.activeProjects).toBe(1);
      expect(d.projects.loggedHours).toBe('12.50');
    });

    it('enforces branch scoping via ctx.branchIds and rejects out-of-scope branch filters cleanly', async () => {
      const kandyUser = await as('branchViewer');
      const res = await kandyUser.get(`/reports/dashboard?from=${monthStartIso}&to=${todayIso}`);
      expect(res.status).toBe(200);
      const d = res.body.data;

      // Kandy branch only: 1 employee, 0 pending leaves, 1 late attendance, 1 lead, 40000 opp (10000 weighted),
      // 3 * 2500 = 7500 inventory, 1 low stock, 0 HO POs, 0 HO invoices, 10000 POS, 0 HO projects
      expect(d.hr.activeEmployees).toBe(1);
      expect(d.hr.pendingLeaveRequests).toBe(0);
      expect(d.hr.todayAttendance.late).toBe(1);
      expect(d.hr.todayAttendance.present).toBe(0);
      expect(d.crm.openLeads).toBe(1);
      expect(d.crm.openPipelineValue).toBe('40000.00');
      expect(d.crm.weightedForecast).toBe('10000.00');
      expect(d.inventory.totalValuation).toBe('7500.00');
      expect(d.inventory.lowStockItems).toBe(1);
      expect(d.salesAndPos.salesInvoicesTotal).toBe('0.00');
      expect(d.salesAndPos.posSalesTotal).toBe('10000.00');
      expect(d.projects.activeProjects).toBe(0);

      // Requesting HO branch while scoped to Kandy returns empty/zero scope (no leakage)
      const hoAttempt = await kandyUser.get(
        `/reports/dashboard?from=${monthStartIso}&to=${todayIso}&branchId=${ids.branchHO}`,
      );
      expect(hoAttempt.status).toBe(200);
      expect(hoAttempt.body.data.hr.activeEmployees).toBe(0);
      expect(hoAttempt.body.data.crm.openLeads).toBe(0);
    });

    it('rejects invalid date ranges (>366 days or to < from)', async () => {
      const viewer = await as('viewer');
      const reversed = await viewer.get('/reports/dashboard?from=2026-06-10&to=2026-06-01');
      expect(reversed.status).toBe(422);
      expect(reversed.body.error.code).toBe('INVALID_RANGE');

      const tooWide = await viewer.get('/reports/dashboard?from=2025-01-01&to=2026-06-01');
      expect(tooWide.status).toBe(422);
      expect(tooWide.body.error.code).toBe('RANGE_TOO_LARGE');

      const badDate = await viewer.get('/reports/dashboard?from=2026-02-30&to=2026-03-01');
      expect(badDate.status).toBe(400);
      expect(badDate.body.error.code).toBe('INVALID_DATE');
    });
  });

  describe('Tabular Reports (GET /reports/run/:reportType)', () => {
    it('runs all 9 supported tabular reports with accurate totals and filters', async () => {
      const viewer = await as('viewer');

      // 1. hr_headcount + department filter
      const hc = await viewer.get(`/reports/run/hr_headcount?departmentId=${ids.deptEng}&status=active`);
      expect(hc.status).toBe(200);
      expect(hc.body.data.rows).toHaveLength(1);
      expect(hc.body.data.rows[0].employeeNo).toBe('RPT-EMP-001');

      // 2. attendance_monthly
      const att = await viewer.get(`/reports/run/attendance_monthly?year=${currentYear}&month=${currentMonth}`);
      expect(att.status).toBe(200);
      expect(att.body.data.summary.totalWorkedMinutes).toBe(930);
      expect(att.body.data.summary.totalOvertimeMinutes).toBe(30);

      // 3. payroll_summary
      const pay = await viewer.get(`/reports/run/payroll_summary?year=${currentYear}&month=${currentMonth}`);
      expect(pay.status).toBe(200);
      expect(pay.body.data.summary.totalGross).toBe('300000.00');
      expect(pay.body.data.summary.totalNet).toBe('270000.00');

      // 4. crm_pipeline
      const crm = await viewer.get('/reports/run/crm_pipeline?status=open');
      expect(crm.status).toBe(200);
      expect(crm.body.data.summary.totalValue).toBe('140000.00');
      expect(crm.body.data.summary.totalWeightedValue).toBe('60000.00');

      // 5. inventory_valuation
      const inv = await viewer.get('/reports/run/inventory_valuation');
      expect(inv.status).toBe(200);
      expect(inv.body.data.summary.totalValuation).toBe('32500.00');

      // 6. sales_summary
      const sls = await viewer.get(`/reports/run/sales_summary?from=${monthStartIso}&to=${todayIso}`);
      expect(sls.status).toBe(200);
      expect(sls.body.data.summary.totalAmount).toBe('92000.00');
      expect(sls.body.data.summary.totalOutstanding).toBe('72000.00');

      // 7. pos_daily
      const pos = await viewer.get(`/reports/run/pos_daily?from=${monthStartIso}&to=${todayIso}`);
      expect(pos.status).toBe(200);
      expect(pos.body.data.summary.totalSalesCount).toBe(1);
      expect(pos.body.data.summary.totalAmount).toBe('10000.00');
      expect(pos.body.data.summary.totalGrossProfit).toBe('3500.00');

      // 8. finance_trial_balance
      const tb = await viewer.get(`/reports/run/finance_trial_balance?from=${monthStartIso}&to=${todayIso}`);
      expect(tb.status).toBe(200);
      expect(tb.body.data.summary.totalDebit).toBe('75000.00');
      expect(tb.body.data.summary.totalCredit).toBe('75000.00');
      expect(tb.body.data.summary.isBalanced).toBe(true);

      // 9. project_costs
      const prj = await viewer.get('/reports/run/project_costs');
      expect(prj.status).toBe(200);
      expect(prj.body.data.summary.totalBudget).toBe('200000.00');
      expect(prj.body.data.summary.totalActualCost).toBe('25000.00');
      expect(prj.body.data.summary.totalVariance).toBe('175000.00');
      expect(prj.body.data.summary.totalLoggedHours).toBe('12.50');

      // Unknown report type -> 400
      const unknown = await viewer.get('/reports/run/does_not_exist');
      expect(unknown.status).toBe(400);
      expect(unknown.body.error.code).toBe('UNKNOWN_REPORT_TYPE');
    });
  });

  describe('Exports (GET /reports/export/:reportType) & Formula Neutralisation', () => {
    it('exports CSV with attachment, nosniff headers, formula injection neutralisation, and execution audit', async () => {
      const exporter = await as('exporter');
      const res = await exporter.get('/reports/export/hr_headcount?format=csv');
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.headers['content-disposition']).toMatch(
        /^attachment; filename="hr_headcount_\d{4}-\d{2}-\d{2}\.csv"$/,
      );
      expect(res.headers['x-content-type-options']).toBe('nosniff');

      // Verify spreadsheet formula injection `=SUM(A1) FormulaUser` is neutralised with leading `'`
      expect(res.text).toContain("'=SUM(A1) FormulaUser");
      expect(res.text).not.toContain(',=SUM(A1)');

      // JSON export format also supported
      const jsonRes = await exporter.get('/reports/export/finance_trial_balance?format=json');
      expect(jsonRes.status).toBe(200);
      expect(jsonRes.headers['content-type']).toContain('application/json');
      expect(jsonRes.headers['content-disposition']).toMatch(/attachment; filename="finance_trial_balance_/);
      expect(jsonRes.headers['x-content-type-options']).toBe('nosniff');
      const parsed = JSON.parse(jsonRes.text) as { summary: { isBalanced: boolean } };
      expect(parsed.summary.isBalanced).toBe(true);

      // Both exports recorded in execution history
      const hist = await exporter.get('/reports/executions');
      expect(hist.status).toBe(200);
      expect(hist.body.data.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('Scheduled Reports CRUD, Optimistic Locking, Manual Run & Due Scheduler', () => {
    it('creates, updates with optimistic locking, triggers manual run, records history, and runs due schedules', async () => {
      const admin = await as('admin');

      // Create schedule
      const createRes = await admin.post('/reports/schedules', {
        name: 'Weekly Headcount Pack',
        reportType: 'hr_headcount',
        format: 'csv',
        cadence: 'weekly',
        filters: { status: 'active' },
        recipients: ['exec@reporting.invalid'],
      });
      expect(createRes.status).toBe(201);
      const sched = createRes.body.data;
      expect(sched.version).toBe(1);
      expect(sched.nextRunAt).toBeTruthy();
      expect(sched.lastRunAt).toBeNull();

      // Duplicate name rejected (409)
      const dupRes = await admin.post('/reports/schedules', {
        name: 'Weekly Headcount Pack',
        reportType: 'hr_headcount',
      });
      expect(dupRes.status).toBe(409);
      expect(dupRes.body.error.code).toBe('DUPLICATE_SCHEDULE_NAME');

      // List schedules with pagination and invalid sort rejection
      const listRes = await admin.get('/reports/schedules?sort=name');
      expect(listRes.status).toBe(200);
      expect(listRes.body.data.some((s: { id: string }) => s.id === sched.id)).toBe(true);

      const badSort = await admin.get('/reports/schedules?sort=hackedField');
      expect(badSort.status).toBe(400);

      // Update schedule (version 1 -> 2)
      const updRes = await admin.patch(`/reports/schedules/${sched.id}`, {
        version: 1,
        cadence: 'daily',
        name: 'Daily Headcount Pack',
      });
      expect(updRes.status).toBe(200);
      expect(updRes.body.data.version).toBe(2);
      expect(updRes.body.data.cadence).toBe('daily');

      // Stale version -> 409 VERSION_MISMATCH
      const staleRes = await admin.patch(`/reports/schedules/${sched.id}`, {
        version: 1,
        cadence: 'monthly',
      });
      expect(staleRes.status).toBe(409);
      expect(staleRes.body.error.code).toBe('VERSION_MISMATCH');

      // Manual trigger (POST /reports/schedules/:id/run)
      const runRes = await admin.post(`/reports/schedules/${sched.id}/run`);
      expect(runRes.status).toBe(200);
      expect(runRes.body.data.execution.status).toBe('completed');
      expect(runRes.body.data.execution.rowCount).toBe(2);
      expect(runRes.body.data.schedule.lastRunAt).toBeTruthy();
      expect(runRes.body.data.schedule.nextRunAt).toBeTruthy();

      // Execution history filtered by scheduledReportId
      const execs = await admin.get(`/reports/executions?scheduledReportId=${sched.id}`);
      expect(execs.status).toBe(200);
      expect(execs.body.data).toHaveLength(1);
      expect(execs.body.data[0].rowCount).toBe(2);

      // Background scheduler helper: runDueSchedulesForCompany executes due schedules
      await owner.scheduledReport.update({
        where: { id: sched.id },
        data: { nextRunAt: new Date(Date.now() - 60_000) },
      });
      const dueResult = await reportingService.runDueSchedulesForCompany(A);
      expect(dueResult.processed).toBe(1);
      expect(dueResult.succeeded).toBe(1);
      expect(dueResult.failed).toBe(0);

      // Calling again immediately is a no-op (nextRunAt moved forward)
      const secondRun = await reportingService.runDueSchedulesForCompany(A);
      expect(secondRun.processed).toBe(0);

      // Delete schedule (execution rows remain with scheduledReportId = null via ON DELETE SET NULL)
      const delRes = await admin.del(`/reports/schedules/${sched.id}`);
      expect(delRes.status).toBe(200);
      const afterDel = await admin.get(`/reports/schedules/${sched.id}`);
      expect(afterDel.status).toBe(404);
    });
  });

  describe('Permissions, Cross-Company Isolation & Audit Chain', () => {
    it('enforces reports.view vs reports.export vs reports.schedules.manage', async () => {
      const plain = await as('plainEmp');
      const viewer = await as('viewer');
      const exporter = await as('exporter');

      // Employee (no reports.*) denied everywhere
      expect((await plain.get('/reports/dashboard')).status).toBe(403);
      expect((await plain.get('/reports/run/hr_headcount')).status).toBe(403);
      expect((await plain.get('/reports/export/hr_headcount')).status).toBe(403);
      expect((await plain.get('/reports/schedules')).status).toBe(403);
      expect((await plain.get('/reports/executions')).status).toBe(403);

      // Viewer (reports.view only): can view dashboard/run/executions, cannot export or manage schedules
      expect((await viewer.get('/reports/dashboard')).status).toBe(200);
      expect((await viewer.get('/reports/run/hr_headcount')).status).toBe(200);
      expect((await viewer.get('/reports/export/hr_headcount')).status).toBe(403);
      expect((await viewer.get('/reports/schedules')).status).toBe(403);
      expect(
        (await viewer.post('/reports/schedules', { name: 'Blocked', reportType: 'hr_headcount' }))
          .status,
      ).toBe(403);

      // Exporter (reports.view + reports.export): can export, cannot manage schedules
      expect((await exporter.get('/reports/export/hr_headcount')).status).toBe(200);
      expect((await exporter.get('/reports/schedules')).status).toBe(403);
      expect(
        (await exporter.post('/reports/schedules', { name: 'Blocked2', reportType: 'hr_headcount' }))
          .status,
      ).toBe(403);
    });

    it('isolates companies completely via RLS (404 on other-company schedules, zero cross-tenant data)', async () => {
      const admin = await as('admin');
      const outsider = await as('outsider');

      const created = await admin.post('/reports/schedules', {
        name: 'Alpha Private Schedule',
        reportType: 'hr_headcount',
      });
      expect(created.status).toBe(201);
      const schedId = created.body.data.id as string;

      // Company B cannot see Company A's schedule (404, never 403)
      expect((await outsider.get(`/reports/schedules/${schedId}`)).status).toBe(404);
      expect(
        (await outsider.patch(`/reports/schedules/${schedId}`, { version: 1, name: 'Hijack' }))
          .status,
      ).toBe(404);
      expect((await outsider.post(`/reports/schedules/${schedId}/run`)).status).toBe(404);
      expect((await outsider.del(`/reports/schedules/${schedId}`)).status).toBe(404);

      // Company B dashboard only sees its own 1 employee, never Company A's data
      const bDash = await outsider.get(`/reports/dashboard?from=${monthStartIso}&to=${todayIso}`);
      expect(bDash.status).toBe(200);
      expect(bDash.body.data.hr.activeEmployees).toBe(1);
      expect(bDash.body.data.crm.openLeads).toBe(0);
      expect(bDash.body.data.inventory.totalValuation).toBe('0.00');
      expect(bDash.body.data.finance.postedJournalsCount).toBe(0);
    });

    it('preserves a valid tamper-evident audit hash chain', async () => {
      const chain = await audit.verifyChain(A);
      expect(chain.ok).toBe(true);
      expect(chain.checked).toBeGreaterThan(0);
    });
  });
});
