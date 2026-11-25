import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/database/prisma.service';
import { PrismaClient } from '../src/generated/prisma/client';
import { AuditService } from '../src/modules/audit/audit.service';
import { PasswordService } from '../src/modules/auth/password.service';
import { OutboxDispatcher } from '../src/modules/outbox/outbox.dispatcher';
import { OutboxService } from '../src/modules/outbox/outbox.service';
import { seedPermissionsAndRoles } from '../src/modules/rbac/seed';

const PASSWORD = 'Correct-Horse-Battery-9';
const owner = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_MIGRATOR_URL }) });
const passwords = new PasswordService();
const email = (n: string) => `${n}@finance.invalid`;

// Dates relative to the current calendar year in Asia/Colombo so tests pass on any day.
const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const year = Number(todayIso.slice(0, 4));
const d = (mmdd: string) => `${year}-${mmdd}`;

let app: INestApplication;
let prisma: PrismaService;
let audit: AuditService;
let outbox: OutboxService;
let dispatcher: OutboxDispatcher;
let A: string;
let B: string;
let roles: Map<string, string>;
const ids: Record<string, string> = {};

async function cleanup() {
  const users = await owner.user.findMany({ where: { email: { endsWith: '@finance.invalid' } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const cids = (await owner.company.findMany({ where: { name: { startsWith: 'FinTest ' } }, select: { id: true } })).map((c) => c.id);

  if (cids.length > 0) {
    const where = { companyId: { in: cids } };
    // Temporarily disable USER immutability triggers inside a single transaction for test fixture teardown only.
    await owner.$transaction(async (tx) => {
      await tx.$executeRaw`ALTER TABLE fin_allocations DISABLE TRIGGER USER`;
      await tx.$executeRaw`ALTER TABLE fin_statement_lines DISABLE TRIGGER USER`;
      await tx.$executeRaw`ALTER TABLE fin_reconciliations DISABLE TRIGGER USER`;
      await tx.$executeRaw`ALTER TABLE posting_rules DISABLE TRIGGER USER`;
      await tx.$executeRaw`ALTER TABLE journal_lines DISABLE TRIGGER USER`;
      await tx.$executeRaw`ALTER TABLE journal_entries DISABLE TRIGGER USER`;

      await tx.finAllocation.deleteMany({ where });
      await tx.finStatementLine.deleteMany({ where });
      await tx.finReconciliation.deleteMany({ where });
      await tx.finPayment.deleteMany({ where });
      await tx.finSubledgerDoc.deleteMany({ where });
      await tx.finBankAccount.deleteMany({ where });
      await tx.finTaxCode.deleteMany({ where });
      await tx.postingFailure.deleteMany({ where });
      await tx.postingRule.deleteMany({ where });
      await tx.journalLine.deleteMany({ where });
      await tx.journalEntry.updateMany({ where, data: { reversesId: null, reversedById: null } });
      await tx.journalEntry.deleteMany({ where });
      await tx.fiscalPeriod.deleteMany({ where });
      await tx.fiscalYear.deleteMany({ where });
      await tx.glAccount.updateMany({ where, data: { parentId: null } });
      await tx.glAccount.deleteMany({ where });
      await tx.glAccountCategory.deleteMany({ where });

      await tx.$executeRaw`ALTER TABLE fin_allocations ENABLE TRIGGER USER`;
      await tx.$executeRaw`ALTER TABLE fin_statement_lines ENABLE TRIGGER USER`;
      await tx.$executeRaw`ALTER TABLE fin_reconciliations ENABLE TRIGGER USER`;
      await tx.$executeRaw`ALTER TABLE posting_rules ENABLE TRIGGER USER`;
      await tx.$executeRaw`ALTER TABLE journal_lines ENABLE TRIGGER USER`;
      await tx.$executeRaw`ALTER TABLE journal_entries ENABLE TRIGGER USER`;
    });

    await owner.document.deleteMany({ where });
    await owner.outboxEvent.deleteMany({ where });
    await owner.numberSequence.deleteMany({ where });
    await owner.numberSequenceConfig.deleteMany({ where });
    await owner.branch.deleteMany({ where });
  }

  if (uids.length > 0 || cids.length > 0) {
    await owner.userSession.deleteMany({ where: { userId: { in: uids } } });
    await owner.userRoleAssignment.deleteMany({ where: { OR: [{ userId: { in: uids } }, { companyId: { in: cids } }] } });
    await owner.user.deleteMany({ where: { id: { in: uids } } });
    await owner.company.deleteMany({ where: { id: { in: cids } } });
  }
}

async function mkUser(name: string, role: string, company = A) {
  const u = await owner.user.create({ data: { email: email(name), fullName: name, passwordHash: await passwords.hash(PASSWORD) } });
  await owner.userRoleAssignment.create({ data: { userId: u.id, roleId: roles.get(role)!, companyId: company } });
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
    del: (u: string) => agent.delete(`/api/v1${u}`).set('x-csrf-token', csrf),
  };
}

type Client = Awaited<ReturnType<typeof as>>;

describe('Finance & Accounting (e2e)', () => {
  let mgr: Client; // Finance Manager (Company A)
  let acc: Client; // Accountant (Company A — no periods.close, no journals.reverse, no config.manage)
  let emp: Client; // Employee (Company A — zero accounting permissions)
  let mgrB: Client; // Finance Manager (Company B — tenant isolation)

  beforeAll(async () => {
    await cleanup();
    roles = await seedPermissionsAndRoles(owner);
    A = (await owner.company.create({ data: { name: 'FinTest Company A', timezone: 'Asia/Colombo', baseCurrency: 'USD' } })).id;
    B = (await owner.company.create({ data: { name: 'FinTest Company B', timezone: 'Asia/Colombo', baseCurrency: 'USD' } })).id;
    ids.hq = (await owner.branch.create({ data: { companyId: A, code: 'HQ', name: 'Head Office' } })).id;

    await mkUser('finmgr', 'Finance Manager', A);
    await mkUser('accountant', 'Accountant', A);
    await mkUser('employee', 'Employee', A);
    await mkUser('finmgrb', 'Finance Manager', B);

    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    configureApp(app, ['http://localhost:3000']);
    await app.init();

    prisma = app.get(PrismaService);
    audit = app.get(AuditService);
    outbox = app.get(OutboxService);
    dispatcher = app.get(OutboxDispatcher);

    mgr = await as('finmgr');
    acc = await as('accountant');
    emp = await as('employee');
    mgrB = await as('finmgrb');
  }, 60_000);

  afterAll(async () => {
    await cleanup();
    await app?.close();
    await owner.$disconnect();
  }, 60_000);

  // =========================================================================
  // 1. Authorization & Chart of Accounts + Cycle Prevention
  // =========================================================================

  describe('Chart of Accounts & Permissions', () => {
    it('enforces permissions on finance endpoints (401/403)', async () => {
      const unauth = await request(app.getHttpServer()).get('/api/v1/finance/accounts');
      expect(unauth.status).toBe(401);

      const forbidden = await emp.get('/finance/accounts');
      expect(forbidden.status).toBe(403);

      // Accountant cannot create fiscal years (accounting.config.manage) or close periods
      const noCfg = await acc.post('/finance/fiscal-years', { name: 'FY-NO', startDate: d('01-01'), endDate: d('12-31') });
      expect(noCfg.status).toBe(403);
    });

    it('creates categories, CoA hierarchy, enforces cash/type rules, optimistic lock, and prevents cycles', async () => {
      // Categories with cashFlowSection
      const catOp = await mgr.post('/finance/account-categories', { code: 'OP', name: 'Operating', cashFlowSection: 'operating' });
      expect(catOp.status).toBe(201);
      ids.catOp = catOp.body.data.id;

      const catInv = await mgr.post('/finance/account-categories', { code: 'INV', name: 'Investing', cashFlowSection: 'investing' });
      expect(catInv.status).toBe(201);
      ids.catInv = catInv.body.data.id;

      const catFin = await mgr.post('/finance/account-categories', { code: 'FIN', name: 'Financing', cashFlowSection: 'financing' });
      expect(catFin.status).toBe(201);
      ids.catFin = catFin.body.data.id;

      // Header account (non-postable)
      const assetsHdr = await mgr.post('/finance/accounts', { code: '1000', name: 'Assets', type: 'asset', isPostable: false });
      expect(assetsHdr.status).toBe(201);
      ids.assetsHdr = assetsHdr.body.data.id;

      // Reject cash flag on non-postable or non-asset account
      const badCash = await mgr.post('/finance/accounts', { code: '4999', name: 'Bad Cash', type: 'revenue', isCash: true });
      expect(badCash.status).toBe(422);
      expect(badCash.body.error.code).toBe('INVALID_CASH_ACCOUNT');

      // Core GL accounts
      const createAcc = async (body: object) => {
        const r = await mgr.post('/finance/accounts', body);
        expect(r.status).toBe(201);
        return r.body.data.id as string;
      };

      ids.cash = await createAcc({ code: '1010', name: 'Main Bank', type: 'asset', parentId: ids.assetsHdr, isCash: true });
      ids.ar = await createAcc({ code: '1100', name: 'Accounts Receivable', type: 'asset', parentId: ids.assetsHdr, categoryId: ids.catOp });
      ids.equipment = await createAcc({ code: '1500', name: 'Equipment', type: 'asset', parentId: ids.assetsHdr, categoryId: ids.catInv });
      ids.taxInput = await createAcc({ code: '1250', name: 'Input VAT', type: 'asset', parentId: ids.assetsHdr, categoryId: ids.catOp });
      ids.ap = await createAcc({ code: '2000', name: 'Accounts Payable', type: 'liability', categoryId: ids.catOp });
      ids.taxOutput = await createAcc({ code: '2100', name: 'Output VAT', type: 'liability', categoryId: ids.catOp });
      ids.payrollPayable = await createAcc({ code: '2200', name: 'Payroll Payable', type: 'liability', categoryId: ids.catOp });
      ids.capital = await createAcc({ code: '3000', name: 'Owner Capital', type: 'equity', categoryId: ids.catFin });
      ids.revenue = await createAcc({ code: '4000', name: 'Sales Revenue', type: 'revenue', categoryId: ids.catOp });
      ids.rentExp = await createAcc({ code: '5000', name: 'Rent Expense', type: 'expense', categoryId: ids.catOp });
      ids.salaryExp = await createAcc({ code: '5100', name: 'Salary Expense', type: 'expense', categoryId: ids.catOp });

      // Cycle prevention: Assets (parent) -> Cash (child), trying to set Assets.parentId = Cash must fail
      const cycle = await mgr.patch(`/finance/accounts/${ids.assetsHdr}`, { version: 1, parentId: ids.cash });
      expect(cycle.status).toBe(422);
      expect(cycle.body.error.code).toBe('ACCOUNT_CYCLE');

      // Optimistic locking
      const upd1 = await mgr.patch(`/finance/accounts/${ids.rentExp}`, { version: 1, description: 'Office lease' });
      expect(upd1.status).toBe(200);
      expect(upd1.body.data.version).toBe(2);
      const stale = await mgr.patch(`/finance/accounts/${ids.rentExp}`, { version: 1, description: 'Stale write' });
      expect(stale.status).toBe(409);
      expect(stale.body.error.code).toBe('VERSION_MISMATCH');

      // Tree view works & sort allow-list rejects unknown sort
      const tree = await mgr.get('/finance/accounts/tree');
      expect(tree.status).toBe(200);
      const badSort = await mgr.get('/finance/accounts?sort=unknownField');
      expect(badSort.status).toBe(400);
    });
  });

  // =========================================================================
  // 2. Fiscal Years & Periods (Close blocks posting at service + DB trigger)
  // =========================================================================

  describe('Fiscal Years & Period Controls', () => {
    it('creates a fiscal year with 12 auto-generated monthly periods and prevents overlap', async () => {
      const fy = await mgr.post('/finance/fiscal-years', {
        name: `FY${year}`,
        startDate: d('01-01'),
        endDate: d('12-31'),
      });
      expect(fy.status).toBe(201);
      expect(fy.body.data.periods).toHaveLength(12);
      ids.fy = fy.body.data.id;
      ids.p1 = fy.body.data.periods[0].id; // Jan
      ids.p2 = fy.body.data.periods[1].id; // Feb

      const overlap = await mgr.post('/finance/fiscal-years', {
        name: `FY${year}-DUP`,
        startDate: d('06-01'),
        endDate: `${year + 1}-05-31`,
      });
      expect(overlap.status).toBe(409);
      expect(overlap.body.error.code).toBe('FISCAL_YEAR_OVERLAP');
    });

    it('blocks posting into a closed period (both API and DB trigger)', async () => {
      // Create a draft in Jan
      const draft = await acc.post('/finance/journals', {
        entryDate: d('01-15'),
        description: 'Jan draft before close',
        lines: [
          { accountId: ids.cash, debit: '500.00', credit: '0' },
          { accountId: ids.capital, debit: '0', credit: '500.00' },
        ],
      });
      expect(draft.status).toBe(201);
      const draftId = draft.body.data.id as string;

      // Close January
      const closed = await mgr.post(`/finance/fiscal-periods/${ids.p1}/close`, { version: 1 });
      expect(closed.status).toBe(200);
      expect(closed.body.data.status).toBe('closed');

      // Posting into closed Jan must fail at service layer
      const failPost = await acc.post(`/finance/journals/${draftId}/post`, {});
      expect(failPost.status).toBe(422);
      expect(failPost.body.error.code).toBe('PERIOD_CLOSED');

      // Verify DB trigger ALSO refuses direct SQL posting into closed period
      await expect(
        prisma.withTenant({ companyId: A }, (tx) =>
          tx.$executeRaw`UPDATE journal_entries SET status = 'posted', entry_no = 'JV-BYPASS', posted_at = NOW() WHERE id = ${draftId}::uuid`,
        ),
      ).rejects.toThrow(/PERIOD_CLOSED/);

      // Reopen Jan and clean up the test draft
      const reopened = await mgr.post(`/finance/fiscal-periods/${ids.p1}/reopen`, { version: 2 });
      expect(reopened.status).toBe(200);
      expect(reopened.body.data.status).toBe('open');

      const del = await acc.del(`/finance/journals/${draftId}`);
      expect(del.status).toBe(200);
    });
  });

  // =========================================================================
  // 3. Journals: Unbalanced rejection, Post, Immutability DB Trigger, Reversal
  // =========================================================================

  describe('Journals Lifecycle & Immutability', () => {
    it('rejects header accounts & unbalanced postings, posts balanced journals, enforces DB immutability, and reverses cleanly', async () => {
      // Reject non-postable header account
      const hdrErr = await acc.post('/finance/journals', {
        entryDate: d('02-01'),
        description: 'Header attempt',
        lines: [
          { accountId: ids.assetsHdr, debit: '100', credit: '0' },
          { accountId: ids.capital, debit: '0', credit: '100' },
        ],
      });
      expect(hdrErr.status).toBe(422);
      expect(hdrErr.body.error.code).toBe('ACCOUNT_NOT_POSTABLE');

      // Create unbalanced draft -> post must fail with JOURNAL_UNBALANCED
      const unbal = await acc.post('/finance/journals', {
        entryDate: d('02-01'),
        description: 'Unbalanced draft',
        lines: [
          { accountId: ids.cash, debit: '10000.00', credit: '0' },
          { accountId: ids.capital, debit: '0', credit: '9999.00' },
        ],
      });
      expect(unbal.status).toBe(201);
      expect(unbal.body.data.entryNo).toBeNull();
      const jId = unbal.body.data.id as string;

      const failBal = await acc.post(`/finance/journals/${jId}/post`, {});
      expect(failBal.status).toBe(422);
      expect(failBal.body.error.code).toBe('JOURNAL_UNBALANCED');

      // Fix draft lines and post
      const fixed = await acc.patch(`/finance/journals/${jId}`, {
        version: 1,
        description: 'Owner capital contribution',
        lines: [
          { accountId: ids.cash, debit: '10000.00', credit: '0', memo: 'Initial deposit' },
          { accountId: ids.capital, debit: '0', credit: '10000.00', memo: 'Share capital' },
        ],
      });
      expect(fixed.status).toBe(200);

      const posted = await acc.post(`/finance/journals/${jId}/post`, { version: 2 });
      expect(posted.status).toBe(200);
      expect(posted.body.data.status).toBe('posted');
      expect(posted.body.data.entryNo).toMatch(/^JV-/);
      ids.capitalJournal = jId;
      ids.capitalCashLine = posted.body.data.lines.find((l: { accountId: string }) => l.accountId === ids.cash).id;

      // API refuses editing or deleting posted journal
      const editPosted = await acc.patch(`/finance/journals/${jId}`, { version: 3, description: 'Tampered' });
      expect(editPosted.status).toBe(409);
      expect(editPosted.body.error.code).toBe('JOURNAL_IMMUTABLE');

      const delPosted = await acc.del(`/finance/journals/${jId}`);
      expect(delPosted.status).toBe(409);

      // DB trigger ALSO enforces posted immutability on direct SQL UPDATE/DELETE
      await expect(
        prisma.withTenant({ companyId: A }, (tx) =>
          tx.$executeRaw`UPDATE journal_entries SET description = 'HACKED' WHERE id = ${jId}::uuid`,
        ),
      ).rejects.toThrow(/JOURNAL_IMMUTABLE/);

      await expect(
        prisma.withTenant({ companyId: A }, (tx) =>
          tx.$executeRaw`DELETE FROM journal_lines WHERE entry_id = ${jId}::uuid`,
        ),
      ).rejects.toThrow(/JOURNAL_IMMUTABLE/);

      // Equipment purchase (investing outflow: -3000 cash)
      const eqDraft = await acc.post('/finance/journals', {
        entryDate: d('02-05'),
        description: 'Purchase office equipment',
        lines: [
          { accountId: ids.equipment, debit: '3000.00', credit: '0' },
          { accountId: ids.cash, debit: '0', credit: '3000.00' },
        ],
      });
      const eqPosted = await acc.post(`/finance/journals/${eqDraft.body.data.id}/post`, {});
      expect(eqPosted.status).toBe(200);
      ids.eqCashLine = eqPosted.body.data.lines.find((l: { accountId: string }) => l.accountId === ids.cash).id;

      // Test reversal & double-reversal refusal on a separate journal
      const tmpDraft = await acc.post('/finance/journals', {
        entryDate: d('02-06'),
        description: 'Accidental rent booking',
        lines: [
          { accountId: ids.rentExp, debit: '250.00', credit: '0' },
          { accountId: ids.ap, debit: '0', credit: '250.00' },
        ],
      });
      const tmpPosted = await acc.post(`/finance/journals/${tmpDraft.body.data.id}/post`, {});
      expect(tmpPosted.status).toBe(200);

      // Accountant lacks accounting.journals.reverse
      const noRev = await acc.post(`/finance/journals/${tmpDraft.body.data.id}/reverse`, {});
      expect(noRev.status).toBe(403);

      // Finance Manager reverses it
      const rev = await mgr.post(`/finance/journals/${tmpDraft.body.data.id}/reverse`, { reversalDate: d('02-06') });
      expect(rev.status).toBe(200);
      expect(rev.body.data.reversesId).toBe(tmpDraft.body.data.id);

      // Double reversal must be refused with 409 ALREADY_REVERSED
      const rev2 = await mgr.post(`/finance/journals/${tmpDraft.body.data.id}/reverse`, {});
      expect(rev2.status).toBe(409);
      expect(rev2.body.error.code).toBe('ALREADY_REVERSED');
    });
  });

  // =========================================================================
  // 4. Posting Engine, Outbox Consumers & PostingFailure Retry
  // =========================================================================

  describe('Posting Rules, Outbox Integration & Failure Retry', () => {
    it('records unmapped outbox event as PostingFailure, then resolves it on retry after rule creation', async () => {
      const payrollRunId = randomUUID();
      await prisma.withTenant({ companyId: A }, (tx) =>
        outbox.publishInTx(tx, {
          companyId: A,
          type: 'payroll.approved',
          payload: {
            id: payrollRunId,
            runNo: 'PAY-001',
            entryDate: d('02-28'),
            grossPay: '1200.00',
          },
        }),
      );

      await dispatcher.processPending(50);

      // Should have created an open PostingFailure (NO_POSTING_RULE)
      const fails = await mgr.get('/finance/posting-failures?status=open&eventType=payroll.approved');
      expect(fails.status).toBe(200);
      expect(fails.body.data.length).toBeGreaterThanOrEqual(1);
      const failure = fails.body.data[0];
      expect(failure.errorCode).toBe('NO_POSTING_RULE');

      // Create & activate version 1 of the payroll.approved posting rule
      const rule = await mgr.post('/finance/posting-rules', {
        eventType: 'payroll.approved',
        name: 'Monthly Payroll Accrual',
        activate: true,
        mapping: {
          dateField: 'entryDate',
          sourceIdField: 'id',
          description: 'Payroll {runNo}',
          lines: [
            { side: 'debit', accountCode: '5100', amountField: 'grossPay', memo: 'Salaries {runNo}' },
            { side: 'credit', accountCode: '2200', amountField: 'grossPay', memo: 'Payroll payable {runNo}' },
          ],
        },
      });
      expect(rule.status).toBe(201);
      expect(rule.body.data.version).toBe(1);
      expect(rule.body.data.isActive).toBe(true);

      // Retry the posting failure -> creates balanced posted journal & marks failure resolved!
      const retried = await mgr.post(`/finance/posting-failures/${failure.id}/retry`, {});
      expect(retried.status).toBe(200);
      expect(retried.body.data.failure.status).toBe('resolved');
      expect(retried.body.data.journal.status).toBe('posted');
      expect(retried.body.data.journal.totalDebit).toBe('1200.0000');

      // Retrying an already resolved failure is 409
      const retryAgain = await mgr.post(`/finance/posting-failures/${failure.id}/retry`, {});
      expect(retryAgain.status).toBe(409);
      expect(retryAgain.body.error.code).toBe('FAILURE_ALREADY_RESOLVED');
    });
  });

  // =========================================================================
  // 5. Configurable Effective-Dated Tax Codes (Zero Hardcoded Rates)
  // =========================================================================

  describe('Effective-Dated Tax Codes', () => {
    it('supports non-overlapping effective ranges and calculates exclusive/inclusive tax', async () => {
      const v1 = await mgr.post('/finance/tax-codes', {
        code: 'VAT',
        name: 'VAT Standard (Old)',
        rate: '15.000000',
        isInclusive: false,
        effectiveFrom: d('01-01'),
        effectiveTo: d('03-31'),
        inputAccountId: ids.taxInput,
        outputAccountId: ids.taxOutput,
      });
      expect(v1.status).toBe(201);

      // Overlapping range must fail 409
      const overlap = await mgr.post('/finance/tax-codes', {
        code: 'VAT',
        name: 'VAT Overlap',
        rate: '18.000000',
        effectiveFrom: d('03-15'),
      });
      expect(overlap.status).toBe(409);
      expect(overlap.body.error.code).toBe('TAX_CODE_OVERLAP');

      // Next effective version starting Apr 1
      const v2 = await mgr.post('/finance/tax-codes', {
        code: 'VAT',
        name: 'VAT Standard (New)',
        rate: '18.000000',
        isInclusive: false,
        effectiveFrom: d('04-01'),
        inputAccountId: ids.taxInput,
        outputAccountId: ids.taxOutput,
      });
      expect(v2.status).toBe(201);

      // Calculate on Feb 15 -> 15%
      const c1 = await acc.post('/finance/tax-codes/calculate', { code: 'VAT', amount: '1000.00', date: d('02-15') });
      expect(c1.status).toBe(200);
      expect(c1.body.data.rate).toBe('15.000000');
      expect(c1.body.data.tax).toBe('150.0000');
      expect(c1.body.data.gross).toBe('1150.0000');

      // Calculate on Apr 15 -> 18% inclusive
      const c2 = await acc.post('/finance/tax-codes/calculate', { code: 'VAT', amount: '1180.00', date: d('04-15'), isInclusive: true });
      expect(c2.status).toBe(200);
      expect(c2.body.data.rate).toBe('18.000000');
      expect(c2.body.data.net).toBe('1000.0000');
      expect(c2.body.data.tax).toBe('180.0000');
    });
  });

  // =========================================================================
  // 6. AR / AP Subledger, Payments, Concurrent Allocations & Ageing
  // =========================================================================

  describe('AR/AP Subledger, Payments, Race-Safe Allocations & Ageing', () => {
    const customerId = randomUUID();
    const supplierId = randomUUID();

    it('issues AR invoice with tax, records receipt, prevents concurrent over-allocation, and builds Ageing report', async () => {
      // AR Invoice on Feb 10 (due Feb 20): 1000 + 15% VAT = 1150.0000
      const inv1 = await acc.post('/finance/subledger-docs', {
        ledger: 'ar',
        kind: 'invoice',
        partyId: customerId,
        partyName: 'Acme Trading Ltd',
        docDate: d('02-10'),
        dueDate: d('02-20'),
        controlAccountId: ids.ar,
        lines: [{ accountId: ids.revenue, amount: '1000.00', taxCode: 'VAT', memo: 'Consulting' }],
      });
      expect(inv1.status).toBe(201);
      expect(inv1.body.data.docNo).toMatch(/^INV-/);
      expect(inv1.body.data.amount).toBe('1150.0000');
      expect(inv1.body.data.status).toBe('open');
      ids.inv1 = inv1.body.data.id;

      // Second AR Invoice on Mar 15 (due Apr 15): 500.00 (no tax)
      const inv2 = await acc.post('/finance/subledger-docs', {
        ledger: 'ar',
        kind: 'invoice',
        partyId: customerId,
        partyName: 'Acme Trading Ltd',
        docDate: d('03-15'),
        dueDate: d('04-15'),
        controlAccountId: ids.ar,
        lines: [{ accountId: ids.revenue, amount: '500.00' }],
      });
      expect(inv2.status).toBe(201);
      ids.inv2 = inv2.body.data.id;

      // Receipt of 1150.00 on Feb 18
      const rct = await acc.post('/finance/payments', {
        direction: 'receipt',
        partyId: customerId,
        partyName: 'Acme Trading Ltd',
        paymentDate: d('02-18'),
        amount: '1150.00',
        method: 'bank_transfer',
        cashAccountId: ids.cash,
        controlAccountId: ids.ar,
      });
      expect(rct.status).toBe(201);
      expect(rct.body.data.paymentNo).toMatch(/^RCT-/);
      ids.rct1 = rct.body.data.id;

      // Find the receipt's cash journal line for bank reconciliation test below
      const rctJournal = await acc.get(`/finance/journals/${rct.body.data.journalEntryId}`);
      ids.rctCashLine = rctJournal.body.data.lines.find((l: { accountId: string }) => l.accountId === ids.cash).id;

      // Concurrent allocation race: fire 4 simultaneous allocations of 600 each against inv1 (1150 open)
      // At most 1 should succeed (1 x 600 = 600 <= 1150; 2nd would be 1200 > 1150 -> 422 OVER_ALLOCATION)
      const race = await Promise.all([
        acc.post('/finance/allocations', { paymentId: ids.rct1, toDocId: ids.inv1, amount: '600.00' }),
        acc.post('/finance/allocations', { paymentId: ids.rct1, toDocId: ids.inv1, amount: '600.00' }),
        acc.post('/finance/allocations', { paymentId: ids.rct1, toDocId: ids.inv1, amount: '600.00' }),
        acc.post('/finance/allocations', { paymentId: ids.rct1, toDocId: ids.inv1, amount: '600.00' }),
      ]);
      const okCount = race.filter((r) => r.status === 201).length;
      const overCount = race.filter((r) => r.status === 422 && r.body.error.code === 'OVER_ALLOCATION').length;
      expect(okCount).toBe(1);
      expect(overCount).toBe(3);

      // Verify inv1 is now partial (600 allocated, 550 open)
      const inv1After = await acc.get(`/finance/subledger-docs/${ids.inv1}`);
      expect(inv1After.body.data.status).toBe('partial');
      expect(inv1After.body.data.openAmount).toBe('550.0000');

      // Allocate remaining 550 to settle inv1 -> status becomes 'settled'
      const settle = await acc.post('/finance/allocations', { paymentId: ids.rct1, toDocId: ids.inv1, amount: '550.00' });
      expect(settle.status).toBe(201);
      const inv1Settled = await acc.get(`/finance/subledger-docs/${ids.inv1}`);
      expect(inv1Settled.body.data.status).toBe('settled');

      // Cannot void a doc that has allocations
      const voidAllocated = await acc.post(`/finance/subledger-docs/${ids.inv1}/void`, { version: inv1Settled.body.data.version });
      expect(voidAllocated.status).toBe(422);
      expect(voidAllocated.body.error.code).toBe('DOC_HAS_ALLOCATIONS');

      // AP Bill on Feb 12 (due Mar 12) for 400.00
      const bill = await acc.post('/finance/subledger-docs', {
        ledger: 'ap',
        kind: 'bill',
        docNo: 'SUP-INV-001',
        partyId: supplierId,
        partyName: 'Office Landlord Co',
        docDate: d('02-12'),
        dueDate: d('03-12'),
        controlAccountId: ids.ap,
        lines: [{ accountId: ids.rentExp, amount: '400.00' }],
      });
      expect(bill.status).toBe(201);

      // AR Ageing as of May 20: inv2 (due Apr 15 = 35 days overdue -> 31-60 bucket)
      const ageing = await acc.get(`/finance/reports/ageing?ledger=ar&asOf=${d('05-20')}`);
      expect(ageing.status).toBe(200);
      expect(ageing.body.data.totals['31-60']).toBe('500.0000');
      expect(ageing.body.data.totals.total).toBe('500.0000');
    });
  });

  // =========================================================================
  // 7. Bank Accounts (Encrypted), Statement Import & Reconciliation
  // =========================================================================

  describe('Bank Accounts & Reconciliation', () => {
    it('encrypts & masks bank account numbers, imports statements idempotently, matches & completes reconciliation', async () => {
      const bank = await mgr.post('/finance/bank-accounts', {
        glAccountId: ids.cash,
        name: 'Operating Checking',
        bankName: 'First National Bank',
        accountNumber: '1234-5678-9012',
        currency: 'USD',
      });
      expect(bank.status).toBe(201);
      expect(bank.body.data.accountNumberLast4).toBe('9012');
      expect(bank.body.data.accountNumberMasked).toBe('****9012');
      expect(bank.body.data.accountNumber).toBeUndefined();
      ids.bank = bank.body.data.id;

      // Explicit reveal returns decrypted clear number
      const revealed = await mgr.get(`/finance/bank-accounts/${ids.bank}?reveal=true`);
      expect(revealed.status).toBe(200);
      expect(revealed.body.data.accountNumber).toBe('123456789012');

      // Import 3 bank statement lines matching our Feb cash movements (+10000, -3000, +1150 => balance 8150)
      const stmtPayload = {
        lines: [
          { lineDate: d('02-01'), description: 'Capital wire', amount: '10000.00', reference: 'WIRE-01' },
          { lineDate: d('02-05'), description: 'Equipment vendor', amount: '-3000.00', reference: 'CHK-101' },
          { lineDate: d('02-18'), description: 'Acme customer receipt', amount: '1150.00', reference: 'DEP-201' },
        ],
      };
      const imp1 = await acc.post(`/finance/bank-accounts/${ids.bank}/statement-lines/import`, stmtPayload);
      expect(imp1.status).toBe(200);
      expect(imp1.body.data.imported).toBe(3);
      expect(imp1.body.data.duplicates).toBe(0);

      // Re-importing same lines is idempotent (0 imported, 3 duplicates)
      const imp2 = await acc.post(`/finance/bank-accounts/${ids.bank}/statement-lines/import`, stmtPayload);
      expect(imp2.status).toBe(200);
      expect(imp2.body.data.imported).toBe(0);
      expect(imp2.body.data.duplicates).toBe(3);

      // List imported lines
      const linesRes = await acc.get(`/finance/bank-accounts/${ids.bank}/statement-lines`);
      expect(linesRes.status).toBe(200);
      const stLines = linesRes.body.data as { id: string; amount: string }[];
      const lineCap = stLines.find((l) => l.amount === '10000.0000')!;
      const lineEq = stLines.find((l) => l.amount === '-3000.0000')!;
      const lineRct = stLines.find((l) => l.amount === '1150.0000')!;

      // Start draft reconciliation as of Feb 28 with statementBalance = 8150.00
      const rec = await acc.post(`/finance/bank-accounts/${ids.bank}/reconciliations`, {
        statementDate: d('02-28'),
        statementBalance: '8150.00',
      });
      expect(rec.status).toBe(201);
      ids.rec = rec.body.data.id;

      // Completing before matching must fail (UNMATCHED_STATEMENT_LINES)
      const earlyComp = await acc.post(`/finance/reconciliations/${ids.rec}/complete`, {});
      expect(earlyComp.status).toBe(422);
      expect(earlyComp.body.error.code).toBe('UNMATCHED_STATEMENT_LINES');

      // Match all 3 lines
      expect((await acc.post(`/finance/bank-accounts/${ids.bank}/statement-lines/${lineCap.id}/match`, { journalLineId: ids.capitalCashLine })).status).toBe(200);
      expect((await acc.post(`/finance/bank-accounts/${ids.bank}/statement-lines/${lineEq.id}/match`, { journalLineId: ids.eqCashLine })).status).toBe(200);
      expect((await acc.post(`/finance/bank-accounts/${ids.bank}/statement-lines/${lineRct.id}/match`, { journalLineId: ids.rctCashLine })).status).toBe(200);

      // Complete reconciliation -> succeeds and freezes bookBalance = 8150.0000
      const comp = await acc.post(`/finance/reconciliations/${ids.rec}/complete`, {});
      expect(comp.status).toBe(200);
      expect(comp.body.data.status).toBe('completed');
      expect(comp.body.data.bookBalance).toBe('8150.0000');

      // Cannot unmatch a line belonging to a completed reconciliation
      const unmatchLocked = await acc.post(`/finance/bank-accounts/${ids.bank}/statement-lines/${lineCap.id}/unmatch`, {});
      expect(unmatchLocked.status).toBe(409);
      expect(unmatchLocked.body.error.code).toBe('RECONCILIATION_COMPLETED');
    });
  });

  // =========================================================================
  // 8. Financial Statements (Trial Balance, GL, P&L, Balance Sheet, Cash Flow)
  // =========================================================================

  describe('Financial Statements & Accounting Identities', () => {
    it('produces balanced Trial Balance, General Ledger, P&L, Balance Sheet (A = L + E), and Cash Flow', async () => {
      const tb = await acc.get(`/finance/reports/trial-balance?asOf=${d('12-31')}`);
      expect(tb.status).toBe(200);
      expect(tb.body.data.isBalanced).toBe(true);
      expect(tb.body.data.totalDebit).toBe(tb.body.data.totalCredit);
      expect(tb.body.data.totalDebitBalance).toBe(tb.body.data.totalCreditBalance);

      const gl = await acc.get(`/finance/reports/general-ledger?accountId=${ids.cash}&from=${d('01-01')}&to=${d('12-31')}`);
      expect(gl.status).toBe(200);
      expect(gl.body.data.closingBalance).toBe('8150.0000');

      const pnl = await acc.get(`/finance/reports/profit-and-loss?from=${d('01-01')}&to=${d('12-31')}`);
      expect(pnl.status).toBe(200);
      // Revenue = 1000 + 500 = 1500; Expenses = 1200 (payroll) + 400 (rent) = 1600 -> Net Income = -100
      expect(pnl.body.data.totalRevenue).toBe('1500.0000');
      expect(pnl.body.data.totalExpenses).toBe('1600.0000');
      expect(pnl.body.data.netIncome).toBe('-100.0000');

      const bs = await acc.get(`/finance/reports/balance-sheet?asOf=${d('12-31')}`);
      expect(bs.status).toBe(200);
      expect(bs.body.data.isBalanced).toBe(true);
      expect(bs.body.data.totalAssets).toBe(bs.body.data.totalLiabilitiesAndEquity);

      const cf = await acc.get(`/finance/reports/cash-flow?from=${d('01-01')}&to=${d('12-31')}`);
      expect(cf.status).toBe(200);
      expect(cf.body.data.isReconciled).toBe(true);
      expect(cf.body.data.operating).toBe('1150.0000');
      expect(cf.body.data.investing).toBe('-3000.0000');
      expect(cf.body.data.financing).toBe('10000.0000');
      expect(cf.body.data.closingCash).toBe('8150.0000');
    });
  });

  // =========================================================================
  // 9. Tenant Isolation & Audit Hash Chain Verification
  // =========================================================================

  describe('Cross-Company Isolation & Audit Chain', () => {
    it('isolates Company A finance data from Company B (404 / empty lists)', async () => {
      const listB = await mgrB.get('/finance/accounts');
      expect(listB.status).toBe(200);
      expect(listB.body.data).toHaveLength(0);

      expect((await mgrB.get(`/finance/accounts/${ids.cash}`)).status).toBe(404);
      expect((await mgrB.get(`/finance/journals/${ids.capitalJournal}`)).status).toBe(404);
      expect((await mgrB.get(`/finance/subledger-docs/${ids.inv1}`)).status).toBe(404);
      expect((await mgrB.get(`/finance/bank-accounts/${ids.bank}`)).status).toBe(404);
      expect((await mgrB.get(`/finance/reconciliations/${ids.rec}`)).status).toBe(404);
    });

    it('maintains a valid per-company audit hash chain across all finance mutations', async () => {
      const res = await audit.verifyChain(A);
      expect(res.ok).toBe(true);
      expect(res.checked).toBeGreaterThan(15);
    });
  });
});
