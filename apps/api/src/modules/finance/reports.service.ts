import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { notFound } from '../rbac/guards';
import { AgeingQueryDto, AsOfReportQueryDto, DateRangeReportQueryDto, GeneralLedgerQueryDto, TrialBalanceQueryDto } from './dto/reports.dto';
import {
  AccountSummaryInput, AccountType, buildAgeingReport, buildBalanceSheet, buildCashFlow, buildProfitAndLoss, buildTrialBalance,
  CashFlowSection, NormalBalance,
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

      const docs = await tx.finSubledgerDoc.findMany({
        where: {
          companyId: ctx.companyId,
          ledger: q.ledger,
          status: { in: ['open', 'partial'] },
          docDate: { lte: asOf },
          ...(q.partyId ? { partyId: q.partyId } : {}),
        },
        orderBy: [{ partyName: 'asc' }, { dueDate: 'asc' }],
      });

      const report = buildAgeingReport(
        docs.map((d) => ({
          partyId: d.partyId,
          partyName: d.partyName,
          kind: d.kind as 'invoice' | 'credit_note' | 'bill' | 'debit_note',
          dueDate: d.dueDate,
          amount: d.amount,
          allocated: d.allocated,
        })),
        asOfStr,
      );
      return { ledger: q.ledger, ...report };
    });
  }
}
