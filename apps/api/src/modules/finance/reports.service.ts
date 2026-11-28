import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { notFound } from '../rbac/guards';
import { AgeingQueryDto, AsOfReportQueryDto, DateRangeReportQueryDto, GeneralLedgerQueryDto, TrialBalanceQueryDto } from './dto/reports.dto';
import {
  AccountSummaryInput, AccountType, AgeingDocInput, buildAgeingReport, buildBalanceSheet, buildCashFlow, buildProfitAndLoss, buildTrialBalance,
  CashFlowSection, NormalBalance, parseAgeingCutoffs,
} from './finance.logic';
import { companyToday, invalid, isoDate, money, parseDate, Tx, ZERO } from './finance.shared';

const POSTED_STATUSES = ['posted', 'reversed'];

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  private async loadAccountSummaries(
    tx: Tx,
    companyId: string,
    dateFilter: Prisma.DateTimeFilter,
  ): Promise<AccountSummaryInput[]> {
    const [accounts, grouped] = await Promise.all([
      tx.glAccount.findMany({
        where: { companyId },
        include: { category: true },
        orderBy: { code: 'asc' },
      }),
      tx.journalLine.groupBy({
        by: ['accountId'],
        where: {
          companyId,
          entry: {
            status: { in: POSTED_STATUSES },
            entryDate: dateFilter,
          },
        },
        _sum: { debit: true, credit: true },
      }),
    ]);

    const sums = new Map<string, { debit: Prisma.Decimal; credit: Prisma.Decimal }>();
    for (const g of grouped) {
      sums.set(g.accountId, {
        debit: g._sum.debit ?? ZERO,
        credit: g._sum.credit ?? ZERO,
      });
    }

    return accounts.map((a) => {
      const s = sums.get(a.id);
      return {
        accountId: a.id,
        code: a.code,
        name: a.name,
        type: a.type as AccountType,
        normalBalance: a.normalBalance as NormalBalance,
        isCash: a.isCash,
        cashFlowSection: (a.category?.cashFlowSection as CashFlowSection | null) ?? null,
        debit: s?.debit ?? ZERO,
        credit: s?.credit ?? ZERO,
      };
    });
  }

  async trialBalance(ctx: RequestContext, q: TrialBalanceQueryDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      let filter: Prisma.DateTimeFilter;
      let rangeMeta: { from?: string; to?: string; asOf?: string };

      if (q.from || q.to) {
        const from = q.from ? parseDate(q.from, 'from') : undefined;
        const to = q.to ? parseDate(q.to, 'to') : undefined;
        if (from && to && to < from) throw invalid('to', 'must be on or after from');
        filter = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
        rangeMeta = { ...(q.from ? { from: q.from } : {}), ...(q.to ? { to: q.to } : {}) };
      } else {
        const asOfStr = q.asOf ?? (await companyToday(tx, ctx.companyId));
        const asOf = parseDate(asOfStr, 'asOf');
        filter = { lte: asOf };
        rangeMeta = { asOf: asOfStr };
      }

      const summaries = await this.loadAccountSummaries(tx, ctx.companyId, filter);
      const report = buildTrialBalance(summaries, q.includeZero === true);
      return { ...rangeMeta, ...report };
    });
  }

  async generalLedger(ctx: RequestContext, q: GeneralLedgerQueryDto) {
    const from = parseDate(q.from, 'from');
    const to = parseDate(q.to, 'to');
    if (to < from) throw invalid('to', 'must be on or after from');

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const account = await tx.glAccount.findFirst({ where: { id: q.accountId, companyId: ctx.companyId } });
      if (!account) throw notFound('GL account');

      const [openingAgg, periodLines] = await Promise.all([
        tx.journalLine.aggregate({
          where: {
            companyId: ctx.companyId,
            accountId: account.id,
            entry: { status: { in: POSTED_STATUSES }, entryDate: { lt: from } },
          },
          _sum: { debit: true, credit: true },
        }),
        tx.journalLine.findMany({
          where: {
            companyId: ctx.companyId,
            accountId: account.id,
            entry: { status: { in: POSTED_STATUSES }, entryDate: { gte: from, lte: to } },
          },
          include: { entry: true },
          orderBy: [{ entry: { entryDate: 'asc' } }, { entry: { createdAt: 'asc' } }, { lineNo: 'asc' }],
        }),
      ]);

      const sign = (dr: Prisma.Decimal, cr: Prisma.Decimal) =>
        account.normalBalance === 'debit' ? dr.minus(cr) : cr.minus(dr);

      const openingBalance = sign(openingAgg._sum.debit ?? ZERO, openingAgg._sum.credit ?? ZERO);
      let running = openingBalance;
      let periodDebit = ZERO;
      let periodCredit = ZERO;

      const lines = periodLines.map((l) => {
        periodDebit = periodDebit.plus(l.debit);
        periodCredit = periodCredit.plus(l.credit);
        running = running.plus(sign(l.debit, l.credit));
        return {
          journalEntryId: l.entryId,
          entryNo: l.entry.entryNo,
          entryDate: isoDate(l.entry.entryDate),
          entryStatus: l.entry.status,
          description: l.entry.description,
          lineNo: l.lineNo,
          memo: l.memo,
          debit: money(l.debit),
          credit: money(l.credit),
          runningBalance: money(running),
        };
      });

      return {
        account: {
          id: account.id,
          code: account.code,
          name: account.name,
          type: account.type,
          normalBalance: account.normalBalance,
        },
        from: q.from,
        to: q.to,
        openingBalance: money(openingBalance),
        periodDebit: money(periodDebit),
        periodCredit: money(periodCredit),
        closingBalance: money(running),
        lines,
      };
    });
  }

  async profitAndLoss(ctx: RequestContext, q: DateRangeReportQueryDto) {
    const from = parseDate(q.from, 'from');
    const to = parseDate(q.to, 'to');
    if (to < from) throw invalid('to', 'must be on or after from');

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const summaries = await this.loadAccountSummaries(tx, ctx.companyId, { gte: from, lte: to });
      return { from: q.from, to: q.to, ...buildProfitAndLoss(summaries) };
    });
  }

  async balanceSheet(ctx: RequestContext, q: AsOfReportQueryDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const asOfStr = q.asOf ?? (await companyToday(tx, ctx.companyId));
      const asOf = parseDate(asOfStr, 'asOf');
      const summaries = await this.loadAccountSummaries(tx, ctx.companyId, { lte: asOf });
      return { asOf: asOfStr, ...buildBalanceSheet(summaries) };
    });
  }

  async cashFlow(ctx: RequestContext, q: DateRangeReportQueryDto) {
    const from = parseDate(q.from, 'from');
    const to = parseDate(q.to, 'to');
    if (to < from) throw invalid('to', 'must be on or after from');

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [openingAgg, entries] = await Promise.all([
        tx.journalLine.aggregate({
          where: {
            companyId: ctx.companyId,
            account: { isCash: true },
            entry: { status: { in: POSTED_STATUSES }, entryDate: { lt: from } },
          },
          _sum: { debit: true, credit: true },
        }),
        tx.journalEntry.findMany({
          where: {
            companyId: ctx.companyId,
            status: { in: POSTED_STATUSES },
            entryDate: { gte: from, lte: to },
            lines: { some: { account: { isCash: true } } },
          },
          include: {
            lines: {
              include: {
                account: { include: { category: true } },
              },
            },
          },
        }),
      ]);

      const openingCash = (openingAgg._sum.debit ?? ZERO).minus(openingAgg._sum.credit ?? ZERO);
      const report = buildCashFlow(
        openingCash,
        entries.map((e) => ({
          entryId: e.id,
          lines: e.lines.map((l) => ({
            accountId: l.accountId,
            code: l.account.code,
            name: l.account.name,
            type: l.account.type as AccountType,
            isCash: l.account.isCash,
            cashFlowSection: (l.account.category?.cashFlowSection as CashFlowSection | null) ?? null,
            debit: l.debit,
            credit: l.credit,
          })),
        })),
      );
      return { from: q.from, to: q.to, ...report };
    });
  }

  async ageing(ctx: RequestContext, q: AgeingQueryDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const asOfStr = q.asOf ?? (await companyToday(tx, ctx.companyId));
      const asOf = parseDate(asOfStr, 'asOf');
      const source = q.source ?? 'all';
      const dateBasis = q.dateBasis ?? 'due_date';
      const cutoffs = parseAgeingCutoffs(q.buckets);
      const sortBy = q.sortBy ?? 'party';

      const company = await tx.company.findUnique({ where: { id: ctx.companyId }, select: { baseCurrency: true } });
      const baseCurrency = company?.baseCurrency ?? 'LKR';
      const inputs: AgeingDocInput[] = [];

      // 1. Finance subledger docs with historical as-of allocation reconstruction
      if (source === 'all' || source === 'subledger') {
        const docs = await tx.finSubledgerDoc.findMany({
          where: {
            companyId: ctx.companyId,
            ledger: q.ledger,
            status: { not: 'void' },
            docDate: { lte: asOf },
            ...(q.partyId ? { partyId: q.partyId } : {}),
          },
          include: {
            receivedAllocs: {
              include: {
                payment: { select: { paymentDate: true, status: true } },
                fromDoc: { select: { docDate: true, status: true } },
              },
            },
            givenAllocs: {
              include: {
                toDoc: { select: { docDate: true, status: true } },
              },
            },
          },
          orderBy: [{ partyName: 'asc' }, { dueDate: 'asc' }],
        });

        for (const d of docs) {
          const isNote = d.kind === 'credit_note' || d.kind === 'debit_note';
          let allocatedAsOf = new Prisma.Decimal(0);
          if (isNote) {
            for (const a of d.givenAllocs) {
              if (a.toDoc.status !== 'void' && a.toDoc.docDate <= asOf) {
                allocatedAsOf = allocatedAsOf.plus(a.amount);
              }
            }
          } else {
            for (const a of d.receivedAllocs) {
              const byPayment = a.payment && a.payment.status !== 'void' && a.payment.paymentDate <= asOf;
              const byNote = a.fromDoc && a.fromDoc.status !== 'void' && a.fromDoc.docDate <= asOf;
              if (byPayment || byNote) allocatedAsOf = allocatedAsOf.plus(a.amount);
            }
          }
          inputs.push({
            id: d.id,
            source: 'finance_subledger',
            docNo: d.docNo,
            reference: d.reference,
            partyId: d.partyId,
            partyName: d.partyName,
            kind: d.kind as 'invoice' | 'credit_note' | 'bill' | 'debit_note',
            invoiceDate: d.docDate,
            dueDate: d.dueDate,
            currency: baseCurrency,
            status: d.status,
            amount: d.amount,
            allocated: allocatedAsOf,
          });
        }
      }

      // 2. Operational AP: Procurement supplier invoices with historical payment reconstruction
      if (q.ledger === 'ap' && (source === 'all' || source === 'operational')) {
        const supInvoices = await tx.supplierInvoice.findMany({
          where: {
            companyId: ctx.companyId,
            status: { in: ['approved', 'partially_paid', 'paid'] },
            invoiceDate: { lte: asOf },
            ...(q.partyId ? { supplierId: q.partyId } : {}),
          },
          include: {
            supplier: { select: { id: true, name: true } },
            payments: {
              where: { status: 'posted', paymentDate: { lte: asOf } },
              select: { amount: true },
            },
          },
          orderBy: [{ dueDate: 'asc' }],
        });

        for (const inv of supInvoices) {
          let paidAsOf = new Prisma.Decimal(0);
          for (const p of inv.payments) paidAsOf = paidAsOf.plus(p.amount);
          inputs.push({
            id: inv.id,
            source: 'procurement_invoice',
            docNo: inv.invoiceNo,
            reference: inv.supplierRef,
            partyId: inv.supplier.id,
            partyName: inv.supplier.name,
            kind: 'bill',
            invoiceDate: inv.invoiceDate,
            dueDate: inv.dueDate,
            currency: inv.currency,
            status: inv.status,
            amount: inv.totalAmount,
            allocated: paidAsOf,
          });
        }
      }

      // 3. Operational AR: Sales invoices
      if (q.ledger === 'ar' && (source === 'all' || source === 'operational')) {
        const salesInvoices = await tx.salesInvoice.findMany({
          where: {
            companyId: ctx.companyId,
            status: { in: ['issued', 'partially_paid', 'paid'] },
            invoiceDate: { lte: asOf },
            ...(q.partyId ? { customerId: q.partyId } : {}),
          },
          orderBy: [{ dueDate: 'asc' }],
        });

        if (salesInvoices.length > 0) {
          const customerIds = [...new Set(salesInvoices.map((i) => i.customerId))];
          const customers = await tx.crmCustomer.findMany({
            where: { companyId: ctx.companyId, id: { in: customerIds } },
            select: { id: true, name: true },
          });
          const custMap = new Map(customers.map((c) => [c.id, c.name]));

          for (const inv of salesInvoices) {
            inputs.push({
              id: inv.id,
              source: 'sales_invoice',
              docNo: inv.invoiceNo,
              reference: null,
              partyId: inv.customerId,
              partyName: custMap.get(inv.customerId) ?? 'Unknown Customer',
              kind: 'invoice',
              invoiceDate: inv.invoiceDate,
              dueDate: inv.dueDate,
              currency: inv.currency,
              status: inv.status,
              amount: inv.totalAmount,
              allocated: inv.paidAmount,
            });
          }
        }
      }

      const report = buildAgeingReport(inputs, asOfStr, { dateBasis, cutoffs, sortBy });
      return { ledger: q.ledger, source, ...report };
    });
  }
}
