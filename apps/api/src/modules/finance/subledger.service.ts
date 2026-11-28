import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { OutboxService } from '../outbox/outbox.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { SequencesService } from '../sequences/sequences.service';
import { AccountsService } from './accounts.service';
import {
  CreateAllocationDto, CreatePaymentDto, CreateSubledgerDocDto, ListAllocationsDto, ListPaymentsDto, ListSubledgerDocsDto, UpdatePaymentDto, VoidDocDto,
} from './dto/subledger.dto';
import { calculateTaxAmount } from './finance.logic';
import { dec, invalid, isoDate, money, parseDate, Tx, ZERO } from './finance.shared';
import { JournalsService, PostDirectLineInput } from './journals.service';
import { TaxBankService } from './tax-bank.service';

const subledgerDocView = (d: Prisma.FinSubledgerDocGetPayload<object>) => ({
  id: d.id,
  ledger: d.ledger,
  kind: d.kind,
  docNo: d.docNo,
  partyId: d.partyId,
  partyName: d.partyName,
  docDate: isoDate(d.docDate),
  dueDate: isoDate(d.dueDate),
  amount: money(d.amount),
  allocated: money(d.allocated),
  openAmount: money(d.amount.minus(d.allocated)),
  status: d.status,
  reference: d.reference,
  description: d.description,
  sourceType: d.sourceType,
  sourceId: d.sourceId,
  journalEntryId: d.journalEntryId,
  voidedAt: d.voidedAt ? d.voidedAt.toISOString() : null,
  version: d.version,
  createdBy: d.createdBy,
  createdAt: d.createdAt.toISOString(),
  updatedAt: d.updatedAt.toISOString(),
});

const paymentView = (p: Prisma.FinPaymentGetPayload<object>) => ({
  id: p.id,
  direction: p.direction,
  paymentNo: p.paymentNo,
  partyId: p.partyId,
  partyName: p.partyName,
  paymentDate: isoDate(p.paymentDate),
  amount: money(p.amount),
  allocated: money(p.allocated),
  unallocated: money(p.amount.minus(p.allocated)),
  method: p.method,
  reference: p.reference,
  bankAccountId: p.bankAccountId,
  bankName: p.bankName,
  bankBranch: p.bankBranch,
  chequeNo: p.chequeNo,
  chequeDate: p.chequeDate ? isoDate(p.chequeDate) : null,
  chequeStatus: p.chequeStatus,
  cashAccountId: p.cashAccountId,
  status: p.status,
  sourceType: p.sourceType,
  sourceId: p.sourceId,
  journalEntryId: p.journalEntryId,
  voidedAt: p.voidedAt ? p.voidedAt.toISOString() : null,
  version: p.version,
  createdBy: p.createdBy,
  createdAt: p.createdAt.toISOString(),
  updatedAt: p.updatedAt.toISOString(),
});

const allocationView = (a: Prisma.FinAllocationGetPayload<object>) => ({
  id: a.id,
  paymentId: a.paymentId,
  fromDocId: a.fromDocId,
  toDocId: a.toDocId,
  amount: money(a.amount),
  allocatedAt: a.allocatedAt.toISOString(),
  allocatedBy: a.allocatedBy,
});

function docStatusFor(amount: Prisma.Decimal, allocated: Prisma.Decimal): 'open' | 'partial' | 'settled' {
  if (allocated.eq(ZERO)) return 'open';
  if (allocated.lt(amount)) return 'partial';
  return 'settled';
}

@Injectable()
export class SubledgerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequencesService,
    private readonly outbox: OutboxService,
    private readonly accounts: AccountsService,
    private readonly journals: JournalsService,
    private readonly taxBank: TaxBankService,
  ) {}

  // =========================================================================
  // AR / AP SUBLEDGER DOCUMENTS
  // =========================================================================

  async listDocs(ctx: RequestContext, q: ListSubledgerDocsDto) {
    const where: Prisma.FinSubledgerDocWhereInput = {
      ...(q.ledger ? { ledger: q.ledger } : {}),
      ...(q.kind ? { kind: q.kind } : {}),
      ...(q.partyId ? { partyId: q.partyId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.from || q.to
        ? {
            docDate: {
              ...(q.from ? { gte: parseDate(q.from, 'from') } : {}),
              ...(q.to ? { lte: parseDate(q.to, 'to') } : {}),
            },
          }
        : {}),
      ...(q.q
        ? { OR: [{ docNo: { contains: q.q, mode: 'insensitive' } }, { partyName: { contains: q.q, mode: 'insensitive' } }] }
        : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['docDate', 'dueDate', 'docNo', 'amount', 'status', 'createdAt'], '-docDate,-createdAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [items, total] = await Promise.all([
        tx.finSubledgerDoc.findMany({ where, orderBy, ...pageArgs(q) }),
        tx.finSubledgerDoc.count({ where }),
      ]);
      return toPage(items.map(subledgerDocView), total, q);
    });
  }

  async getDoc(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.finSubledgerDoc.findFirst({
        where: { id, companyId: ctx.companyId },
        include: { receivedAllocs: true, givenAllocs: true },
      });
      if (!row) throw notFound('Subledger document');
      return {
        ...subledgerDocView(row),
        receivedAllocations: row.receivedAllocs.map(allocationView),
        givenAllocations: row.givenAllocs.map(allocationView),
      };
    });
  }

  async createDoc(ctx: RequestContext, meta: RequestMetadata, dto: CreateSubledgerDocDto) {
    const validKind =
      (dto.ledger === 'ar' && (dto.kind === 'invoice' || dto.kind === 'credit_note')) ||
      (dto.ledger === 'ap' && (dto.kind === 'bill' || dto.kind === 'debit_note'));
    if (!validKind) {
      throw new BusinessRuleException('INVALID_DOC_KIND', `Kind "${dto.kind}" is not valid for ledger "${dto.ledger}"`, 422);
    }

    const docDate = parseDate(dto.docDate, 'docDate');
    const dueDate = parseDate(dto.dueDate, 'dueDate');
    if (dueDate < docDate) throw invalid('dueDate', 'must be on or after docDate');

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await this.accounts.assertPostableAccountInTx(tx, ctx.companyId, dto.controlAccountId);

      // Control side: AR invoice & AP debit_note DEBIT control; AR credit_note & AP bill CREDIT control.
      const controlIsDebit = (dto.ledger === 'ar' && dto.kind === 'invoice') || (dto.ledger === 'ap' && dto.kind === 'debit_note');

      const counterLines: PostDirectLineInput[] = [];
      let totalGross = ZERO;

      for (const [idx, line] of dto.lines.entries()) {
        const rawAmt = dec(line.amount);
        if (rawAmt.lte(ZERO)) throw invalid(`lines[${idx}].amount`, 'must be greater than zero');
        await this.accounts.assertPostableAccountInTx(tx, ctx.companyId, line.accountId);

        let netAmt = rawAmt;
        let taxAmt = ZERO;
        let taxAccountId: string | null = null;

        if (line.taxCode) {
          const tc = await this.taxBank.resolveTaxCodeInTx(tx, ctx.companyId, line.taxCode, docDate);
          const calc = calculateTaxAmount(rawAmt, tc.rate, tc.isInclusive);
          netAmt = calc.net;
          taxAmt = calc.tax;
          totalGross = totalGross.plus(calc.gross);
          if (taxAmt.gt(ZERO)) {
            taxAccountId = dto.ledger === 'ar' ? tc.outputAccountId : tc.inputAccountId;
            if (!taxAccountId) {
              throw new BusinessRuleException(
                'TAX_ACCOUNT_NOT_CONFIGURED',
                `Tax code ${tc.code} has no ${dto.ledger === 'ar' ? 'output' : 'input'} GL account configured`,
                422,
              );
            }
          }
        } else {
          totalGross = totalGross.plus(rawAmt);
        }

        counterLines.push({
          accountId: line.accountId,
          debit: controlIsDebit ? ZERO : netAmt,
          credit: controlIsDebit ? netAmt : ZERO,
          memo: line.memo ?? null,
          branchId: line.branchId ?? null,
          departmentId: line.departmentId ?? null,
        });

        if (taxAmt.gt(ZERO) && taxAccountId) {
          counterLines.push({
            accountId: taxAccountId,
            debit: controlIsDebit ? ZERO : taxAmt,
            credit: controlIsDebit ? taxAmt : ZERO,
            memo: `Tax (${line.taxCode!.toUpperCase()})`,
            branchId: line.branchId ?? null,
            departmentId: line.departmentId ?? null,
          });
        }
      }

      if (totalGross.lte(ZERO)) {
        throw new BusinessRuleException('INVALID_AMOUNT', 'Document total must be greater than zero', 422);
      }

      const seqKey = dto.kind === 'credit_note' || dto.kind === 'debit_note' ? 'credit_note' : 'invoice';
      const docNo = dto.docNo?.trim() || (await this.sequences.next(tx, ctx.companyId, seqKey, docDate)).formatted;

      const dup = await tx.finSubledgerDoc.findFirst({
        where: { companyId: ctx.companyId, ledger: dto.ledger, partyId: dto.partyId, docNo },
        select: { id: true },
      });
      if (dup) throw new BusinessRuleException('DUPLICATE_DOC_NO', `Document ${docNo} already exists for this party`, 409);

      const journalLines: PostDirectLineInput[] = [
        {
          accountId: dto.controlAccountId,
          debit: controlIsDebit ? totalGross : ZERO,
          credit: controlIsDebit ? ZERO : totalGross,
          memo: `${dto.ledger.toUpperCase()} ${dto.kind} ${docNo} - ${dto.partyName.trim()}`,
        },
        ...counterLines,
      ];

      const journal = await this.journals.postDirect(tx, {
        companyId: ctx.companyId,
        entryDate: docDate,
        description: dto.description?.trim() || `${dto.ledger.toUpperCase()} ${dto.kind} ${docNo} (${dto.partyName.trim()})`,
        lines: journalLines,
        actorUserId: ctx.userId,
        meta,
      });

      const doc = await tx.finSubledgerDoc.create({
        data: {
          companyId: ctx.companyId,
          ledger: dto.ledger,
          kind: dto.kind,
          docNo,
          partyId: dto.partyId,
          partyName: dto.partyName.trim(),
          docDate,
          dueDate,
          amount: totalGross,
          allocated: ZERO,
          status: 'open',
          reference: dto.reference?.trim() ?? null,
          description: dto.description?.trim() ?? null,
          journalEntryId: journal.id,
          createdBy: ctx.userId,
        },
      });

      const view = subledgerDocView(doc);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, { module: 'finance', action: 'create_subledger_doc', entityType: 'fin_subledger_doc', entityId: doc.id, after: view }),
      );
      await this.outbox.publishInTx(tx, {
        companyId: ctx.companyId,
        type: 'fin.subledger_doc.issued',
        payload: { docId: doc.id, docNo: doc.docNo, ledger: doc.ledger, kind: doc.kind, partyId: doc.partyId, amount: view.amount },
      });
      return view;
    });
  }

  async voidDoc(ctx: RequestContext, meta: RequestMetadata, id: string, dto: VoidDocDto) {
    const revDate = dto.reversalDate ? parseDate(dto.reversalDate, 'reversalDate') : undefined;
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM fin_subledger_docs WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      if (locked.length === 0) throw notFound('Subledger document');

      const doc = await tx.finSubledgerDoc.findUniqueOrThrow({ where: { id } });
      if (doc.version !== dto.version) throw versionMismatch();
      if (doc.status === 'void') throw new BusinessRuleException('ALREADY_VOID', 'Subledger document is already void', 409);
      if (doc.allocated.gt(ZERO)) {
        throw new BusinessRuleException('DOC_HAS_ALLOCATIONS', 'Cannot void a document that already has allocations applied', 422);
      }

      await this.journals.reverseInTx(tx, ctx.companyId, doc.journalEntryId, {
        reversalDate: revDate,
        description: dto.reason ? `Void ${doc.docNo}: ${dto.reason}` : `Void ${doc.docNo}`,
        actorUserId: ctx.userId,
        meta,
      });

      const after = await tx.finSubledgerDoc.update({
        where: { id },
        data: { status: 'void', voidedAt: new Date(), version: { increment: 1 } },
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'finance',
          action: 'void_subledger_doc',
          entityType: 'fin_subledger_doc',
          entityId: id,
          before: subledgerDocView(doc),
          after: subledgerDocView(after),
        }),
      );
      return subledgerDocView(after);
    });
  }

  // =========================================================================
  // PAYMENTS (RECEIPTS & VOUCHERS)
  // =========================================================================

  private async resolvePaymentInstrument(
    tx: Tx,
    companyId: string,
    input: {
      method: string;
      paymentDate: Date;
      bankAccountId: string | null;
      bankName: string | null;
      bankBranch: string | null;
      chequeNo: string | null;
      chequeDate: Date | null;
      chequeStatus: string | null;
    },
  ) {
    let bankAccountId = input.bankAccountId;
    let bankName = input.bankName?.trim() || null;
    let bankBranch = input.bankBranch?.trim() || null;

    if (bankAccountId) {
      const ba = await tx.finBankAccount.findFirst({
        where: { id: bankAccountId, companyId },
        select: { id: true, bankName: true, branchName: true },
      });
      if (!ba) {
        throw new BusinessRuleException('BANK_ACCOUNT_NOT_FOUND', 'Selected bank account was not found', 422);
      }
      if (!bankName) bankName = ba.bankName;
      if (!bankBranch) bankBranch = ba.branchName ?? null;
    }

    if (input.method === 'cheque') {
      const chequeNo = input.chequeNo?.trim() || null;
      if (!chequeNo) throw invalid('chequeNo', 'chequeNo is required for cheque payments');
      if (!bankName) throw invalid('bankName', 'bankName or bankAccountId is required for cheque payments');
      const chequeDate = input.chequeDate ?? input.paymentDate;
      const chequeStatus = input.chequeStatus || 'pending';
      return { bankAccountId, bankName, bankBranch, chequeNo, chequeDate, chequeStatus };
    }

    return {
      bankAccountId: input.method === 'cash' ? null : bankAccountId,
      bankName: input.method === 'cash' ? null : bankName,
      bankBranch: input.method === 'cash' ? null : bankBranch,
      chequeNo: null,
      chequeDate: null,
      chequeStatus: null,
    };
  }

  async listPayments(ctx: RequestContext, q: ListPaymentsDto) {
    const where: Prisma.FinPaymentWhereInput = {
      ...(q.direction ? { direction: q.direction } : {}),
      ...(q.partyId ? { partyId: q.partyId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.chequeStatus ? { chequeStatus: q.chequeStatus } : {}),
      ...(q.from || q.to
        ? {
            paymentDate: {
              ...(q.from ? { gte: parseDate(q.from, 'from') } : {}),
              ...(q.to ? { lte: parseDate(q.to, 'to') } : {}),
            },
          }
        : {}),
      ...(q.q
        ? {
            OR: [
              { paymentNo: { contains: q.q, mode: 'insensitive' } },
              { partyName: { contains: q.q, mode: 'insensitive' } },
              { chequeNo: { contains: q.q, mode: 'insensitive' } },
              { bankName: { contains: q.q, mode: 'insensitive' } },
              { reference: { contains: q.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['paymentDate', 'paymentNo', 'amount', 'status', 'createdAt'], '-paymentDate,-createdAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [items, total] = await Promise.all([
        tx.finPayment.findMany({ where, orderBy, ...pageArgs(q) }),
        tx.finPayment.count({ where }),
      ]);
      return toPage(items.map(paymentView), total, q);
    });
  }

  async getPayment(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.finPayment.findFirst({
        where: { id, companyId: ctx.companyId },
        include: { allocations: true },
      });
      if (!row) throw notFound('Payment');
      return {
        ...paymentView(row),
        allocations: row.allocations.map(allocationView),
      };
    });
  }

  async createPayment(ctx: RequestContext, meta: RequestMetadata, dto: CreatePaymentDto) {
    const paymentDate = parseDate(dto.paymentDate, 'paymentDate');
    const amount = dec(dto.amount);
    if (amount.lte(ZERO)) throw invalid('amount', 'must be greater than zero');
    const chequeDateRaw = dto.chequeDate ? parseDate(dto.chequeDate, 'chequeDate') : null;

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await this.accounts.assertPostableAccountInTx(tx, ctx.companyId, dto.cashAccountId, { requireCash: true });
      await this.accounts.assertPostableAccountInTx(tx, ctx.companyId, dto.controlAccountId);

      const instrument = await this.resolvePaymentInstrument(tx, ctx.companyId, {
        method: dto.method.trim(),
        paymentDate,
        bankAccountId: dto.bankAccountId ?? null,
        bankName: dto.bankName ?? null,
        bankBranch: dto.bankBranch ?? null,
        chequeNo: dto.chequeNo ?? null,
        chequeDate: chequeDateRaw,
        chequeStatus: dto.chequeStatus ?? null,
      });

      const seqKey = dto.direction === 'receipt' ? 'payment_receipt' : 'payment_voucher';
      const paymentNo = (await this.sequences.next(tx, ctx.companyId, seqKey, paymentDate)).formatted;

      const isReceipt = dto.direction === 'receipt';
      const journal = await this.journals.postDirect(tx, {
        companyId: ctx.companyId,
        entryDate: paymentDate,
        description: `${isReceipt ? 'Receipt' : 'Payment'} ${paymentNo} - ${dto.partyName.trim()}`,
        lines: [
          {
            accountId: dto.cashAccountId,
            debit: isReceipt ? amount : ZERO,
            credit: isReceipt ? ZERO : amount,
            memo: `${paymentNo} (${dto.method}${instrument.chequeNo ? ` #${instrument.chequeNo}` : ''})`,
          },
          {
            accountId: dto.controlAccountId,
            debit: isReceipt ? ZERO : amount,
            credit: isReceipt ? amount : ZERO,
            memo: `${paymentNo} - ${dto.partyName.trim()}`,
          },
        ],
        actorUserId: ctx.userId,
        meta,
      });

      const payment = await tx.finPayment.create({
        data: {
          companyId: ctx.companyId,
          direction: dto.direction,
          paymentNo,
          partyId: dto.partyId,
          partyName: dto.partyName.trim(),
          paymentDate,
          amount,
          allocated: ZERO,
          method: dto.method.trim(),
          reference: dto.reference?.trim() ?? null,
          bankAccountId: instrument.bankAccountId,
          bankName: instrument.bankName,
          bankBranch: instrument.bankBranch,
          chequeNo: instrument.chequeNo,
          chequeDate: instrument.chequeDate,
          chequeStatus: instrument.chequeStatus,
          cashAccountId: dto.cashAccountId,
          status: 'posted',
          journalEntryId: journal.id,
          createdBy: ctx.userId,
        },
      });

      const createdAllocs = [];
      if (dto.allocations && dto.allocations.length > 0) {
        for (const a of dto.allocations) {
          createdAllocs.push(
            await this.allocateInTx(tx, ctx, meta, { paymentId: payment.id, toDocId: a.toDocId, amount: a.amount }),
          );
        }
      }

      const fresh = await tx.finPayment.findUniqueOrThrow({ where: { id: payment.id } });
      const view = { ...paymentView(fresh), allocations: createdAllocs };
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, { module: 'finance', action: 'create_payment', entityType: 'fin_payment', entityId: payment.id, after: paymentView(fresh) }),
      );
      await this.outbox.publishInTx(tx, {
        companyId: ctx.companyId,
        type: 'fin.payment.posted',
        payload: { paymentId: payment.id, paymentNo, direction: dto.direction, partyId: dto.partyId, amount: money(amount) },
      });
      return view;
    });
  }

  async updatePayment(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdatePaymentDto) {
    const nextAmount = dto.amount !== undefined ? dec(dto.amount) : undefined;
    if (nextAmount !== undefined && nextAmount.lte(ZERO)) throw invalid('amount', 'must be greater than zero');
    const parsedPayDate = dto.paymentDate !== undefined ? parseDate(dto.paymentDate, 'paymentDate') : undefined;
    const parsedChequeDate =
      dto.chequeDate === undefined ? undefined : dto.chequeDate === null ? null : parseDate(dto.chequeDate, 'chequeDate');

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM fin_payments WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      if (locked.length === 0) throw notFound('Payment');

      const existing = await tx.finPayment.findUniqueOrThrow({ where: { id } });
      if (existing.version !== dto.version) throw versionMismatch();
      if (existing.status !== 'posted') {
        throw new BusinessRuleException('INVALID_STATE', `Only posted payments can be updated (current: ${existing.status})`, 409);
      }

      const finalAmount = nextAmount ?? existing.amount;
      const finalPaymentDate = parsedPayDate ?? existing.paymentDate;
      const finalMethod = dto.method ? dto.method.trim() : existing.method;

      const instrument = await this.resolvePaymentInstrument(tx, ctx.companyId, {
        method: finalMethod,
        paymentDate: finalPaymentDate,
        bankAccountId: dto.bankAccountId !== undefined ? dto.bankAccountId : existing.bankAccountId,
        bankName: dto.bankName !== undefined ? dto.bankName : existing.bankName,
        bankBranch: dto.bankBranch !== undefined ? dto.bankBranch : existing.bankBranch,
        chequeNo: dto.chequeNo !== undefined ? dto.chequeNo : existing.chequeNo,
        chequeDate: parsedChequeDate !== undefined ? parsedChequeDate : existing.chequeDate,
        chequeStatus: dto.chequeStatus !== undefined ? dto.chequeStatus : existing.chequeStatus,
      });

      const amountChanged = !finalAmount.eq(existing.amount);
      const dateChanged = finalPaymentDate.getTime() !== existing.paymentDate.getTime();
      let nextJournalEntryId = existing.journalEntryId;

      if (amountChanged || dateChanged) {
        if (existing.allocated.gt(ZERO) && amountChanged) {
          throw new BusinessRuleException(
            'PAYMENT_HAS_ALLOCATIONS',
            'Cannot change the amount of a payment that already has allocations applied',
            422,
          );
        }

        const origJournal = await tx.journalEntry.findFirstOrThrow({
          where: { id: existing.journalEntryId, companyId: ctx.companyId },
          include: { lines: true },
        });
        const counterLine = origJournal.lines.find((l) => l.accountId !== existing.cashAccountId);
        if (!counterLine) {
          throw new BusinessRuleException('JOURNAL_STRUCTURE_ERROR', 'Unable to resolve control account from original journal', 422);
        }

        await this.journals.reverseInTx(tx, ctx.companyId, existing.journalEntryId, {
          reversalDate: finalPaymentDate,
          description: `Adjust ${existing.paymentNo}`,
          actorUserId: ctx.userId,
          meta,
        });

        const isReceipt = existing.direction === 'receipt';
        const replacement = await this.journals.postDirect(tx, {
          companyId: ctx.companyId,
          entryDate: finalPaymentDate,
          description: `${isReceipt ? 'Receipt' : 'Payment'} ${existing.paymentNo} (adjusted) - ${existing.partyName}`,
          lines: [
            {
              accountId: existing.cashAccountId,
              debit: isReceipt ? finalAmount : ZERO,
              credit: isReceipt ? ZERO : finalAmount,
              memo: `${existing.paymentNo} (${finalMethod}${instrument.chequeNo ? ` #${instrument.chequeNo}` : ''})`,
            },
            {
              accountId: counterLine.accountId,
              debit: isReceipt ? ZERO : finalAmount,
              credit: isReceipt ? finalAmount : ZERO,
              memo: `${existing.paymentNo} - ${existing.partyName}`,
            },
          ],
          actorUserId: ctx.userId,
          meta,
        });
        nextJournalEntryId = replacement.id;
      }

      const after = await tx.finPayment.update({
        where: { id: existing.id },
        data: {
          amount: finalAmount,
          paymentDate: finalPaymentDate,
          method: finalMethod,
          ...(dto.reference !== undefined ? { reference: dto.reference?.trim() || null } : {}),
          bankAccountId: instrument.bankAccountId,
          bankName: instrument.bankName,
          bankBranch: instrument.bankBranch,
          chequeNo: instrument.chequeNo,
          chequeDate: instrument.chequeDate,
          chequeStatus: instrument.chequeStatus,
          journalEntryId: nextJournalEntryId,
          version: { increment: 1 },
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'finance',
          action: 'update_payment',
          entityType: 'fin_payment',
          entityId: id,
          before: paymentView(existing),
          after: paymentView(after),
        }),
      );
      return paymentView(after);
    });
  }

  async voidPayment(ctx: RequestContext, meta: RequestMetadata, id: string, dto: VoidDocDto) {
    const revDate = dto.reversalDate ? parseDate(dto.reversalDate, 'reversalDate') : undefined;
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM fin_payments WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      if (locked.length === 0) throw notFound('Payment');

      const payment = await tx.finPayment.findUniqueOrThrow({ where: { id } });
      if (payment.version !== dto.version) throw versionMismatch();
      if (payment.status === 'void') throw new BusinessRuleException('ALREADY_VOID', 'Payment is already void', 409);
      if (payment.allocated.gt(ZERO)) {
        throw new BusinessRuleException('PAYMENT_HAS_ALLOCATIONS', 'Cannot void a payment that has allocations applied', 422);
      }

      await this.journals.reverseInTx(tx, ctx.companyId, payment.journalEntryId, {
        reversalDate: revDate,
        description: dto.reason ? `Void ${payment.paymentNo}: ${dto.reason}` : `Void ${payment.paymentNo}`,
        actorUserId: ctx.userId,
        meta,
      });

      const after = await tx.finPayment.update({
        where: { id },
        data: { status: 'void', voidedAt: new Date(), version: { increment: 1 } },
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'finance',
          action: 'void_payment',
          entityType: 'fin_payment',
          entityId: id,
          before: paymentView(payment),
          after: paymentView(after),
        }),
      );
      return paymentView(after);
    });
  }

  // =========================================================================
  // ALLOCATIONS (append-only, row-locked against over-allocation races)
  // =========================================================================

  async listAllocations(ctx: RequestContext, q: ListAllocationsDto) {
    const where: Prisma.FinAllocationWhereInput = {
      ...(q.paymentId ? { paymentId: q.paymentId } : {}),
      ...(q.fromDocId ? { fromDocId: q.fromDocId } : {}),
      ...(q.toDocId ? { toDocId: q.toDocId } : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['allocatedAt', 'amount'], '-allocatedAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [items, total] = await Promise.all([
        tx.finAllocation.findMany({ where, orderBy, ...pageArgs(q) }),
        tx.finAllocation.count({ where }),
      ]);
      return toPage(items.map(allocationView), total, q);
    });
  }

  async createAllocation(ctx: RequestContext, meta: RequestMetadata, dto: CreateAllocationDto) {
    return this.prisma.withTenant(toTenant(ctx), (tx) => this.allocateInTx(tx, ctx, meta, dto));
  }

  async allocateInTx(tx: Tx, ctx: RequestContext, meta: RequestMetadata, dto: CreateAllocationDto) {
    const hasPayment = Boolean(dto.paymentId);
    const hasFromDoc = Boolean(dto.fromDocId);
    if (hasPayment === hasFromDoc) {
      throw new BusinessRuleException('INVALID_ALLOCATION_SOURCE', 'Specify exactly one of paymentId or fromDocId', 422);
    }
    const allocAmount = dec(dto.amount);
    if (allocAmount.lte(ZERO)) throw invalid('amount', 'must be greater than zero');

    if (dto.paymentId) {
      // Lock payment and target doc FOR UPDATE to eliminate concurrent over-allocation races
      const pLock = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM fin_payments WHERE id = ${dto.paymentId}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      if (pLock.length === 0) throw notFound('Payment');

      const dLock = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM fin_subledger_docs WHERE id = ${dto.toDocId}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      if (dLock.length === 0) throw notFound('Subledger document');

      const [payment, target] = await Promise.all([
        tx.finPayment.findUniqueOrThrow({ where: { id: dto.paymentId } }),
        tx.finSubledgerDoc.findUniqueOrThrow({ where: { id: dto.toDocId } }),
      ]);

      if (payment.status !== 'posted') throw new BusinessRuleException('PAYMENT_VOID', 'Cannot allocate a void payment', 422);
      if (target.status === 'void') throw new BusinessRuleException('DOC_VOID', 'Cannot allocate to a void document', 422);

      const expectedLedger = payment.direction === 'receipt' ? 'ar' : 'ap';
      const expectedKind = payment.direction === 'receipt' ? 'invoice' : 'bill';
      if (target.ledger !== expectedLedger || target.kind !== expectedKind) {
        throw new BusinessRuleException('LEDGER_MISMATCH', `A ${payment.direction} can only be allocated to an ${expectedLedger.toUpperCase()} ${expectedKind}`, 422);
      }
      if (payment.partyId !== target.partyId) {
        throw new BusinessRuleException('PARTY_MISMATCH', 'Payment and document must belong to the same counterparty', 422);
      }

      const payRemaining = payment.amount.minus(payment.allocated);
      if (allocAmount.gt(payRemaining)) {
        throw new BusinessRuleException(
          'OVER_ALLOCATION',
          `Allocation (${money(allocAmount)}) exceeds unallocated payment balance (${money(payRemaining)})`,
          422,
        );
      }
      const docRemaining = target.amount.minus(target.allocated);
      if (allocAmount.gt(docRemaining)) {
        throw new BusinessRuleException(
          'OVER_ALLOCATION',
          `Allocation (${money(allocAmount)}) exceeds open document balance (${money(docRemaining)})`,
          422,
        );
      }

      const alloc = await tx.finAllocation.create({
        data: {
          companyId: ctx.companyId,
          paymentId: payment.id,
          toDocId: target.id,
          amount: allocAmount,
          allocatedBy: ctx.userId,
        },
      });

      const nextPayAlloc = payment.allocated.plus(allocAmount);
      const nextDocAlloc = target.allocated.plus(allocAmount);

      await tx.finPayment.update({
        where: { id: payment.id },
        data: { allocated: nextPayAlloc, version: { increment: 1 } },
      });
      await tx.finSubledgerDoc.update({
        where: { id: target.id },
        data: { allocated: nextDocAlloc, status: docStatusFor(target.amount, nextDocAlloc), version: { increment: 1 } },
      });

      const view = allocationView(alloc);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, { module: 'finance', action: 'allocate_payment', entityType: 'fin_allocation', entityId: alloc.id, after: view }),
      );
      return view;
    }

    // Credit note (AR) or Debit note (AP) applied to invoice/bill
    const fromDocId = dto.fromDocId!;
    if (fromDocId === dto.toDocId) {
      throw new BusinessRuleException('INVALID_ALLOCATION', 'A document cannot be allocated to itself', 422);
    }

    // Lock both doc rows in deterministic UUID order to prevent deadlocks
    const [firstId, secondId] = fromDocId < dto.toDocId ? [fromDocId, dto.toDocId] : [dto.toDocId, fromDocId];
    const locks = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM fin_subledger_docs
      WHERE id IN (${firstId}::uuid, ${secondId}::uuid) AND company_id = ${ctx.companyId}::uuid
      ORDER BY id
      FOR UPDATE`;
    if (locks.length < 2) throw notFound('Subledger document');

    const [fromDoc, toDoc] = await Promise.all([
      tx.finSubledgerDoc.findUniqueOrThrow({ where: { id: fromDocId } }),
      tx.finSubledgerDoc.findUniqueOrThrow({ where: { id: dto.toDocId } }),
    ]);

    if (fromDoc.status === 'void' || toDoc.status === 'void') {
      throw new BusinessRuleException('DOC_VOID', 'Cannot allocate void documents', 422);
    }
    const validPair =
      (fromDoc.ledger === 'ar' && fromDoc.kind === 'credit_note' && toDoc.ledger === 'ar' && toDoc.kind === 'invoice') ||
      (fromDoc.ledger === 'ap' && fromDoc.kind === 'debit_note' && toDoc.ledger === 'ap' && toDoc.kind === 'bill');
    if (!validPair) {
      throw new BusinessRuleException('LEDGER_MISMATCH', 'Credit notes apply to AR invoices and debit notes apply to AP bills', 422);
    }
    if (fromDoc.partyId !== toDoc.partyId) {
      throw new BusinessRuleException('PARTY_MISMATCH', 'Source note and target document must belong to the same counterparty', 422);
    }

    const fromRemaining = fromDoc.amount.minus(fromDoc.allocated);
    const toRemaining = toDoc.amount.minus(toDoc.allocated);
    if (allocAmount.gt(fromRemaining) || allocAmount.gt(toRemaining)) {
      throw new BusinessRuleException(
        'OVER_ALLOCATION',
        `Allocation (${money(allocAmount)}) exceeds available balance (note: ${money(fromRemaining)}, target: ${money(toRemaining)})`,
        422,
      );
    }

    const alloc = await tx.finAllocation.create({
      data: {
        companyId: ctx.companyId,
        fromDocId: fromDoc.id,
        toDocId: toDoc.id,
        amount: allocAmount,
        allocatedBy: ctx.userId,
      },
    });

    const nextFromAlloc = fromDoc.allocated.plus(allocAmount);
    const nextToAlloc = toDoc.allocated.plus(allocAmount);

    await tx.finSubledgerDoc.update({
      where: { id: fromDoc.id },
      data: { allocated: nextFromAlloc, status: docStatusFor(fromDoc.amount, nextFromAlloc), version: { increment: 1 } },
    });
    await tx.finSubledgerDoc.update({
      where: { id: toDoc.id },
      data: { allocated: nextToAlloc, status: docStatusFor(toDoc.amount, nextToAlloc), version: { increment: 1 } },
    });

    const view = allocationView(alloc);
    await this.audit.recordInTx(
      tx,
      auditEntry(ctx, meta, { module: 'finance', action: 'allocate_note', entityType: 'fin_allocation', entityId: alloc.id, after: view }),
    );
    return view;
  }
}
