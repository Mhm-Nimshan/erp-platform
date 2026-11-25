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
import { CreateJournalDto, JournalLineDto, ListJournalsDto, PostJournalDto, ReverseJournalDto, UpdateJournalDto } from './dto/journals.dto';
import { checkJournalBalance } from './finance.logic';
import { dec, isoDate, money, parseDate, Tx, ZERO } from './finance.shared';
import { FiscalService } from './fiscal.service';

export interface PostDirectLineInput {
  accountId: string;
  debit: Prisma.Decimal | string;
  credit: Prisma.Decimal | string;
  memo?: string | null;
  branchId?: string | null;
  departmentId?: string | null;
}

export interface PostDirectInput {
  companyId: string;
  entryDate: Date;
  description: string;
  lines: PostDirectLineInput[];
  sourceType?: string | null;
  sourceId?: string | null;
  reversesId?: string | null;
  actorUserId?: string | null;
  meta?: RequestMetadata;
}

type FullJournal = Prisma.JournalEntryGetPayload<{
  include: {
    period: true;
    lines: { include: { account: true } };
  };
}>;

export const journalView = (j: FullJournal) => {
  const lines = [...j.lines].sort((a, b) => a.lineNo - b.lineNo);
  let totalDebit = ZERO;
  let totalCredit = ZERO;
  for (const l of lines) {
    totalDebit = totalDebit.plus(l.debit);
    totalCredit = totalCredit.plus(l.credit);
  }
  return {
    id: j.id,
    entryNo: j.entryNo,
    entryDate: isoDate(j.entryDate),
    periodId: j.periodId,
    periodName: j.period.name,
    status: j.status,
    sourceType: j.sourceType,
    sourceId: j.sourceId,
    reversesId: j.reversesId,
    reversedById: j.reversedById,
    description: j.description,
    totalDebit: money(totalDebit),
    totalCredit: money(totalCredit),
    postedAt: j.postedAt ? j.postedAt.toISOString() : null,
    postedBy: j.postedBy,
    createdBy: j.createdBy,
    version: j.version,
    createdAt: j.createdAt.toISOString(),
    updatedAt: j.updatedAt.toISOString(),
    lines: lines.map((l) => ({
      id: l.id,
      lineNo: l.lineNo,
      accountId: l.accountId,
      accountCode: l.account.code,
      accountName: l.account.name,
      debit: money(l.debit),
      credit: money(l.credit),
      memo: l.memo,
      branchId: l.branchId,
      departmentId: l.departmentId,
    })),
  };
};

@Injectable()
export class JournalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequencesService,
    private readonly outbox: OutboxService,
    private readonly accounts: AccountsService,
    private readonly fiscal: FiscalService,
  ) {}

  async list(ctx: RequestContext, q: ListJournalsDto) {
    const where: Prisma.JournalEntryWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.periodId ? { periodId: q.periodId } : {}),
      ...(q.sourceType ? { sourceType: q.sourceType } : {}),
      ...(q.from || q.to
        ? {
            entryDate: {
              ...(q.from ? { gte: parseDate(q.from, 'from') } : {}),
              ...(q.to ? { lte: parseDate(q.to, 'to') } : {}),
            },
          }
        : {}),
      ...(q.accountId ? { lines: { some: { accountId: q.accountId } } } : {}),
      ...(q.q
        ? {
            OR: [
              { entryNo: { contains: q.q, mode: 'insensitive' } },
              { description: { contains: q.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['entryDate', 'entryNo', 'status', 'createdAt'], '-entryDate,-createdAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [items, total] = await Promise.all([
        tx.journalEntry.findMany({
          where,
          orderBy,
          include: { period: true, lines: { include: { account: true } } },
          ...pageArgs(q),
        }),
        tx.journalEntry.count({ where }),
      ]);
      return toPage(items.map(journalView), total, q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.journalEntry.findFirst({
        where: { id, companyId: ctx.companyId },
        include: { period: true, lines: { include: { account: true } } },
      });
      if (!row) throw notFound('Journal entry');
      return journalView(row);
    });
  }

  private async validateLinesInTx(tx: Tx, companyId: string, lines: readonly PostDirectLineInput[]) {
    for (const line of lines) {
      const d = dec(line.debit);
      const c = dec(line.credit);
      if (d.isNegative() || c.isNegative() || !((d.gt(ZERO) && c.eq(ZERO)) || (c.gt(ZERO) && d.eq(ZERO)))) {
        throw new BusinessRuleException('INVALID_JOURNAL_LINE', 'Each journal line must have either a positive debit or a positive credit, never both or zero', 422);
      }
      await this.accounts.assertPostableAccountInTx(tx, companyId, line.accountId);
      if (line.branchId) {
        const b = await tx.branch.findFirst({ where: { id: line.branchId, companyId }, select: { id: true } });
        if (!b) throw new BusinessRuleException('BRANCH_NOT_FOUND', 'Branch not found', 422);
      }
      if (line.departmentId) {
        const dept = await tx.department.findFirst({ where: { id: line.departmentId, companyId }, select: { id: true } });
        if (!dept) throw new BusinessRuleException('DEPARTMENT_NOT_FOUND', 'Department not found', 422);
      }
    }
  }

  async createDraft(ctx: RequestContext, meta: RequestMetadata, dto: CreateJournalDto) {
    const entryDate = parseDate(dto.entryDate, 'entryDate');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const period = await this.fiscal.findPeriodForDateInTx(tx, ctx.companyId, entryDate);
      await this.validateLinesInTx(tx, ctx.companyId, dto.lines);

      const entry = await tx.journalEntry.create({
        data: {
          companyId: ctx.companyId,
          entryDate,
          periodId: period.id,
          status: 'draft',
          description: dto.description.trim(),
          createdBy: ctx.userId,
        },
      });
      await this.insertLinesInTx(tx, ctx.companyId, entry.id, dto.lines);

      const full = await tx.journalEntry.findUniqueOrThrow({
        where: { id: entry.id },
        include: { period: true, lines: { include: { account: true } } },
      });
      const view = journalView(full);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, { module: 'finance', action: 'create_journal', entityType: 'journal_entry', entityId: entry.id, after: view }),
      );
      return view;
    });
  }

  async updateDraft(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateJournalDto) {
    const nextDate = dto.entryDate ? parseDate(dto.entryDate, 'entryDate') : undefined;
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.journalEntry.findFirst({
        where: { id, companyId: ctx.companyId },
        include: { period: true, lines: { include: { account: true } } },
      });
      if (!before) throw notFound('Journal entry');
      if (before.status !== 'draft') {
        throw new BusinessRuleException('JOURNAL_IMMUTABLE', 'Posted or reversed journal entries cannot be edited', 409);
      }
      if (before.version !== dto.version) throw versionMismatch();

      let nextPeriodId = before.periodId;
      if (nextDate) {
        const p = await this.fiscal.findPeriodForDateInTx(tx, ctx.companyId, nextDate);
        nextPeriodId = p.id;
      }

      if (dto.lines) {
        await this.validateLinesInTx(tx, ctx.companyId, dto.lines);
      }

      const res = await tx.journalEntry.updateMany({
        where: { id, version: dto.version, status: 'draft' },
        data: {
          ...(nextDate ? { entryDate: nextDate, periodId: nextPeriodId } : {}),
          ...(dto.description !== undefined ? { description: dto.description.trim() } : {}),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      if (dto.lines) {
        await tx.journalLine.deleteMany({ where: { entryId: id } });
        await this.insertLinesInTx(tx, ctx.companyId, id, dto.lines);
      }

      const after = await tx.journalEntry.findUniqueOrThrow({
        where: { id },
        include: { period: true, lines: { include: { account: true } } },
      });
      const view = journalView(after);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'finance',
          action: 'update_journal',
          entityType: 'journal_entry',
          entityId: id,
          before: journalView(before),
          after: view,
        }),
      );
      return view;
    });
  }

  async deleteDraft(ctx: RequestContext, meta: RequestMetadata, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.journalEntry.findFirst({
        where: { id, companyId: ctx.companyId },
        include: { period: true, lines: { include: { account: true } } },
      });
      if (!before) throw notFound('Journal entry');
      if (before.status !== 'draft') {
        throw new BusinessRuleException('JOURNAL_IMMUTABLE', 'Posted or reversed journal entries cannot be deleted', 409);
      }
      await tx.journalLine.deleteMany({ where: { entryId: id } });
      await tx.journalEntry.delete({ where: { id } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'finance',
          action: 'delete_journal',
          entityType: 'journal_entry',
          entityId: id,
          before: journalView(before),
        }),
      );
      return { id, deleted: true };
    });
  }

  async post(ctx: RequestContext, meta: RequestMetadata, id: string, dto: PostJournalDto = {}) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM journal_entries WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      if (locked.length === 0) throw notFound('Journal entry');

      const entry = await tx.journalEntry.findUniqueOrThrow({
        where: { id },
        include: { period: true, lines: { include: { account: true } } },
      });
      if (entry.status !== 'draft') {
        throw new BusinessRuleException('JOURNAL_ALREADY_POSTED', 'Only draft journal entries can be posted', 409);
      }
      if (dto.version !== undefined && entry.version !== dto.version) throw versionMismatch();

      // Re-verify period is open and accounts are active & postable
      await this.fiscal.findPeriodForDateInTx(tx, ctx.companyId, entry.entryDate, { requireOpen: true });
      for (const l of entry.lines) {
        await this.accounts.assertPostableAccountInTx(tx, ctx.companyId, l.accountId);
      }

      const bal = checkJournalBalance(entry.lines);
      if (!bal.isBalanced) {
        throw new BusinessRuleException(
          'JOURNAL_UNBALANCED',
          `Journal entry is not balanced (debits ${money(bal.totalDebit)} vs credits ${money(bal.totalCredit)})`,
          422,
        );
      }

      const issued = await this.sequences.next(tx, ctx.companyId, 'journal', entry.entryDate);
      const postedAt = new Date();
      const updated = await tx.journalEntry.update({
        where: { id },
        data: {
          status: 'posted',
          entryNo: issued.formatted,
          postedAt,
          postedBy: ctx.userId,
          version: { increment: 1 },
        },
        include: { period: true, lines: { include: { account: true } } },
      });

      const view = journalView(updated);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'finance',
          action: 'post_journal',
          entityType: 'journal_entry',
          entityId: id,
          before: { status: 'draft', entryNo: null },
          after: { status: 'posted', entryNo: issued.formatted, totalDebit: view.totalDebit, totalCredit: view.totalCredit },
        }),
      );
      await this.outbox.publishInTx(tx, {
        companyId: ctx.companyId,
        type: 'journal.posted',
        payload: {
          journalEntryId: updated.id,
          entryNo: updated.entryNo,
          entryDate: isoDate(updated.entryDate),
          totalDebit: view.totalDebit,
          sourceType: updated.sourceType,
          sourceId: updated.sourceId,
        },
      });
      return view;
    });
  }

  async reverse(ctx: RequestContext, meta: RequestMetadata, id: string, dto: ReverseJournalDto = {}) {
    const reversalDate = dto.reversalDate ? parseDate(dto.reversalDate, 'reversalDate') : undefined;
    return this.prisma.withTenant(toTenant(ctx), (tx) =>
      this.reverseInTx(tx, ctx.companyId, id, {
        reversalDate,
        description: dto.description,
        actorUserId: ctx.userId,
        meta,
      }),
    );
  }

  // ---------------------------------------------------------------- exported in-tx API for other modules

  /**
   * Atomically creates and posts a balanced journal entry inside the caller's tenant transaction.
   * Respects the database `journal_lines_guard` trigger by inserting lines while status = 'draft'
   * and transitioning to 'posted' before commit.
   */
  async postDirect(tx: Tx, input: PostDirectInput) {
    if ((input.sourceType && !input.sourceId) || (!input.sourceType && input.sourceId)) {
      throw new BusinessRuleException('INVALID_SOURCE', 'sourceType and sourceId must both be set or both omitted', 422);
    }

    // Idempotency: if a non-reversal journal already exists for (companyId, sourceType, sourceId), return it.
    if (input.sourceType && input.sourceId && !input.reversesId) {
      const existing = await tx.journalEntry.findFirst({
        where: {
          companyId: input.companyId,
          sourceType: input.sourceType,
          sourceId: input.sourceId,
          reversesId: null,
        },
        include: { period: true, lines: { include: { account: true } } },
      });
      if (existing) return journalView(existing);
    }

    const period = await this.fiscal.findPeriodForDateInTx(tx, input.companyId, input.entryDate, { requireOpen: true });
    await this.validateLinesInTx(tx, input.companyId, input.lines);

    const bal = checkJournalBalance(input.lines);
    if (!bal.isBalanced) {
      throw new BusinessRuleException(
        'JOURNAL_UNBALANCED',
        `Journal entry is not balanced (debits ${money(bal.totalDebit)} vs credits ${money(bal.totalCredit)})`,
        422,
      );
    }

    // 1. Insert draft header (required by DB trigger journal_lines_guard before inserting lines)
    const draft = await tx.journalEntry.create({
      data: {
        companyId: input.companyId,
        entryDate: input.entryDate,
        periodId: period.id,
        status: 'draft',
        sourceType: input.reversesId ? null : (input.sourceType ?? null),
        sourceId: input.reversesId ? null : (input.sourceId ?? null),
        reversesId: input.reversesId ?? null,
        description: input.description.trim(),
        createdBy: input.actorUserId ?? null,
      },
    });

    // 2. Insert lines while entry is draft
    await this.insertLinesInTx(tx, input.companyId, draft.id, input.lines);

    // 3. Allocate sequence number & post
    const issued = await this.sequences.next(tx, input.companyId, 'journal', input.entryDate);
    const posted = await tx.journalEntry.update({
      where: { id: draft.id },
      data: {
        status: 'posted',
        entryNo: issued.formatted,
        postedAt: new Date(),
        postedBy: input.actorUserId ?? null,
        version: { increment: 1 },
      },
      include: { period: true, lines: { include: { account: true } } },
    });

    const view = journalView(posted);
    await this.audit.recordInTx(tx, {
      companyId: input.companyId,
      userId: input.actorUserId ?? null,
      module: 'finance',
      action: input.reversesId ? 'reverse_journal' : 'post_journal',
      entityType: 'journal_entry',
      entityId: posted.id,
      after: {
        entryNo: posted.entryNo,
        entryDate: view.entryDate,
        sourceType: posted.sourceType,
        sourceId: posted.sourceId,
        reversesId: posted.reversesId,
        totalDebit: view.totalDebit,
        totalCredit: view.totalCredit,
      },
      ip: input.meta?.ip,
      correlationId: input.meta?.correlationId,
    });

    await this.outbox.publishInTx(tx, {
      companyId: input.companyId,
      type: input.reversesId ? 'journal.reversed' : 'journal.posted',
      payload: {
        journalEntryId: posted.id,
        entryNo: posted.entryNo,
        entryDate: view.entryDate,
        reversesId: posted.reversesId,
        totalDebit: view.totalDebit,
        sourceType: posted.sourceType,
        sourceId: posted.sourceId,
      },
    });

    return view;
  }

  /**
   * Reverses a posted journal entry inside the caller's tenant transaction.
   * Locks the original entry row to prevent double-reversal races.
   */
  async reverseInTx(
    tx: Tx,
    companyId: string,
    originalId: string,
    opts: { reversalDate?: Date; description?: string; actorUserId?: string | null; meta?: RequestMetadata } = {},
  ) {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM journal_entries WHERE id = ${originalId}::uuid AND company_id = ${companyId}::uuid FOR UPDATE`;
    if (locked.length === 0) throw notFound('Journal entry');

    const original = await tx.journalEntry.findUniqueOrThrow({
      where: { id: originalId },
      include: { period: true, lines: { include: { account: true } } },
    });

    if (original.status === 'reversed' || original.reversedById) {
      throw new BusinessRuleException('ALREADY_REVERSED', `Journal entry ${original.entryNo} has already been reversed`, 409);
    }
    if (original.status !== 'posted') {
      throw new BusinessRuleException('INVALID_STATE', 'Only posted journal entries can be reversed', 422);
    }

    const revDate = opts.reversalDate ?? original.entryDate;
    const revLines: PostDirectLineInput[] = [...original.lines]
      .sort((a, b) => a.lineNo - b.lineNo)
      .map((l) => ({
        accountId: l.accountId,
        debit: l.credit,
        credit: l.debit,
        memo: l.memo ? `Reversal: ${l.memo}` : `Reversal of ${original.entryNo}`,
        branchId: l.branchId,
        departmentId: l.departmentId,
      }));

    const reversal = await this.postDirect(tx, {
      companyId,
      entryDate: revDate,
      description: opts.description?.trim() || `Reversal of ${original.entryNo}: ${original.description}`,
      lines: revLines,
      reversesId: original.id,
      actorUserId: opts.actorUserId,
      meta: opts.meta,
    });

    // Update ONLY status, reversedById, version (enforced by DB trigger journal_entries_guard)
    await tx.journalEntry.update({
      where: { id: original.id },
      data: {
        status: 'reversed',
        reversedById: reversal.id,
        version: { increment: 1 },
      },
    });

    return reversal;
  }

  private async insertLinesInTx(tx: Tx, companyId: string, entryId: string, lines: readonly (JournalLineDto | PostDirectLineInput)[]) {
    await tx.journalLine.createMany({
      data: lines.map((l, idx) => ({
        companyId,
        entryId,
        lineNo: idx + 1,
        accountId: l.accountId,
        debit: dec(l.debit),
        credit: dec(l.credit),
        memo: l.memo?.trim() || null,
        branchId: l.branchId ?? null,
        departmentId: l.departmentId ?? null,
      })),
    });
  }
}
