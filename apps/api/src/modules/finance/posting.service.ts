import { Injectable, Logger } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { OutboxEventRecord } from '../outbox/outbox.service';
import { notFound } from '../rbac/guards';
import { AccountsService } from './accounts.service';
import { CreatePostingRuleDto, ListPostingFailuresDto, ListPostingRulesDto, PostingRuleMappingDto } from './dto/posting.dto';
import { companyToday, dec, getByPath, parseIsoDate, renderTemplate, Tx, UUID_RE, ZERO } from './finance.shared';
import { JournalsService, PostDirectLineInput } from './journals.service';

export const FINANCE_POSTED_EVENT_TYPES = [
  'payroll.approved',
  'invoice.issued',
  'payment.received',
  'pos.sale.completed',
  'grn.posted',
  'supplier_invoice.approved',
  // Stock moving between branches (stock and manufacturing transfers); see inventory/branch-transfer.events.ts
  'branch_transfer.dispatched',
  'branch_transfer.received',
] as const;

const ruleView = (r: Prisma.PostingRuleGetPayload<object>) => ({
  id: r.id,
  eventType: r.eventType,
  version: r.version,
  name: r.name,
  mapping: r.mapping,
  isActive: r.isActive,
  createdBy: r.createdBy,
  createdAt: r.createdAt.toISOString(),
  deactivatedAt: r.deactivatedAt ? r.deactivatedAt.toISOString() : null,
});

const failureView = (f: Prisma.PostingFailureGetPayload<object>) => ({
  id: f.id,
  eventId: f.eventId,
  eventType: f.eventType,
  payload: f.payload,
  errorCode: f.errorCode,
  errorMessage: f.errorMessage,
  status: f.status,
  attempts: f.attempts,
  lastAttemptAt: f.lastAttemptAt.toISOString(),
  resolvedAt: f.resolvedAt ? f.resolvedAt.toISOString() : null,
  journalEntryId: f.journalEntryId,
  createdAt: f.createdAt.toISOString(),
});

@Injectable()
export class PostingService {
  private readonly logger = new Logger(PostingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly accounts: AccountsService,
    private readonly journals: JournalsService,
  ) {}

  // ---------------------------------------------------------------- posting rules CRUD (versioned)

  async listRules(ctx: RequestContext, q: ListPostingRulesDto) {
    const where: Prisma.PostingRuleWhereInput = {
      ...(q.eventType ? { eventType: q.eventType } : {}),
      ...(q.activeOnly ? { isActive: true } : {}),
      ...(q.q
        ? { OR: [{ eventType: { contains: q.q } }, { name: { contains: q.q } }] }
        : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['eventType', 'version', 'name', 'createdAt'], 'eventType,-version');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [items, total] = await Promise.all([
        tx.postingRule.findMany({ where, orderBy, ...pageArgs(q) }),
        tx.postingRule.count({ where }),
      ]);
      return toPage(items.map(ruleView), total, q);
    });
  }

  async getRule(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.postingRule.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!row) throw notFound('Posting rule');
      return ruleView(row);
    });
  }

  async createRule(ctx: RequestContext, meta: RequestMetadata, dto: CreatePostingRuleDto) {
    const eventType = dto.eventType.trim();
    const mapping = dto.mapping;
    for (const line of mapping.lines) {
      if (!line.accountId && !line.accountCode && !line.accountField) {
        throw new BusinessRuleException('INVALID_POSTING_RULE', 'Each mapping line must specify accountId, accountCode, or accountField', 422);
      }
    }

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      // Validate static account references exist & are postable
      for (const line of mapping.lines) {
        if (line.accountId) {
          await this.accounts.assertPostableAccountInTx(tx, ctx.companyId, line.accountId);
        } else if (line.accountCode) {
          const acc = await this.accounts.findByCodeInTx(tx, ctx.companyId, line.accountCode);
          if (!acc) throw new BusinessRuleException('ACCOUNT_NOT_FOUND', `GL account code ${line.accountCode} not found`, 422);
          await this.accounts.assertPostableAccountInTx(tx, ctx.companyId, acc.id);
        }
      }

      const latest = await tx.postingRule.findFirst({
        where: { companyId: ctx.companyId, eventType },
        orderBy: { version: 'desc' },
        select: { version: true },
      });
      const nextVersion = (latest?.version ?? 0) + 1;
      const activate = dto.activate ?? true;

      if (activate) {
        await tx.postingRule.updateMany({
          where: { companyId: ctx.companyId, eventType, isActive: true },
          data: { isActive: false, deactivatedAt: new Date() },
        });
      }

      const row = await tx.postingRule.create({
        data: {
          companyId: ctx.companyId,
          eventType,
          version: nextVersion,
          name: dto.name.trim(),
          mapping: JSON.parse(JSON.stringify(mapping)) as Prisma.InputJsonValue,
          isActive: activate,
          createdBy: ctx.userId,
        },
      });

      const view = ruleView(row);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, { module: 'finance', action: 'create_posting_rule', entityType: 'posting_rule', entityId: row.id, after: view }),
      );
      return view;
    });
  }

  async activateRule(ctx: RequestContext, meta: RequestMetadata, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const target = await tx.postingRule.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!target) throw notFound('Posting rule');
      if (target.isActive) return ruleView(target);

      await tx.postingRule.updateMany({
        where: { companyId: ctx.companyId, eventType: target.eventType, isActive: true },
        data: { isActive: false, deactivatedAt: new Date() },
      });

      const after = await tx.postingRule.update({
        where: { id },
        data: { isActive: true, deactivatedAt: null },
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'finance',
          action: 'activate_posting_rule',
          entityType: 'posting_rule',
          entityId: id,
          before: { isActive: false },
          after: { isActive: true, eventType: after.eventType, version: after.version },
        }),
      );
      return ruleView(after);
    });
  }

  async deactivateRule(ctx: RequestContext, meta: RequestMetadata, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const target = await tx.postingRule.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!target) throw notFound('Posting rule');
      if (!target.isActive) return ruleView(target);

      const after = await tx.postingRule.update({
        where: { id },
        data: { isActive: false, deactivatedAt: new Date() },
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'finance',
          action: 'deactivate_posting_rule',
          entityType: 'posting_rule',
          entityId: id,
          before: { isActive: true },
          after: { isActive: false, eventType: after.eventType, version: after.version },
        }),
      );
      return ruleView(after);
    });
  }

  // ---------------------------------------------------------------- posting engine

  /**
   * Evaluates the company's active PostingRule for `event.type` and posts a balanced journal entry
   * inside the caller's tenant transaction.
   */
  async postFromEvent(
    tx: Tx,
    companyId: string,
    event: { id?: string | null; type: string; payload: Record<string, unknown> },
    actorUserId?: string | null,
    meta?: RequestMetadata,
  ) {
    const rule = await tx.postingRule.findFirst({
      where: { companyId, eventType: event.type, isActive: true },
    });
    if (!rule) {
      throw new BusinessRuleException('NO_POSTING_RULE', `No active posting rule configured for event "${event.type}"`, 422);
    }

    const mapping = rule.mapping as unknown as PostingRuleMappingDto;
    if (!mapping || !Array.isArray(mapping.lines) || mapping.lines.length < 2) {
      throw new BusinessRuleException('INVALID_POSTING_RULE', 'Posting rule mapping must define at least 2 lines', 422);
    }

    const payload = event.payload ?? {};

    // Entry date
    const rawDate = mapping.dateField
      ? getByPath(payload, mapping.dateField)
      : (payload.entryDate ?? payload.date ?? payload.approvedDate ?? payload.docDate);
    const dateStr = typeof rawDate === 'string' && rawDate.length >= 10 ? rawDate.slice(0, 10) : await companyToday(tx, companyId);
    const entryDate = parseIsoDate(dateStr);
    if (!entryDate) {
      throw new BusinessRuleException('INVALID_EVENT_DATE', `Event date "${String(rawDate)}" is not a valid YYYY-MM-DD date`, 422);
    }

    // Source ID for idempotency
    const rawSourceId = mapping.sourceIdField
      ? getByPath(payload, mapping.sourceIdField)
      : (payload.sourceId ?? payload.id ?? event.id);
    const sourceId = rawSourceId !== undefined && rawSourceId !== null && String(rawSourceId).trim() !== ''
      ? String(rawSourceId)
      : (event.id ?? null);

    // Description
    const description = mapping.description
      ? renderTemplate(mapping.description, payload).trim() || `${event.type} (${sourceId ?? 'event'})`
      : `Auto-posted from ${event.type}${sourceId ? ` #${sourceId}` : ''}`;

    const lines: PostDirectLineInput[] = [];
    for (const spec of mapping.lines) {
      const rawAmt = getByPath(payload, spec.amountField);
      if (rawAmt === undefined || rawAmt === null || rawAmt === '') {
        if (spec.optional) continue;
        throw new BusinessRuleException('MISSING_EVENT_AMOUNT', `Payload field "${spec.amountField}" is missing`, 422);
      }
      let amt: Prisma.Decimal;
      try {
        amt = dec(String(rawAmt));
      } catch {
        throw new BusinessRuleException('INVALID_EVENT_AMOUNT', `Payload field "${spec.amountField}" is not a valid decimal`, 422);
      }
      if (amt.isNegative()) {
        throw new BusinessRuleException('INVALID_EVENT_AMOUNT', `Payload field "${spec.amountField}" cannot be negative`, 422);
      }
      if (amt.eq(ZERO)) {
        if (spec.optional) continue;
        throw new BusinessRuleException('INVALID_EVENT_AMOUNT', `Payload field "${spec.amountField}" must be positive`, 422);
      }

      // Resolve account
      let accountId: string | null = null;
      if (spec.accountId) {
        accountId = spec.accountId;
      } else if (spec.accountCode) {
        const acc = await this.accounts.findByCodeInTx(tx, companyId, spec.accountCode);
        if (!acc) throw new BusinessRuleException('ACCOUNT_NOT_FOUND', `GL account code ${spec.accountCode} not found`, 422);
        accountId = acc.id;
      } else if (spec.accountField) {
        const val = getByPath(payload, spec.accountField);
        if (typeof val !== 'string' || !val.trim()) {
          throw new BusinessRuleException('ACCOUNT_NOT_FOUND', `Payload field "${spec.accountField}" is missing`, 422);
        }
        if (UUID_RE.test(val.trim())) {
          accountId = val.trim();
        } else {
          const acc = await this.accounts.findByCodeInTx(tx, companyId, val.trim());
          if (!acc) throw new BusinessRuleException('ACCOUNT_NOT_FOUND', `GL account code ${val} not found`, 422);
          accountId = acc.id;
        }
      }
      if (!accountId) {
        throw new BusinessRuleException('ACCOUNT_NOT_FOUND', 'Could not resolve GL account for posting rule line', 422);
      }

      const rawBranch = spec.branchField ? getByPath(payload, spec.branchField) : undefined;
      const rawDept = spec.departmentField ? getByPath(payload, spec.departmentField) : undefined;
      const branchId = typeof rawBranch === 'string' && UUID_RE.test(rawBranch) ? rawBranch : null;
      const departmentId = typeof rawDept === 'string' && UUID_RE.test(rawDept) ? rawDept : null;
      const memo = spec.memo ? renderTemplate(spec.memo, payload).trim() : null;

      lines.push({
        accountId,
        debit: spec.side === 'debit' ? amt : ZERO,
        credit: spec.side === 'credit' ? amt : ZERO,
        memo,
        branchId,
        departmentId,
      });
    }

    return this.journals.postDirect(tx, {
      companyId,
      entryDate,
      description,
      lines,
      sourceType: sourceId ? event.type : null,
      sourceId,
      actorUserId: actorUserId ?? null,
      meta,
    });
  }

  /**
   * Outbox consumer entrypoint. Uses a PostgreSQL savepoint so any posting rule / period / balance error
   * cleanly rolls back the partial journal attempt and persists a `PostingFailure` row for operator retry
   * without aborting the outbox transaction.
   */
  async handleOutboxEvent(tx: Tx, event: OutboxEventRecord): Promise<void> {
    const payloadObj: Record<string, unknown> =
      event.payload && typeof event.payload === 'object' && !Array.isArray(event.payload)
        ? (event.payload as Record<string, unknown>)
        : {};

    await tx.$executeRaw`SAVEPOINT fin_posting_attempt`;
    try {
      await this.postFromEvent(tx, event.companyId, { id: event.id, type: event.type, payload: payloadObj });
      await tx.$executeRaw`RELEASE SAVEPOINT fin_posting_attempt`;
    } catch (err) {
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT fin_posting_attempt`;
      await tx.$executeRaw`RELEASE SAVEPOINT fin_posting_attempt`;

      const errorCode = err instanceof BusinessRuleException ? err.code : 'POSTING_ERROR';
      const errorMessage = (err instanceof Error ? err.message : String(err)).slice(0, 500);
      this.logger.warn(`Finance posting failed for ${event.type} (${event.id}): [${errorCode}] ${errorMessage}`);

      const existing = await tx.postingFailure.findFirst({
        where: { companyId: event.companyId, eventId: event.id },
      });
      if (existing) {
        await tx.postingFailure.update({
          where: { id: existing.id },
          data: {
            errorCode,
            errorMessage,
            status: 'open',
            attempts: { increment: 1 },
            lastAttemptAt: new Date(),
          },
        });
      } else {
        const created = await tx.postingFailure.create({
          data: {
            companyId: event.companyId,
            eventId: event.id,
            eventType: event.type,
            payload: payloadObj as Prisma.InputJsonValue,
            errorCode,
            errorMessage,
            status: 'open',
            attempts: 1,
          },
        });
        await this.audit.recordInTx(tx, {
          companyId: event.companyId,
          userId: null,
          module: 'finance',
          action: 'record_posting_failure',
          entityType: 'posting_failure',
          entityId: created.id,
          after: { eventId: event.id, eventType: event.type, errorCode, errorMessage },
        });
      }
    }
  }

  // ---------------------------------------------------------------- posting failures & retry

  async listFailures(ctx: RequestContext, q: ListPostingFailuresDto) {
    const where: Prisma.PostingFailureWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.eventType ? { eventType: q.eventType } : {}),
      ...(q.q
        ? { OR: [{ eventType: { contains: q.q } }, { errorCode: { contains: q.q } }] }
        : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['createdAt', 'lastAttemptAt', 'eventType', 'status', 'attempts'], '-createdAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [items, total] = await Promise.all([
        tx.postingFailure.findMany({ where, orderBy, ...pageArgs(q) }),
        tx.postingFailure.count({ where }),
      ]);
      return toPage(items.map(failureView), total, q);
    });
  }

  async getFailure(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.postingFailure.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!row) throw notFound('Posting failure');
      return failureView(row);
    });
  }

  async retryFailure(ctx: RequestContext, meta: RequestMetadata, id: string) {
    const outcome = await this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM posting_failures WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      if (locked.length === 0) throw notFound('Posting failure');

      const failure = await tx.postingFailure.findUniqueOrThrow({ where: { id } });
      if (failure.status === 'resolved') {
        throw new BusinessRuleException('FAILURE_ALREADY_RESOLVED', 'This posting failure has already been resolved', 409);
      }

      const payloadObj =
        failure.payload && typeof failure.payload === 'object' && !Array.isArray(failure.payload)
          ? (failure.payload as Record<string, unknown>)
          : {};

      await tx.$executeRaw`SAVEPOINT fin_retry_attempt`;
      try {
        const journal = await this.postFromEvent(
          tx,
          ctx.companyId,
          { id: failure.eventId, type: failure.eventType, payload: payloadObj },
          ctx.userId,
          meta,
        );
        await tx.$executeRaw`RELEASE SAVEPOINT fin_retry_attempt`;

        const resolved = await tx.postingFailure.update({
          where: { id },
          data: {
            status: 'resolved',
            resolvedAt: new Date(),
            journalEntryId: journal.id,
            attempts: { increment: 1 },
            lastAttemptAt: new Date(),
          },
        });
        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'finance',
            action: 'resolve_posting_failure',
            entityType: 'posting_failure',
            entityId: id,
            before: { status: 'open', attempts: failure.attempts },
            after: { status: 'resolved', journalEntryId: journal.id, attempts: resolved.attempts },
          }),
        );
        return { ok: true as const, failure: failureView(resolved), journal };
      } catch (err) {
        await tx.$executeRaw`ROLLBACK TO SAVEPOINT fin_retry_attempt`;
        await tx.$executeRaw`RELEASE SAVEPOINT fin_retry_attempt`;

        const code = err instanceof BusinessRuleException ? err.code : 'POSTING_ERROR';
        const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
        await tx.postingFailure.update({
          where: { id },
          data: {
            errorCode: code,
            errorMessage: message,
            attempts: { increment: 1 },
            lastAttemptAt: new Date(),
          },
        });
        return { ok: false as const, code, message, status: err instanceof BusinessRuleException ? err.getStatus() : 422 };
      }
    });

    if (!outcome.ok) {
      throw new BusinessRuleException(outcome.code, outcome.message, outcome.status);
    }
    return { failure: outcome.failure, journal: outcome.journal };
  }
}
