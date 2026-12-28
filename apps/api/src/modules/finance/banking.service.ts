import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { SequencesService } from '../sequences/sequences.service';
import { AccountsService } from './accounts.service';
import {
  ClearBankTransactionDto,
  CreateBankTransactionDto,
  CreateChequeBookDto,
  CreateChequeDto,
  DepositChequesDto,
  ListBankTransactionsDto,
  ListChequeBooksDto,
  ListChequesDto,
  ListSriLankaBanksDto,
  TransitionChequeDto,
  UpdateChequeBookDto,
  VoidBankTransactionDto,
} from './dto/banking.dto';
import { companyToday, dec, invalid, isoDate, money, parseDate, Tx, ZERO } from './finance.shared';
import { JournalsService, PostDirectLineInput } from './journals.service';
import {
  BANK_TXN_TYPES,
  BankTxnType,
  canTransitionCheque,
  CHEQUE_RETURN_REASONS,
  ChequeDirection,
  ChequeStatus,
  directionForTxnType,
  formatChequeNumber,
  SRI_LANKA_BANKS,
} from './sri-lanka-banks';

const BANK_TXN_SET = new Set<string>(BANK_TXN_TYPES);

type ChequeBookRow = Prisma.FinChequeBookGetPayload<{
  include: { bankAccount: { select: { id: true; name: true; bankName: true; accountNumberLast4: true; currency: true } } };
}>;

const chequeBookView = (b: ChequeBookRow) => {
  const usedCount = Math.max(0, b.nextNumber - b.startNumber);
  const remainingCount = Math.max(0, b.endNumber - b.nextNumber + 1);
  return {
    id: b.id,
    bankAccountId: b.bankAccountId,
    bankAccountName: b.bankAccount.name,
    bankName: b.bankAccount.bankName,
    accountNumberLast4: b.bankAccount.accountNumberLast4,
    currency: b.bankAccount.currency,
    bookNo: b.bookNo,
    seriesPrefix: b.seriesPrefix,
    startNumber: b.startNumber,
    endNumber: b.endNumber,
    startFormatted: formatChequeNumber(b.seriesPrefix, b.startNumber, b.numberPadding),
    endFormatted: formatChequeNumber(b.seriesPrefix, b.endNumber, b.numberPadding),
    nextFormatted: remainingCount > 0 ? formatChequeNumber(b.seriesPrefix, b.nextNumber, b.numberPadding) : null,
    leafCount: b.leafCount,
    nextNumber: b.nextNumber,
    usedCount,
    remainingCount,
    numberPadding: b.numberPadding,
    issuedDate: isoDate(b.issuedDate),
    status: b.status,
    notes: b.notes,
    version: b.version,
    createdAt: b.createdAt.toISOString(),
    updatedAt: b.updatedAt.toISOString(),
  };
};

type ChequeRow = Prisma.FinChequeGetPayload<{
  include: {
    bankAccount: { select: { id: true; name: true; bankName: true; accountNumberLast4: true; currency: true } };
    chequeBook: { select: { id: true; bookNo: true } };
  };
}>;

const chequeView = (c: ChequeRow) => ({
  id: c.id,
  chequeRef: c.chequeRef,
  direction: c.direction,
  chequeNo: c.chequeNo,
  chequeDate: isoDate(c.chequeDate),
  issueDate: isoDate(c.issueDate),
  amount: money(c.amount),
  currency: c.currency,
  payeeName: c.payeeName,
  partyType: c.partyType,
  partyId: c.partyId,
  crossingType: c.crossingType,
  isPostDated: c.isPostDated,
  bankAccountId: c.bankAccountId,
  bankAccountName: c.bankAccount?.name ?? null,
  bankAccountBankName: c.bankAccount?.bankName ?? null,
  bankAccountLast4: c.bankAccount?.accountNumberLast4 ?? null,
  chequeBookId: c.chequeBookId,
  chequeBookNo: c.chequeBook?.bookNo ?? null,
  drawerBankName: c.drawerBankName,
  drawerBankCode: c.drawerBankCode,
  drawerBranchName: c.drawerBranchName,
  drawerBranchCode: c.drawerBranchCode,
  drawerAccountNo: c.drawerAccountNo,
  status: c.status,
  depositDate: isoDate(c.depositDate),
  depositSlipNo: c.depositSlipNo,
  clearedDate: isoDate(c.clearedDate),
  bouncedDate: isoDate(c.bouncedDate),
  bounceReason: c.bounceReason,
  returnCharges: money(c.returnCharges),
  cancelledDate: isoDate(c.cancelledDate),
  cancelReason: c.cancelReason,
  endorsedToSupplierId: c.endorsedToSupplierId,
  endorsedToName: c.endorsedToName,
  endorsedDate: isoDate(c.endorsedDate),
  endorsedPaymentId: c.endorsedPaymentId,
  counterAccountId: c.counterAccountId,
  journalEntryId: c.journalEntryId,
  reversalJournalId: c.reversalJournalId,
  sourceType: c.sourceType,
  sourceId: c.sourceId,
  memo: c.memo,
  version: c.version,
  createdAt: c.createdAt.toISOString(),
  updatedAt: c.updatedAt.toISOString(),
});

type BankTxnRow = Prisma.FinBankTransactionGetPayload<{
  include: {
    bankAccount: { select: { id: true; name: true; bankName: true; accountNumberLast4: true; currency: true } };
    transferToBankAccount: { select: { id: true; name: true; bankName: true; accountNumberLast4: true } };
    cheque: { select: { id: true; chequeNo: true; chequeRef: true; status: true } };
  };
}>;

const bankTxnView = (t: BankTxnRow) => {
  let cashDenominations: Record<string, number> | null = null;
  if (t.cashDenominationJson) {
    try {
      cashDenominations = JSON.parse(t.cashDenominationJson) as Record<string, number>;
    } catch {
      cashDenominations = null;
    }
  }
  return {
    id: t.id,
    txnNo: t.txnNo,
    bankAccountId: t.bankAccountId,
    bankAccountName: t.bankAccount.name,
    bankName: t.bankAccount.bankName,
    accountNumberLast4: t.bankAccount.accountNumberLast4,
    txnType: t.txnType,
    direction: t.direction,
    txnDate: isoDate(t.txnDate),
    valueDate: isoDate(t.valueDate),
    amount: money(t.amount),
    feeAmount: money(t.feeAmount),
    netAmount: money(t.netAmount),
    currency: t.currency,
    reference: t.reference,
    paymentChannel: t.paymentChannel,
    cardBrand: t.cardBrand,
    cardType: t.cardType,
    cardLast4: t.cardLast4,
    approvalCode: t.approvalCode,
    terminalId: t.terminalId,
    batchNo: t.batchNo,
    cardHolderName: t.cardHolderName,
    depositSlipNo: t.depositSlipNo,
    depositedBy: t.depositedBy,
    counterpartyName: t.counterpartyName,
    counterpartyBank: t.counterpartyBank,
    counterpartyAccount: t.counterpartyAccount,
    transferToBankAccountId: t.transferToBankAccountId,
    transferToBankAccountName: t.transferToBankAccount?.name ?? null,
    linkedTxnId: t.linkedTxnId,
    cashDenominations,
    status: t.status,
    counterAccountId: t.counterAccountId,
    feeAccountId: t.feeAccountId,
    journalEntryId: t.journalEntryId,
    reversalJournalId: t.reversalJournalId,
    branchId: t.branchId,
    chequeId: t.chequeId,
    chequeNo: t.cheque?.chequeNo ?? null,
    chequeRef: t.cheque?.chequeRef ?? null,
    chequeStatus: t.cheque?.status ?? null,
    notes: t.notes,
    voidedAt: t.voidedAt ? t.voidedAt.toISOString() : null,
    voidReason: t.voidReason,
    version: t.version,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
};

const CHEQUE_INCLUDE = {
  bankAccount: { select: { id: true, name: true, bankName: true, accountNumberLast4: true, currency: true } },
  chequeBook: { select: { id: true, bookNo: true } },
} as const;

const TXN_INCLUDE = {
  bankAccount: { select: { id: true, name: true, bankName: true, accountNumberLast4: true, currency: true } },
  transferToBankAccount: { select: { id: true, name: true, bankName: true, accountNumberLast4: true } },
  cheque: { select: { id: true, chequeNo: true, chequeRef: true, status: true } },
} as const;

@Injectable()
export class BankingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequencesService,
    private readonly accounts: AccountsService,
    private readonly journals: JournalsService,
  ) {}

  // =========================================================================
  // SRI LANKA BANK DIRECTORY & CONSTANTS
  // =========================================================================

  listSriLankaBanks(q: ListSriLankaBanksDto) {
    const term = q.q?.trim().toLowerCase() ?? '';
    const banks = SRI_LANKA_BANKS.filter((b) => {
      if (q.category && b.category !== q.category) return false;
      if (!term) return true;
      return (
        b.bankCode.includes(term) ||
        b.name.toLowerCase().includes(term) ||
        b.shortName.toLowerCase().includes(term) ||
        b.swiftCode.toLowerCase().includes(term)
      );
    });
    return {
      country: 'LK',
      countryName: 'Sri Lanka',
      standard: 'CBSL / LankaPay SLIPS & CEFTS',
      banks,
      chequeReturnReasons: CHEQUE_RETURN_REASONS,
    };
  }

  // =========================================================================
  // DASHBOARD SUMMARY
  // =========================================================================

  async getSummary(ctx: RequestContext) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const todayStr = await companyToday(tx, ctx.companyId);
      const today = parseDate(todayStr, 'today');
      const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));

      const [company, bankAccounts, cheques, monthTxns, activeBooks] = await Promise.all([
        tx.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { baseCurrency: true } }),
        tx.finBankAccount.findMany({ where: { companyId: ctx.companyId } }),
        tx.finCheque.findMany({
          where: { companyId: ctx.companyId, status: { in: ['pending', 'deposited', 'bounced'] } },
          select: { direction: true, status: true, amount: true, chequeDate: true, isPostDated: true, currency: true },
        }),
        tx.finBankTransaction.findMany({
          where: {
            companyId: ctx.companyId,
            txnDate: { gte: monthStart },
            status: { in: ['posted', 'cleared', 'pending'] },
          },
          select: { txnType: true, direction: true, amount: true, netAmount: true, feeAmount: true, status: true },
        }),
        tx.finChequeBook.count({ where: { companyId: ctx.companyId, status: 'active' } }),
      ]);

      const activeAccounts = bankAccounts.filter((b) => b.isActive);
      const glIds = activeAccounts.map((b) => b.glAccountId);
      const bankIds = activeAccounts.map((b) => b.id);

      const [glAgg, unpostedAgg] =
        bankIds.length > 0
          ? await Promise.all([
              tx.journalLine.groupBy({
                by: ['accountId'],
                where: { companyId: ctx.companyId, accountId: { in: glIds }, entry: { status: { in: ['posted', 'reversed'] } } },
                _sum: { debit: true, credit: true },
                _count: { id: true },
              }),
              tx.finBankTransaction.groupBy({
                by: ['bankAccountId', 'direction'],
                where: { companyId: ctx.companyId, bankAccountId: { in: bankIds }, status: { in: ['posted', 'cleared'] }, journalEntryId: null },
                _sum: { netAmount: true },
              }),
            ])
          : [[], []];

      const glNet = new Map(glAgg.map((g) => [g.accountId, { net: (g._sum.debit ?? ZERO).minus(g._sum.credit ?? ZERO), count: g._count.id }]));
      const unpostedNet = new Map<string, Prisma.Decimal>();
      for (const u of unpostedAgg) {
        const cur = unpostedNet.get(u.bankAccountId) ?? ZERO;
        const amt = u._sum.netAmount ?? ZERO;
        unpostedNet.set(u.bankAccountId, u.direction === 'inflow' ? cur.plus(amt) : cur.minus(amt));
      }

      let totalBookBalance = ZERO;
      let totalOverdraftLimit = ZERO;
      const balancesByCurrency = new Map<string, Prisma.Decimal>();
      for (const a of activeAccounts) {
        const gl = glNet.get(a.glAccountId);
        const ops = unpostedNet.get(a.id) ?? ZERO;
        const bal = gl && gl.count > 0 ? gl.net.plus(ops) : a.openingBalance.plus(ops);
        balancesByCurrency.set(a.currency, (balancesByCurrency.get(a.currency) ?? ZERO).plus(bal));
        if (a.currency === company.baseCurrency) {
          totalBookBalance = totalBookBalance.plus(bal);
          totalOverdraftLimit = totalOverdraftLimit.plus(a.overdraftLimit);
        }
      }

      let inPendingCount = 0;
      let inPendingTotal = ZERO;
      let inDepositedCount = 0;
      let inDepositedTotal = ZERO;
      let outPendingCount = 0;
      let outPendingTotal = ZERO;
      let bouncedCount = 0;
      let duePdcCount = 0;
      for (const c of cheques) {
        if (c.status === 'bounced') {
          bouncedCount += 1;
          continue;
        }
        if (c.direction === 'incoming') {
          if (c.status === 'pending') {
            inPendingCount += 1;
            inPendingTotal = inPendingTotal.plus(c.amount);
            if (c.chequeDate <= today) duePdcCount += 1;
          } else if (c.status === 'deposited') {
            inDepositedCount += 1;
            inDepositedTotal = inDepositedTotal.plus(c.amount);
          }
        } else if (c.status === 'pending' || c.status === 'deposited') {
          outPendingCount += 1;
          outPendingTotal = outPendingTotal.plus(c.amount);
        }
      }

      let monthCashDeposits = ZERO;
      let monthChequeDeposits = ZERO;
      let monthCardReceipts = ZERO;
      let monthCardPayments = ZERO;
      let monthCardFees = ZERO;
      let monthTransfersIn = ZERO;
      let monthTransfersOut = ZERO;
      for (const t of monthTxns) {
        switch (t.txnType) {
          case 'cash_deposit':
            monthCashDeposits = monthCashDeposits.plus(t.amount);
            break;
          case 'cheque_deposit':
            monthChequeDeposits = monthChequeDeposits.plus(t.amount);
            break;
          case 'card_receipt':
            monthCardReceipts = monthCardReceipts.plus(t.amount);
            monthCardFees = monthCardFees.plus(t.feeAmount);
            break;
          case 'card_payment':
            monthCardPayments = monthCardPayments.plus(t.amount);
            monthCardFees = monthCardFees.plus(t.feeAmount);
            break;
          case 'bank_transfer_in':
            monthTransfersIn = monthTransfersIn.plus(t.amount);
            break;
          case 'bank_transfer_out':
            monthTransfersOut = monthTransfersOut.plus(t.amount);
            break;
          default:
            break;
        }
      }

      return {
        asOf: todayStr,
        baseCurrency: company.baseCurrency,
        totalAccounts: bankAccounts.length,
        activeAccounts: activeAccounts.length,
        activeChequeBooks: activeBooks,
        totalBookBalance: money(totalBookBalance),
        totalOverdraftLimit: money(totalOverdraftLimit),
        balancesByCurrency: [...balancesByCurrency.entries()].map(([currency, balance]) => ({ currency, balance: money(balance) })),
        cheques: {
          incomingPendingCount: inPendingCount,
          incomingPendingTotal: money(inPendingTotal),
          incomingDepositedCount: inDepositedCount,
          incomingDepositedTotal: money(inDepositedTotal),
          outgoingPendingCount: outPendingCount,
          outgoingPendingTotal: money(outPendingTotal),
          bouncedCount,
          dueToDepositCount: duePdcCount,
        },
        thisMonth: {
          cashDeposits: money(monthCashDeposits),
          chequeDeposits: money(monthChequeDeposits),
          cardReceipts: money(monthCardReceipts),
          cardPayments: money(monthCardPayments),
          cardFees: money(monthCardFees),
          transfersIn: money(monthTransfersIn),
          transfersOut: money(monthTransfersOut),
        },
      };
    });
  }

  // =========================================================================
  // CHEQUE BOOKS
  // =========================================================================

  async listChequeBooks(ctx: RequestContext, q: ListChequeBooksDto) {
    const where: Prisma.FinChequeBookWhereInput = {
      ...(q.bankAccountId ? { bankAccountId: q.bankAccountId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.q ? { OR: [{ bookNo: { contains: q.q } }, { notes: { contains: q.q } }] } : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['bookNo', 'issuedDate', 'status', 'createdAt'], '-issuedDate,-createdAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [items, total] = await Promise.all([
        tx.finChequeBook.findMany({
          where,
          orderBy,
          include: { bankAccount: { select: { id: true, name: true, bankName: true, accountNumberLast4: true, currency: true } } },
          ...pageArgs(q),
        }),
        tx.finChequeBook.count({ where }),
      ]);
      return toPage(items.map(chequeBookView), total, q);
    });
  }

  async createChequeBook(ctx: RequestContext, meta: RequestMetadata, dto: CreateChequeBookDto) {
    if (dto.endNumber < dto.startNumber) {
      throw invalid('endNumber', 'must be greater than or equal to startNumber');
    }
    const leafCount = dto.endNumber - dto.startNumber + 1;
    if (leafCount > 10000) {
      throw invalid('endNumber', 'cheque book cannot exceed 10,000 leaves');
    }
    const issuedDate = parseDate(dto.issuedDate, 'issuedDate');
    const padding = dto.numberPadding ?? 6;
    const prefix = dto.seriesPrefix?.trim() || null;

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const bank = await tx.finBankAccount.findFirst({ where: { id: dto.bankAccountId, companyId: ctx.companyId } });
      if (!bank) throw notFound('Bank account');

      const bookNo = dto.bookNo?.trim() || (await this.sequences.next(tx, ctx.companyId, 'cheque_book', issuedDate)).formatted;
      const dup = await tx.finChequeBook.findFirst({
        where: { companyId: ctx.companyId, bankAccountId: dto.bankAccountId, bookNo },
        select: { id: true },
      });
      if (dup) throw new BusinessRuleException('DUPLICATE_CHEQUE_BOOK', `Cheque book "${bookNo}" already exists for this bank account`, 409);

      // Overlap check on same bank account & prefix
      const existing = await tx.finChequeBook.findMany({
        where: { companyId: ctx.companyId, bankAccountId: dto.bankAccountId, status: { in: ['active', 'exhausted'] } },
      });
      for (const e of existing) {
        if ((e.seriesPrefix ?? '') === (prefix ?? '') && dto.startNumber <= e.endNumber && dto.endNumber >= e.startNumber) {
          throw new BusinessRuleException(
            'CHEQUE_BOOK_OVERLAP',
            `Leaf range overlaps with existing cheque book ${e.bookNo} (${e.startNumber}–${e.endNumber})`,
            409,
          );
        }
      }

      const row = await tx.finChequeBook.create({
        data: {
          companyId: ctx.companyId,
          bankAccountId: dto.bankAccountId,
          bookNo,
          seriesPrefix: prefix,
          startNumber: dto.startNumber,
          endNumber: dto.endNumber,
          leafCount,
          nextNumber: dto.startNumber,
          numberPadding: padding,
          issuedDate,
          status: 'active',
          notes: dto.notes?.trim() || null,
          createdBy: ctx.userId,
        },
        include: { bankAccount: { select: { id: true, name: true, bankName: true, accountNumberLast4: true, currency: true } } },
      });
      const view = chequeBookView(row);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, { module: 'finance', action: 'create_cheque_book', entityType: 'fin_cheque_book', entityId: row.id, after: view }),
      );
      return view;
    });
  }

  async updateChequeBook(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateChequeBookDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.finChequeBook.findFirst({
        where: { id, companyId: ctx.companyId },
        include: { bankAccount: { select: { id: true, name: true, bankName: true, accountNumberLast4: true, currency: true } } },
      });
      if (!before) throw notFound('Cheque book');

      const res = await tx.finChequeBook.updateMany({
        where: { id, version: dto.version },
        data: {
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      const after = await tx.finChequeBook.findUniqueOrThrow({
        where: { id },
        include: { bankAccount: { select: { id: true, name: true, bankName: true, accountNumberLast4: true, currency: true } } },
      });
      const view = chequeBookView(after);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'finance',
          action: 'update_cheque_book',
          entityType: 'fin_cheque_book',
          entityId: id,
          before: chequeBookView(before),
          after: view,
        }),
      );
      return view;
    });
  }

  // =========================================================================
  // CHEQUES (INCOMING / OUTGOING)
  // =========================================================================

  private async syncChequeStatusToSourceInTx(
    tx: Tx,
    companyId: string,
    sourceType: string | null,
    sourceId: string | null,
    status: ChequeStatus,
    bankAccountId: string | null,
  ) {
    if (!sourceType || !sourceId || sourceType === 'manual') return;
    const mapped = status === 'stopped' ? 'cancelled' : status;
    if (sourceType === 'sales_payment') {
      await tx.salesPayment.updateMany({
        where: { id: sourceId, companyId },
        data: { chequeStatus: mapped, ...(bankAccountId ? { bankAccountId } : {}) },
      });
    } else if (sourceType === 'supplier_payment') {
      await tx.supplierPayment.updateMany({
        where: { id: sourceId, companyId },
        data: { chequeStatus: mapped, ...(bankAccountId ? { bankAccountId } : {}) },
      });
    } else if (sourceType === 'fin_payment') {
      await tx.finPayment.updateMany({
        where: { id: sourceId, companyId },
        data: { chequeStatus: mapped, ...(bankAccountId ? { bankAccountId } : {}) },
      });
    }
  }

  async listCheques(ctx: RequestContext, q: ListChequesDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const today = q.dueOnly ? parseDate(await companyToday(tx, ctx.companyId), 'today') : undefined;
      const where: Prisma.FinChequeWhereInput = {
        ...(q.direction ? { direction: q.direction } : {}),
        ...(q.status ? { status: q.status } : {}),
        ...(q.bankAccountId ? { bankAccountId: q.bankAccountId } : {}),
        ...(q.isPostDated !== undefined ? { isPostDated: q.isPostDated } : {}),
        ...(today ? { status: 'pending', chequeDate: { lte: today } } : {}),
        ...(q.from || q.to
          ? {
              chequeDate: {
                ...(q.from ? { gte: parseDate(q.from, 'from') } : {}),
                ...(q.to ? { lte: parseDate(q.to, 'to') } : {}),
              },
            }
          : {}),
        ...(q.q
          ? {
              OR: [
                { chequeNo: { contains: q.q } },
                { chequeRef: { contains: q.q } },
                { payeeName: { contains: q.q } },
                { drawerBankName: { contains: q.q } },
                { depositSlipNo: { contains: q.q } },
              ],
            }
          : {}),
      };
      const orderBy = buildOrderBy(q.sort, ['chequeDate', 'issueDate', 'amount', 'chequeNo', 'status', 'createdAt'], '-chequeDate,-createdAt');
      const [items, total] = await Promise.all([
        tx.finCheque.findMany({ where, orderBy, include: CHEQUE_INCLUDE, ...pageArgs(q) }),
        tx.finCheque.count({ where }),
      ]);
      return toPage(items.map(chequeView), total, q);
    });
  }

  async getCheque(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.finCheque.findFirst({ where: { id, companyId: ctx.companyId }, include: CHEQUE_INCLUDE });
      if (!row) throw notFound('Cheque');
      return chequeView(row);
    });
  }

  async createCheque(ctx: RequestContext, meta: RequestMetadata, dto: CreateChequeDto) {
    const amount = dec(dto.amount);
    if (amount.lte(ZERO)) throw invalid('amount', 'must be greater than zero');
    const chequeDate = parseDate(dto.chequeDate, 'chequeDate');

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const issueDate = dto.issueDate ? parseDate(dto.issueDate, 'issueDate') : parseDate(await companyToday(tx, ctx.companyId), 'issueDate');
      const isPostDated = chequeDate > issueDate;
      const initialStatus: ChequeStatus = dto.direction === 'incoming' && dto.status === 'deposited' ? 'deposited' : 'pending';

      let bankAccountId = dto.bankAccountId ?? null;
      let bankCurrency = dto.currency?.toUpperCase() ?? null;
      let chequeNo = dto.chequeNo?.trim() || '';
      let chequeBookId: string | null = null;
      let drawerBankName = dto.drawerBankName?.trim() || null;
      let drawerBankCode = dto.drawerBankCode?.trim() || null;
      let drawerBranchName = dto.drawerBranchName?.trim() || null;
      let drawerBranchCode = dto.drawerBranchCode?.trim() || null;

      if (dto.chequeBookId) {
        if (dto.direction !== 'outgoing') {
          throw invalid('chequeBookId', 'can only be used for outgoing (issued) cheques');
        }
        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM fin_cheque_books WHERE id = ${dto.chequeBookId} AND company_id = ${ctx.companyId} FOR UPDATE`;
        if (locked.length === 0) throw notFound('Cheque book');

        const book = await tx.finChequeBook.findUniqueOrThrow({ where: { id: dto.chequeBookId } });
        if (book.status !== 'active') {
          throw new BusinessRuleException('CHEQUE_BOOK_INACTIVE', `Cheque book ${book.bookNo} is ${book.status}`, 422);
        }
        if (book.nextNumber > book.endNumber) {
          throw new BusinessRuleException('CHEQUE_BOOK_EXHAUSTED', `Cheque book ${book.bookNo} has no remaining leaves`, 422);
        }
        chequeBookId = book.id;
        bankAccountId = book.bankAccountId;
        if (!chequeNo) {
          chequeNo = formatChequeNumber(book.seriesPrefix, book.nextNumber, book.numberPadding);
        }
        const nextNum = book.nextNumber + 1;
        await tx.finChequeBook.update({
          where: { id: book.id },
          data: {
            nextNumber: nextNum,
            status: nextNum > book.endNumber ? 'exhausted' : 'active',
            version: { increment: 1 },
          },
        });
      }

      if (!chequeNo) throw invalid('chequeNo', 'is required');

      if (dto.direction === 'outgoing' && !bankAccountId) {
        throw invalid('bankAccountId', 'Company bank account is required for outgoing cheques');
      }
      if (initialStatus === 'deposited' && !bankAccountId) {
        throw invalid('bankAccountId', 'Select a company bank account to deposit the cheque into');
      }

      if (bankAccountId) {
        const bank = await tx.finBankAccount.findFirst({ where: { id: bankAccountId, companyId: ctx.companyId } });
        if (!bank) throw notFound('Bank account');
        bankCurrency = bankCurrency ?? bank.currency;
        if (dto.direction === 'outgoing') {
          drawerBankName = drawerBankName ?? bank.bankName;
          drawerBankCode = drawerBankCode ?? bank.bankCode;
          drawerBranchName = drawerBranchName ?? bank.branchName;
          drawerBranchCode = drawerBranchCode ?? bank.branchCode;
        }
      }

      if (!bankCurrency) {
        const company = await tx.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { baseCurrency: true } });
        bankCurrency = company.baseCurrency;
      }

      if (dto.counterAccountId) {
        await this.accounts.assertPostableAccountInTx(tx, ctx.companyId, dto.counterAccountId);
      }

      const chequeRef = (await this.sequences.next(tx, ctx.companyId, 'cheque', issueDate)).formatted;
      const depositDate =
        initialStatus === 'deposited' ? (dto.depositDate ? parseDate(dto.depositDate, 'depositDate') : issueDate) : null;

      const row = await tx.finCheque.create({
        data: {
          companyId: ctx.companyId,
          chequeRef,
          direction: dto.direction,
          chequeNo,
          chequeDate,
          issueDate,
          amount,
          currency: bankCurrency,
          payeeName: dto.payeeName.trim(),
          partyType: dto.partyType ?? null,
          partyId: dto.partyId ?? null,
          crossingType: dto.crossingType ?? 'account_payee',
          isPostDated,
          bankAccountId,
          chequeBookId,
          drawerBankName,
          drawerBankCode,
          drawerBranchName,
          drawerBranchCode,
          drawerAccountNo: dto.drawerAccountNo?.trim() || null,
          status: initialStatus,
          depositDate,
          depositSlipNo: initialStatus === 'deposited' ? dto.depositSlipNo?.trim() || null : null,
          counterAccountId: dto.counterAccountId ?? null,
          sourceType: 'manual',
          memo: dto.memo?.trim() || null,
          createdBy: ctx.userId,
        },
        include: CHEQUE_INCLUDE,
      });

      // If immediately deposited, create a pending cheque_deposit bank transaction
      if (initialStatus === 'deposited' && bankAccountId && depositDate) {
        const txnNo = (await this.sequences.next(tx, ctx.companyId, 'bank_deposit', depositDate)).formatted;
        await tx.finBankTransaction.create({
          data: {
            companyId: ctx.companyId,
            txnNo,
            bankAccountId,
            txnType: 'cheque_deposit',
            direction: 'inflow',
            txnDate: depositDate,
            valueDate: chequeDate,
            amount,
            feeAmount: ZERO,
            netAmount: amount,
            currency: bankCurrency,
            reference: chequeNo,
            paymentChannel: 'cheque',
            depositSlipNo: dto.depositSlipNo?.trim() || null,
            counterpartyName: dto.payeeName.trim(),
            counterpartyBank: drawerBankName,
            status: 'pending',
            counterAccountId: dto.counterAccountId ?? null,
            chequeId: row.id,
            notes: `Cheque deposit #${chequeNo}`,
            createdBy: ctx.userId,
          },
        });
      }

      const view = chequeView(row);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, { module: 'finance', action: 'create_cheque', entityType: 'fin_cheque', entityId: row.id, after: view }),
      );
      return view;
    });
  }

  async depositCheques(ctx: RequestContext, meta: RequestMetadata, dto: DepositChequesDto) {
    const depositDate = parseDate(dto.depositDate, 'depositDate');
    const uniqueIds = [...new Set(dto.chequeIds)];

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const bank = await tx.finBankAccount.findFirst({ where: { id: dto.bankAccountId, companyId: ctx.companyId } });
      if (!bank) throw notFound('Bank account');
      if (!bank.isActive) throw new BusinessRuleException('BANK_ACCOUNT_INACTIVE', 'Cannot deposit into an inactive bank account', 422);

      const cheques = await tx.finCheque.findMany({
        where: { id: { in: uniqueIds }, companyId: ctx.companyId },
      });
      if (cheques.length !== uniqueIds.length) {
        throw notFound('One or more cheques');
      }

      for (const c of cheques) {
        if (c.direction !== 'incoming') {
          throw new BusinessRuleException('INVALID_CHEQUE_DIRECTION', `Cheque ${c.chequeNo} is outgoing and cannot be deposited`, 422);
        }
        if (c.status !== 'pending' && c.status !== 'bounced') {
          throw new BusinessRuleException('INVALID_CHEQUE_STATUS', `Cheque ${c.chequeNo} is ${c.status} and cannot be deposited`, 422);
        }
      }

      const slipNo = dto.depositSlipNo?.trim() || (await this.sequences.next(tx, ctx.companyId, 'bank_deposit', depositDate)).formatted;
      let totalAmount = ZERO;
      const updatedIds: string[] = [];

      for (const c of cheques) {
        totalAmount = totalAmount.plus(c.amount);
        await tx.finCheque.update({
          where: { id: c.id },
          data: {
            bankAccountId: bank.id,
            status: 'deposited',
            depositDate,
            depositSlipNo: slipNo,
            version: { increment: 1 },
          },
        });
        await this.syncChequeStatusToSourceInTx(tx, ctx.companyId, c.sourceType, c.sourceId, 'deposited', bank.id);

        const txnNo = (await this.sequences.next(tx, ctx.companyId, 'bank_deposit', depositDate)).formatted;
        await tx.finBankTransaction.create({
          data: {
            companyId: ctx.companyId,
            txnNo,
            bankAccountId: bank.id,
            txnType: 'cheque_deposit',
            direction: 'inflow',
            txnDate: depositDate,
            valueDate: c.chequeDate,
            amount: c.amount,
            feeAmount: ZERO,
            netAmount: c.amount,
            currency: bank.currency,
            reference: c.chequeNo,
            paymentChannel: 'cheque',
            depositSlipNo: slipNo,
            depositedBy: dto.depositedBy?.trim() || null,
            counterpartyName: c.payeeName,
            counterpartyBank: c.drawerBankName,
            status: 'pending',
            counterAccountId: c.counterAccountId,
            chequeId: c.id,
            notes: dto.notes?.trim() || `Cheque deposit #${c.chequeNo} (${c.chequeRef})`,
            createdBy: ctx.userId,
          },
        });
        updatedIds.push(c.id);
      }

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'finance',
          action: 'deposit_cheques',
          entityType: 'fin_bank_account',
          entityId: bank.id,
          after: { depositSlipNo: slipNo, bankAccountId: bank.id, count: updatedIds.length, totalAmount: money(totalAmount), chequeIds: updatedIds },
        }),
      );

      return {
        depositSlipNo: slipNo,
        bankAccountId: bank.id,
        depositDate: dto.depositDate,
        count: updatedIds.length,
        totalAmount: money(totalAmount),
        chequeIds: updatedIds,
      };
    });
  }

  async transitionCheque(ctx: RequestContext, meta: RequestMetadata, id: string, dto: TransitionChequeDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM fin_cheques WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      if (locked.length === 0) throw notFound('Cheque');

      const before = await tx.finCheque.findUniqueOrThrow({ where: { id }, include: CHEQUE_INCLUDE });
      if (before.version !== dto.version) throw versionMismatch();

      const from = before.status as ChequeStatus;
      const to = dto.status as ChequeStatus;
      const direction = before.direction as ChequeDirection;
      if (!canTransitionCheque(direction, from, to)) {
        throw new BusinessRuleException('INVALID_CHEQUE_TRANSITION', `Cannot transition ${direction} cheque from "${from}" to "${to}"`, 422);
      }

      const actionDate = dto.actionDate ? parseDate(dto.actionDate, 'actionDate') : parseDate(await companyToday(tx, ctx.companyId), 'actionDate');
      const bankAccountId = dto.bankAccountId ?? before.bankAccountId;
      const counterAccountId = dto.counterAccountId !== undefined ? dto.counterAccountId : before.counterAccountId;

      if ((to === 'deposited' || to === 'cleared') && !bankAccountId && from !== 'endorsed') {
        throw invalid('bankAccountId', 'Select a company bank account before depositing or clearing');
      }

      const bank = bankAccountId
        ? await tx.finBankAccount.findFirst({ where: { id: bankAccountId, companyId: ctx.companyId } })
        : null;
      if (bankAccountId && !bank) throw notFound('Bank account');

      let journalEntryId = before.journalEntryId;
      let reversalJournalId = before.reversalJournalId;
      const returnCharges = dto.returnCharges ? dec(dto.returnCharges) : before.returnCharges;

      const updateData: Prisma.FinChequeUncheckedUpdateInput = {
        status: to,
        bankAccountId,
        counterAccountId,
        version: { increment: 1 },
      };

      if (to === 'deposited') {
        const slipNo = dto.depositSlipNo?.trim() || (await this.sequences.next(tx, ctx.companyId, 'bank_deposit', actionDate)).formatted;
        updateData.depositDate = actionDate;
        updateData.depositSlipNo = slipNo;

        const txnNo = (await this.sequences.next(tx, ctx.companyId, 'bank_deposit', actionDate)).formatted;
        await tx.finBankTransaction.create({
          data: {
            companyId: ctx.companyId,
            txnNo,
            bankAccountId: bank!.id,
            txnType: 'cheque_deposit',
            direction: 'inflow',
            txnDate: actionDate,
            valueDate: before.chequeDate,
            amount: before.amount,
            feeAmount: ZERO,
            netAmount: before.amount,
            currency: bank!.currency,
            reference: before.chequeNo,
            paymentChannel: 'cheque',
            depositSlipNo: slipNo,
            counterpartyName: before.payeeName,
            counterpartyBank: before.drawerBankName,
            status: 'pending',
            counterAccountId,
            chequeId: before.id,
            notes: `Cheque deposit #${before.chequeNo}`,
            createdBy: ctx.userId,
          },
        });
      }

      if (to === 'cleared') {
        updateData.clearedDate = actionDate;
      }

      if (to === 'cleared' && bank) {
        if (!before.depositDate && direction === 'incoming' && from !== 'endorsed') {
          updateData.depositDate = actionDate;
        }

        // Post GL journal if counterAccountId is set and not already posted
        if (counterAccountId && !journalEntryId) {
          await this.accounts.assertPostableAccountInTx(tx, ctx.companyId, counterAccountId);
          const lines: PostDirectLineInput[] =
            direction === 'incoming'
              ? [
                  { accountId: bank.glAccountId, debit: before.amount, credit: ZERO, memo: `Cheque #${before.chequeNo} cleared` },
                  { accountId: counterAccountId, debit: ZERO, credit: before.amount, memo: `Cheque receipt — ${before.payeeName}` },
                ]
              : [
                  { accountId: counterAccountId, debit: before.amount, credit: ZERO, memo: `Cheque payment — ${before.payeeName}` },
                  { accountId: bank.glAccountId, debit: ZERO, credit: before.amount, memo: `Cheque #${before.chequeNo} cleared` },
                ];
          const posted = await this.journals.postDirect(tx, {
            companyId: ctx.companyId,
            entryDate: actionDate,
            description: `Cheque #${before.chequeNo} cleared (${before.payeeName})`,
            sourceType: 'fin_cheque',
            sourceId: before.id,
            actorUserId: ctx.userId,
            meta,
            lines,
          });
          journalEntryId = posted.id;
          updateData.journalEntryId = journalEntryId;
        }

        // Update existing pending bank txn or create cleared txn
        const existingTxn = await tx.finBankTransaction.findFirst({
          where: { companyId: ctx.companyId, chequeId: before.id, status: 'pending' },
          orderBy: { createdAt: 'desc' },
        });
        if (existingTxn) {
          await tx.finBankTransaction.update({
            where: { id: existingTxn.id },
            data: { status: 'cleared', valueDate: actionDate, journalEntryId, version: { increment: 1 } },
          });
        } else {
          const seqKey = direction === 'incoming' ? 'bank_deposit' : 'bank_transaction';
          const txnNo = (await this.sequences.next(tx, ctx.companyId, seqKey, actionDate)).formatted;
          await tx.finBankTransaction.create({
            data: {
              companyId: ctx.companyId,
              txnNo,
              bankAccountId: bank.id,
              txnType: direction === 'incoming' ? 'cheque_deposit' : 'cheque_payment',
              direction: direction === 'incoming' ? 'inflow' : 'outflow',
              txnDate: actionDate,
              valueDate: actionDate,
              amount: before.amount,
              feeAmount: ZERO,
              netAmount: before.amount,
              currency: bank.currency,
              reference: before.chequeNo,
              paymentChannel: 'cheque',
              counterpartyName: before.payeeName,
              counterpartyBank: before.drawerBankName,
              status: 'cleared',
              counterAccountId,
              journalEntryId,
              chequeId: before.id,
              notes: `Cheque #${before.chequeNo} cleared`,
              createdBy: ctx.userId,
            },
          });
        }
      }

      if (to === 'bounced') {
        updateData.bouncedDate = actionDate;
        updateData.bounceReason = dto.reason?.trim() || 'Refer to drawer';
        updateData.returnCharges = returnCharges;

        // Mark latest linked txn bounced
        await tx.finBankTransaction.updateMany({
          where: { companyId: ctx.companyId, chequeId: before.id, status: { in: ['pending', 'cleared', 'posted'] } },
          data: { status: 'bounced' },
        });

        // Reverse posted journal if previously cleared with GL posting
        if (journalEntryId && !reversalJournalId) {
          const rev = await this.journals.reverseInTx(tx, ctx.companyId, journalEntryId, {
            reversalDate: actionDate,
            description: `Cheque #${before.chequeNo} bounced/returned (${updateData.bounceReason})`,
            actorUserId: ctx.userId,
            meta,
          });
          reversalJournalId = rev.id;
          updateData.reversalJournalId = reversalJournalId;
        }

        // Record return charges as a bank_charge transaction if > 0 and bank is linked
        if (returnCharges.gt(ZERO) && bank) {
          let feeJournalId: string | null = null;
          if (dto.feeAccountId) {
            await this.accounts.assertPostableAccountInTx(tx, ctx.companyId, dto.feeAccountId);
            const feePosted = await this.journals.postDirect(tx, {
              companyId: ctx.companyId,
              entryDate: actionDate,
              description: `Cheque return charges — #${before.chequeNo}`,
              actorUserId: ctx.userId,
              meta,
              lines: [
                { accountId: dto.feeAccountId, debit: returnCharges, credit: ZERO, memo: `Return fee #${before.chequeNo}` },
                { accountId: bank.glAccountId, debit: ZERO, credit: returnCharges, memo: `Return fee #${before.chequeNo}` },
              ],
            });
            feeJournalId = feePosted.id;
          }
          const feeTxnNo = (await this.sequences.next(tx, ctx.companyId, 'bank_transaction', actionDate)).formatted;
          await tx.finBankTransaction.create({
            data: {
              companyId: ctx.companyId,
              txnNo: feeTxnNo,
              bankAccountId: bank.id,
              txnType: 'bank_charge',
              direction: 'outflow',
              txnDate: actionDate,
              valueDate: actionDate,
              amount: returnCharges,
              feeAmount: ZERO,
              netAmount: returnCharges,
              currency: bank.currency,
              reference: before.chequeNo,
              paymentChannel: 'cheque',
              counterpartyName: bank.bankName,
              status: 'posted',
              counterAccountId: dto.feeAccountId ?? null,
              journalEntryId: feeJournalId,
              chequeId: before.id,
              notes: `Cheque return charges for #${before.chequeNo}`,
              createdBy: ctx.userId,
            },
          });
        }
      }

      if (to === 'cancelled' || to === 'stopped') {
        updateData.cancelledDate = actionDate;
        updateData.cancelReason = dto.reason?.trim() || (to === 'stopped' ? 'Payment stopped' : 'Cancelled');
        await tx.finBankTransaction.updateMany({
          where: { companyId: ctx.companyId, chequeId: before.id, status: 'pending' },
          data: { status: 'voided', voidedAt: new Date(), voidReason: updateData.cancelReason },
        });
      }

      const after = await tx.finCheque.update({
        where: { id: before.id },
        data: updateData,
        include: CHEQUE_INCLUDE,
      });

      await this.syncChequeStatusToSourceInTx(tx, ctx.companyId, before.sourceType, before.sourceId, to, bankAccountId);

      // If this incoming cheque was endorsed to a supplier payment, keep that supplier payment's chequeStatus in sync
      if (before.endorsedPaymentId) {
        const mapped = to === 'stopped' ? 'cancelled' : to;
        await tx.supplierPayment.updateMany({
          where: { id: before.endorsedPaymentId, companyId: ctx.companyId },
          data: { chequeStatus: mapped },
        });
      }

      const view = chequeView(after);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'finance',
          action: `cheque_${to}`,
          entityType: 'fin_cheque',
          entityId: after.id,
          before: chequeView(before),
          after: view,
        }),
      );
      return view;
    });
  }

  /** Idempotently imports cheque payments from Sales, Purchasing, and Finance Subledger into the centralized cheque register. */
  async syncPaymentCheques(ctx: RequestContext, meta: RequestMetadata) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [salesPays, supplierPays, finPays, existing] = await Promise.all([
        tx.salesPayment.findMany({
          where: { companyId: ctx.companyId, method: 'cheque', status: 'posted' },
          include: { invoice: { select: { invoiceNo: true } } },
        }),
        tx.supplierPayment.findMany({
          where: { companyId: ctx.companyId, method: 'cheque', status: 'posted' },
          include: { supplier: { select: { name: true } }, invoice: { select: { invoiceNo: true } } },
        }),
        tx.finPayment.findMany({
          where: { companyId: ctx.companyId, method: 'cheque', status: 'posted' },
        }),
        tx.finCheque.findMany({
          where: { companyId: ctx.companyId, sourceType: { not: null }, sourceId: { not: null } },
          select: { sourceType: true, sourceId: true },
        }),
      ]);

      const customerIds = [...new Set(salesPays.map((p) => p.customerId))];
      const customers =
        customerIds.length > 0
          ? await tx.crmCustomer.findMany({ where: { id: { in: customerIds }, companyId: ctx.companyId }, select: { id: true, name: true } })
          : [];
      const custName = new Map(customers.map((c) => [c.id, c.name]));

      const company = await tx.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { baseCurrency: true } });
      const seen = new Set(existing.map((e) => `${e.sourceType}:${e.sourceId}`));
      let imported = 0;

      for (const sp of salesPays) {
        if (!sp.chequeNo || seen.has(`sales_payment:${sp.id}`)) continue;
        const chqDate = sp.chequeDate ?? sp.paymentDate;
        const ref = (await this.sequences.next(tx, ctx.companyId, 'cheque', sp.paymentDate)).formatted;
        await tx.finCheque.create({
          data: {
            companyId: ctx.companyId,
            chequeRef: ref,
            direction: 'incoming',
            chequeNo: sp.chequeNo,
            chequeDate: chqDate,
            issueDate: sp.paymentDate,
            amount: sp.amount,
            currency: sp.currency,
            payeeName: custName.get(sp.customerId) ?? 'Customer',
            partyType: 'customer',
            partyId: sp.customerId,
            isPostDated: chqDate > sp.paymentDate,
            bankAccountId: sp.bankAccountId,
            drawerBankName: sp.bankName,
            drawerBranchName: sp.bankBranch,
            status: sp.chequeStatus ?? 'pending',
            endorsedToSupplierId: sp.endorsedToSupplierId,
            endorsedToName: sp.endorsedToSupplierName,
            sourceType: 'sales_payment',
            sourceId: sp.id,
            memo: `Synced from ${sp.paymentNo} (${sp.invoice.invoiceNo})`,
            createdBy: ctx.userId,
          },
        });
        imported += 1;
      }

      for (const pp of supplierPays) {
        // Party cheques are endorsed customer cheques (incoming), not company-issued outgoing cheques
        if (pp.chequeSource === 'party') continue;
        if (!pp.chequeNo || seen.has(`supplier_payment:${pp.id}`)) continue;
        const chqDate = pp.chequeDate ?? pp.paymentDate;
        const ref = (await this.sequences.next(tx, ctx.companyId, 'cheque', pp.paymentDate)).formatted;
        await tx.finCheque.create({
          data: {
            companyId: ctx.companyId,
            chequeRef: ref,
            direction: 'outgoing',
            chequeNo: pp.chequeNo,
            chequeDate: chqDate,
            issueDate: pp.paymentDate,
            amount: pp.amount,
            currency: pp.currency,
            payeeName: pp.supplier.name,
            partyType: 'supplier',
            partyId: pp.supplierId,
            isPostDated: chqDate > pp.paymentDate,
            bankAccountId: pp.bankAccountId,
            drawerBankName: pp.bankName,
            drawerBranchName: pp.bankBranch,
            status: pp.chequeStatus ?? 'pending',
            sourceType: 'supplier_payment',
            sourceId: pp.id,
            memo: `Synced from ${pp.paymentNo} (${pp.invoice.invoiceNo})`,
            createdBy: ctx.userId,
          },
        });
        imported += 1;
      }

      for (const fp of finPays) {
        if (!fp.chequeNo || seen.has(`fin_payment:${fp.id}`)) continue;
        const chqDate = fp.chequeDate ?? fp.paymentDate;
        const ref = (await this.sequences.next(tx, ctx.companyId, 'cheque', fp.paymentDate)).formatted;
        await tx.finCheque.create({
          data: {
            companyId: ctx.companyId,
            chequeRef: ref,
            direction: fp.direction === 'receipt' ? 'incoming' : 'outgoing',
            chequeNo: fp.chequeNo,
            chequeDate: chqDate,
            issueDate: fp.paymentDate,
            amount: fp.amount,
            currency: company.baseCurrency,
            payeeName: fp.partyName,
            partyType: fp.direction === 'receipt' ? 'customer' : 'supplier',
            partyId: fp.partyId,
            isPostDated: chqDate > fp.paymentDate,
            bankAccountId: fp.bankAccountId,
            drawerBankName: fp.bankName,
            drawerBranchName: fp.bankBranch,
            status: fp.chequeStatus ?? 'pending',
            journalEntryId: fp.journalEntryId,
            sourceType: 'fin_payment',
            sourceId: fp.id,
            memo: `Synced from ${fp.paymentNo}`,
            createdBy: ctx.userId,
          },
        });
        imported += 1;
      }

      if (imported > 0) {
        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'finance',
            action: 'sync_payment_cheques',
            entityType: 'fin_cheque',
            entityId: ctx.companyId,
            after: { imported },
          }),
        );
      }
      return { imported };
    });
  }

  // =========================================================================
  // BANK TRANSACTIONS (CASH DEPOSITS, CARD PAYMENTS, TRANSFERS, CHARGES)
  // =========================================================================

  async listTransactions(ctx: RequestContext, q: ListBankTransactionsDto) {
    let typeFilter: Prisma.FinBankTransactionWhereInput = {};
    if (q.txnTypes) {
      const types = q.txnTypes
        .split(',')
        .map((s) => s.trim())
        .filter((s) => BANK_TXN_SET.has(s));
      if (types.length > 0) typeFilter = { txnType: { in: types } };
    } else if (q.txnType) {
      typeFilter = { txnType: q.txnType };
    }

    const where: Prisma.FinBankTransactionWhereInput = {
      ...(q.bankAccountId ? { bankAccountId: q.bankAccountId } : {}),
      ...typeFilter,
      ...(q.direction ? { direction: q.direction } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.from || q.to
        ? {
            txnDate: {
              ...(q.from ? { gte: parseDate(q.from, 'from') } : {}),
              ...(q.to ? { lte: parseDate(q.to, 'to') } : {}),
            },
          }
        : {}),
      ...(q.q
        ? {
            OR: [
              { txnNo: { contains: q.q } },
              { reference: { contains: q.q } },
              { depositSlipNo: { contains: q.q } },
              { counterpartyName: { contains: q.q } },
              { approvalCode: { contains: q.q } },
              { batchNo: { contains: q.q } },
              { notes: { contains: q.q } },
            ],
          }
        : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['txnDate', 'txnNo', 'amount', 'netAmount', 'status', 'createdAt'], '-txnDate,-createdAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [items, total] = await Promise.all([
        tx.finBankTransaction.findMany({ where, orderBy, include: TXN_INCLUDE, ...pageArgs(q) }),
        tx.finBankTransaction.count({ where }),
      ]);
      return toPage(items.map(bankTxnView), total, q);
    });
  }

  async getTransaction(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.finBankTransaction.findFirst({ where: { id, companyId: ctx.companyId }, include: TXN_INCLUDE });
      if (!row) throw notFound('Bank transaction');
      return bankTxnView(row);
    });
  }

  async createTransaction(ctx: RequestContext, meta: RequestMetadata, dto: CreateBankTransactionDto) {
    const amount = dec(dto.amount);
    if (amount.lte(ZERO)) throw invalid('amount', 'must be greater than zero');
    const feeAmount = dto.feeAmount ? dec(dto.feeAmount) : ZERO;
    if (feeAmount.isNegative()) throw invalid('feeAmount', 'cannot be negative');
    const txnDate = parseDate(dto.txnDate, 'txnDate');
    const valueDate = dto.valueDate ? parseDate(dto.valueDate, 'valueDate') : txnDate;
    const txnType = dto.txnType as BankTxnType;
    const direction = txnType === 'internal_transfer' ? 'outflow' : directionForTxnType(txnType);

    const netAmount = direction === 'inflow' ? amount.minus(feeAmount) : amount.plus(feeAmount);
    if (direction === 'inflow' && netAmount.lte(ZERO)) {
      throw invalid('feeAmount', 'must be less than gross amount for inflows');
    }

    if (txnType === 'internal_transfer') {
      if (!dto.transferToBankAccountId) throw invalid('transferToBankAccountId', 'Destination bank account is required');
      if (dto.transferToBankAccountId === dto.bankAccountId) {
        throw invalid('transferToBankAccountId', 'Destination bank account must differ from source bank account');
      }
    }

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const bank = await tx.finBankAccount.findFirst({ where: { id: dto.bankAccountId, companyId: ctx.companyId } });
      if (!bank) throw notFound('Bank account');
      if (!bank.isActive) throw new BusinessRuleException('BANK_ACCOUNT_INACTIVE', 'Bank account is inactive', 422);

      let toBank: Prisma.FinBankAccountGetPayload<object> | null = null;
      if (dto.transferToBankAccountId) {
        toBank = await tx.finBankAccount.findFirst({ where: { id: dto.transferToBankAccountId, companyId: ctx.companyId } });
        if (!toBank) throw notFound('Destination bank account');
        if (!toBank.isActive) throw new BusinessRuleException('BANK_ACCOUNT_INACTIVE', 'Destination bank account is inactive', 422);
      }

      const seqKey = txnType === 'cash_deposit' || txnType === 'cheque_deposit' ? 'bank_deposit' : 'bank_transaction';
      const txnNo = (await this.sequences.next(tx, ctx.companyId, seqKey, txnDate)).formatted;
      const status = dto.status ?? 'posted';

      let journalEntryId: string | null = null;
      const shouldPostGl = dto.postToGl === true || (dto.postToGl !== false && !!dto.counterAccountId);

      if (txnType === 'internal_transfer' && toBank && dto.postToGl === true) {
        const lines: PostDirectLineInput[] = [
          { accountId: toBank.glAccountId, debit: amount, credit: ZERO, memo: `Transfer from ${bank.name}` },
          { accountId: bank.glAccountId, debit: ZERO, credit: netAmount, memo: `Transfer to ${toBank.name}` },
        ];
        if (feeAmount.gt(ZERO) && dto.feeAccountId) {
          await this.accounts.assertPostableAccountInTx(tx, ctx.companyId, dto.feeAccountId);
          lines.push({ accountId: dto.feeAccountId, debit: feeAmount, credit: ZERO, memo: `Transfer fee (${txnNo})` });
        }
        const posted = await this.journals.postDirect(tx, {
          companyId: ctx.companyId,
          entryDate: txnDate,
          description: `Internal bank transfer ${bank.name} → ${toBank.name} (${txnNo})`,
          sourceType: 'fin_bank_transaction',
          sourceId: txnNo,
          actorUserId: ctx.userId,
          meta,
          lines,
        });
        journalEntryId = posted.id;
      } else if (txnType !== 'internal_transfer' && shouldPostGl && dto.counterAccountId) {
        await this.accounts.assertPostableAccountInTx(tx, ctx.companyId, dto.counterAccountId);
        const lines: PostDirectLineInput[] = [];
        if (direction === 'inflow') {
          lines.push({ accountId: bank.glAccountId, debit: netAmount, credit: ZERO, memo: `${txnType} ${txnNo}` });
          if (feeAmount.gt(ZERO)) {
            if (!dto.feeAccountId) throw invalid('feeAccountId', 'Select a fee expense GL account when feeAmount > 0 and posting to GL');
            await this.accounts.assertPostableAccountInTx(tx, ctx.companyId, dto.feeAccountId);
            lines.push({ accountId: dto.feeAccountId, debit: feeAmount, credit: ZERO, memo: `Bank/MDR fee ${txnNo}` });
          }
          lines.push({ accountId: dto.counterAccountId, debit: ZERO, credit: amount, memo: dto.notes?.trim() || `${txnType} ${txnNo}` });
        } else {
          lines.push({ accountId: dto.counterAccountId, debit: amount, credit: ZERO, memo: dto.notes?.trim() || `${txnType} ${txnNo}` });
          if (feeAmount.gt(ZERO)) {
            if (!dto.feeAccountId) throw invalid('feeAccountId', 'Select a fee expense GL account when feeAmount > 0 and posting to GL');
            await this.accounts.assertPostableAccountInTx(tx, ctx.companyId, dto.feeAccountId);
            lines.push({ accountId: dto.feeAccountId, debit: feeAmount, credit: ZERO, memo: `Bank fee ${txnNo}` });
          }
          lines.push({ accountId: bank.glAccountId, debit: ZERO, credit: netAmount, memo: `${txnType} ${txnNo}` });
        }
        const posted = await this.journals.postDirect(tx, {
          companyId: ctx.companyId,
          entryDate: txnDate,
          description: `${txnType.replace(/_/g, ' ')} — ${bank.name} (${txnNo})`,
          sourceType: 'fin_bank_transaction',
          sourceId: txnNo,
          actorUserId: ctx.userId,
          meta,
          lines,
        });
        journalEntryId = posted.id;
      }

      const defaultChannel =
        dto.paymentChannel ??
        (txnType === 'cash_deposit' || txnType === 'cash_withdrawal'
          ? 'cash'
          : txnType === 'card_receipt' || txnType === 'card_payment'
            ? 'card_pos'
            : txnType === 'cheque_deposit' || txnType === 'cheque_payment'
              ? 'cheque'
              : 'slips');

      const created = await tx.finBankTransaction.create({
        data: {
          companyId: ctx.companyId,
          txnNo,
          bankAccountId: bank.id,
          txnType,
          direction,
          txnDate,
          valueDate,
          amount,
          feeAmount,
          netAmount,
          currency: bank.currency,
          reference: dto.reference?.trim() || null,
          paymentChannel: defaultChannel,
          cardBrand: dto.cardBrand ?? null,
          cardType: dto.cardType ?? null,
          cardLast4: dto.cardLast4 ?? null,
          approvalCode: dto.approvalCode?.trim() || null,
          terminalId: dto.terminalId?.trim() || null,
          batchNo: dto.batchNo?.trim() || null,
          cardHolderName: dto.cardHolderName?.trim() || null,
          depositSlipNo: dto.depositSlipNo?.trim() || null,
          depositedBy: dto.depositedBy?.trim() || null,
          counterpartyName: dto.counterpartyName?.trim() || (toBank ? toBank.name : null),
          counterpartyBank: dto.counterpartyBank?.trim() || (toBank ? toBank.bankName : null),
          counterpartyAccount: dto.counterpartyAccount?.trim() || null,
          transferToBankAccountId: toBank?.id ?? null,
          cashDenominationJson: dto.cashDenominations ? JSON.stringify(dto.cashDenominations) : null,
          status,
          counterAccountId: dto.counterAccountId ?? null,
          feeAccountId: dto.feeAccountId ?? null,
          journalEntryId,
          branchId: dto.branchId ?? null,
          notes: dto.notes?.trim() || null,
          createdBy: ctx.userId,
        },
        include: TXN_INCLUDE,
      });

      // Paired inflow leg for internal transfers
      if (txnType === 'internal_transfer' && toBank) {
        const pairNo = (await this.sequences.next(tx, ctx.companyId, 'bank_transaction', txnDate)).formatted;
        const pair = await tx.finBankTransaction.create({
          data: {
            companyId: ctx.companyId,
            txnNo: pairNo,
            bankAccountId: toBank.id,
            txnType: 'internal_transfer',
            direction: 'inflow',
            txnDate,
            valueDate,
            amount,
            feeAmount: ZERO,
            netAmount: amount,
            currency: toBank.currency,
            reference: dto.reference?.trim() || txnNo,
            paymentChannel: defaultChannel,
            counterpartyName: bank.name,
            counterpartyBank: bank.bankName,
            transferToBankAccountId: bank.id,
            linkedTxnId: created.id,
            status,
            journalEntryId,
            branchId: dto.branchId ?? null,
            notes: dto.notes?.trim() || `Internal transfer from ${bank.name} (${txnNo})`,
            createdBy: ctx.userId,
          },
          select: { id: true },
        });
        await tx.finBankTransaction.update({ where: { id: created.id }, data: { linkedTxnId: pair.id } });
        created.linkedTxnId = pair.id;
      }

      const view = bankTxnView(created);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, { module: 'finance', action: `create_${txnType}`, entityType: 'fin_bank_transaction', entityId: created.id, after: view }),
      );
      return view;
    });
  }

  async clearTransaction(ctx: RequestContext, meta: RequestMetadata, id: string, dto: ClearBankTransactionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.finBankTransaction.findFirst({ where: { id, companyId: ctx.companyId }, include: TXN_INCLUDE });
      if (!before) throw notFound('Bank transaction');
      if (before.status !== 'pending' && before.status !== 'posted') {
        throw new BusinessRuleException('INVALID_TXN_STATUS', `Cannot mark a ${before.status} transaction as cleared`, 422);
      }
      const valueDate = dto.valueDate ? parseDate(dto.valueDate, 'valueDate') : before.valueDate ?? before.txnDate;
      const res = await tx.finBankTransaction.updateMany({
        where: { id, version: dto.version },
        data: { status: 'cleared', valueDate, version: { increment: 1 } },
      });
      if (res.count === 0) throw versionMismatch();
      const after = await tx.finBankTransaction.findUniqueOrThrow({ where: { id }, include: TXN_INCLUDE });
      const view = bankTxnView(after);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'finance',
          action: 'clear_bank_transaction',
          entityType: 'fin_bank_transaction',
          entityId: id,
          before: { status: before.status },
          after: { status: 'cleared', valueDate: view.valueDate },
        }),
      );
      return view;
    });
  }

  async voidTransaction(ctx: RequestContext, meta: RequestMetadata, id: string, dto: VoidBankTransactionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM fin_bank_transactions WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      if (locked.length === 0) throw notFound('Bank transaction');

      const before = await tx.finBankTransaction.findUniqueOrThrow({ where: { id }, include: TXN_INCLUDE });
      if (before.version !== dto.version) throw versionMismatch();
      if (before.status === 'voided') {
        throw new BusinessRuleException('ALREADY_VOIDED', 'Bank transaction is already voided', 409);
      }

      let reversalJournalId = before.reversalJournalId;
      if (before.journalEntryId && !reversalJournalId) {
        const today = parseDate(await companyToday(tx, ctx.companyId), 'today');
        const rev = await this.journals.reverseInTx(tx, ctx.companyId, before.journalEntryId, {
          reversalDate: today,
          description: `Void bank transaction ${before.txnNo}${dto.reason ? `: ${dto.reason}` : ''}`,
          actorUserId: ctx.userId,
          meta,
        });
        reversalJournalId = rev.id;
      }

      const now = new Date();
      const reason = dto.reason?.trim() || 'Voided by user';
      const after = await tx.finBankTransaction.update({
        where: { id: before.id },
        data: { status: 'voided', voidedAt: now, voidReason: reason, reversalJournalId, version: { increment: 1 } },
        include: TXN_INCLUDE,
      });

      if (before.linkedTxnId) {
        await tx.finBankTransaction.updateMany({
          where: { id: before.linkedTxnId, companyId: ctx.companyId, status: { not: 'voided' } },
          data: { status: 'voided', voidedAt: now, voidReason: reason, reversalJournalId },
        });
      }

      const view = bankTxnView(after);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'finance',
          action: 'void_bank_transaction',
          entityType: 'fin_bank_transaction',
          entityId: id,
          before: { status: before.status },
          after: { status: 'voided', voidReason: reason },
        }),
      );
      return view;
    });
  }
}
