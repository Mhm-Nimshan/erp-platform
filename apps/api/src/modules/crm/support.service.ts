import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { SequencesService } from '../sequences/sequences.service';
import { SettingsService } from '../settings/settings.service';
import { Priority, slaDueAt } from './crm.logic';
import { assertBranch, assertCompanyUser, branchScope, invalid, ownerScope, Tx, userName } from './crm.shared';
import { CreateCommentDto, CreateTicketDto, ListTicketsDto, TicketStatusDto, UpdateTicketDto } from './dto/support.dto';

const include = { customer: { select: { id: true, customerCode: true, name: true } } } satisfies Prisma.CrmTicketInclude;
type Row = Prisma.CrmTicketGetPayload<{ include: typeof include }>;

const DONE = ['resolved', 'closed'];
const TRANSITIONS: Record<string, string[]> = {
  open: ['in_progress', 'waiting', 'resolved'],
  in_progress: ['open', 'waiting', 'resolved'],
  waiting: ['open', 'in_progress', 'resolved'],
  resolved: ['open', 'in_progress', 'closed'],
  closed: [],
};

@Injectable()
export class SupportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequencesService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
  ) {}

  // ------------------------------------------------------------------ views

  private view(t: Row, now = new Date()) {
    const finishedAt = t.resolvedAt ?? null;
    return {
      id: t.id, ticketNo: t.ticketNo, customer: t.customer, subject: t.subject, description: t.description, priority: t.priority, status: t.status,
      isComplaint: t.isComplaint, assigneeId: t.assigneeId, branchId: t.branchId, slaDueAt: t.slaDueAt,
      slaBreached: finishedAt ? finishedAt > t.slaDueAt : !DONE.includes(t.status) && now > t.slaDueAt,
      resolution: t.resolution, resolvedAt: t.resolvedAt, closedAt: t.closedAt, version: t.version, createdAt: t.createdAt,
    };
  }

  private snapshot(t: Row) {
    return { ticketNo: t.ticketNo, customerId: t.customerId, subject: t.subject, priority: t.priority, status: t.status, isComplaint: t.isComplaint, assigneeId: t.assigneeId, branchId: t.branchId, slaDueAt: t.slaDueAt };
  }

  private scope(ctx: RequestContext): Prisma.CrmTicketWhereInput {
    return { companyId: ctx.companyId, AND: [branchScope(ctx), ownerScope(ctx, ['assigneeId'])] };
  }

  private async load(tx: Tx, ctx: RequestContext, id: string): Promise<Row> {
    const t = await tx.crmTicket.findFirst({ where: { id, ...this.scope(ctx) }, include });
    if (!t) throw notFound('Ticket');
    return t;
  }

  private async history(tx: Tx, ctx: RequestContext, ticketId: string, changeType: string, before: unknown, after: unknown) {
    await tx.crmTicketHistory.create({
      data: { companyId: ctx.companyId, ticketId, changeType, before: (before ?? undefined) as Prisma.InputJsonValue | undefined, after: (after ?? undefined) as Prisma.InputJsonValue | undefined, changedBy: ctx.userId },
    });
  }

  private async sla(tx: Tx, ctx: RequestContext, createdAt: Date, priority: Priority): Promise<Date> {
    const hours = await this.settings.getInTx<Record<Priority, number>>(tx, ctx.companyId, 'crm.ticketSlaHours');
    return slaDueAt(createdAt, hours, priority);
  }

  private async notifyAssigned(tx: Tx, ctx: RequestContext, assigneeId: string | null | undefined, t: { id: string; ticketNo: string; priority: string; subject: string; slaDueAt: Date }) {
    if (!assigneeId || assigneeId === ctx.userId) return;
    await this.notifications.notifyInTx(tx, {
      companyId: ctx.companyId, userId: assigneeId, type: 'crm.ticket_assigned',
      vars: { actorName: await userName(tx, ctx.userId), ticketNo: t.ticketNo, priority: t.priority, subject: t.subject, slaDueAt: t.slaDueAt.toISOString() }, data: { ticketId: t.id },
    });
  }

  // ---------------------------------------------------------------- queries

  async list(ctx: RequestContext, q: ListTicketsDto) {
    const now = new Date();
    const where: Prisma.CrmTicketWhereInput = {
      AND: [this.scope(ctx), {
        ...(q.status ? { status: q.status } : {}), ...(q.priority ? { priority: q.priority } : {}), ...(q.customerId ? { customerId: q.customerId } : {}),
        ...(q.assigneeId ? { assigneeId: q.assigneeId } : {}), ...(q.isComplaint !== undefined ? { isComplaint: q.isComplaint } : {}),
        ...(q.overdue ? { slaDueAt: { lt: now }, status: { notIn: DONE } } : {}),
        ...(q.q ? { OR: [{ subject: { contains: q.q, mode: 'insensitive' } }, { ticketNo: { contains: q.q, mode: 'insensitive' } }] } : {}),
      }],
    };
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const items = await tx.crmTicket.findMany({ where, include, orderBy: buildOrderBy(q.sort, ['ticketNo', 'priority', 'status', 'slaDueAt', 'createdAt'], '-createdAt'), ...pageArgs(q) });
      return toPage(items.map((t) => this.view(t, now)), await tx.crmTicket.count({ where }), q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => this.view(await this.load(tx, ctx, id)));
  }

  async historyOf(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await this.load(tx, ctx, id);
      const rows = await tx.crmTicketHistory.findMany({ where: { ticketId: id }, orderBy: { seq: 'asc' } });
      return rows.map((h) => ({ id: h.id, changeType: h.changeType, before: h.before, after: h.after, changedBy: h.changedBy, at: h.createdAt }));
    });
  }

  async comments(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await this.load(tx, ctx, id);
      const rows = await tx.crmTicketComment.findMany({ where: { ticketId: id }, orderBy: { seq: 'asc' } });
      return rows.map((c) => ({ id: c.id, authorId: c.authorId, body: c.body, isInternal: c.isInternal, createdAt: c.createdAt }));
    });
  }

  // ----------------------------------------------------------------- create

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateTicketDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const customer = await tx.crmCustomer.findFirst({ where: { id: dto.customerId, companyId: ctx.companyId, ...branchScope(ctx) }, select: { id: true, status: true, customerCode: true } });
      if (!customer) throw notFound('Customer');
      if (customer.status === 'archived') throw new BusinessRuleException('CUSTOMER_NOT_ACTIVE', `Customer ${customer.customerCode} is archived`, 422);
      await Promise.all([assertCompanyUser(tx, ctx.companyId, dto.assigneeId, 'Assignee'), assertBranch(tx, ctx, dto.branchId)]);
      const { formatted } = await this.sequences.next(tx, ctx.companyId, 'ticket');
      const now = new Date();
      const t = await tx.crmTicket.create({
        data: {
          companyId: ctx.companyId, ticketNo: formatted, customerId: dto.customerId, subject: dto.subject.trim(), description: dto.description?.trim() || null, priority: dto.priority,
          isComplaint: dto.isComplaint ?? false, assigneeId: dto.assigneeId ?? null, branchId: dto.branchId ?? null, slaDueAt: await this.sla(tx, ctx, now, dto.priority),
          createdAt: now, createdBy: ctx.userId,
        },
        include,
      });
      await this.history(tx, ctx, t.id, 'created', null, this.snapshot(t));
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'create_ticket', entityType: 'crm_ticket', entityId: t.id, after: this.snapshot(t) }));
      await this.notifyAssigned(tx, ctx, t.assigneeId, t);
      return this.view(t);
    });
  }

  // ----------------------------------------------------------------- update

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateTicketDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      if (before.status === 'closed') throw new BusinessRuleException('TICKET_CLOSED', 'A closed ticket cannot be changed', 422);
      if (dto.assigneeId) await assertCompanyUser(tx, ctx.companyId, dto.assigneeId, 'Assignee');
      if (dto.branchId) await assertBranch(tx, ctx, dto.branchId);
      const priority = dto.priority ?? (before.priority as Priority);
      const res = await tx.crmTicket.updateMany({
        where: { id, version: dto.version, status: { not: 'closed' } },
        data: {
          ...(dto.subject ? { subject: dto.subject.trim() } : {}), ...(dto.description !== undefined ? { description: dto.description?.trim() || null } : {}),
          ...(dto.priority ? { priority: dto.priority, slaDueAt: await this.sla(tx, ctx, before.createdAt, priority) } : {}),
          ...(dto.isComplaint !== undefined ? { isComplaint: dto.isComplaint } : {}), ...(dto.assigneeId !== undefined ? { assigneeId: dto.assigneeId } : {}),
          ...(dto.branchId !== undefined ? { branchId: dto.branchId } : {}), version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();
      const after = await this.load(tx, ctx, id);
      const b = this.snapshot(before) as Record<string, unknown>;
      const a = this.snapshot(after) as Record<string, unknown>;
      const changed = Object.keys(a).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
      const type = dto.assigneeId !== undefined && dto.assigneeId !== before.assigneeId ? 'assigned' : dto.priority && dto.priority !== before.priority ? 'priority_changed' : 'updated';
      await this.history(tx, ctx, id, type, Object.fromEntries(changed.map((k) => [k, b[k]])), Object.fromEntries(changed.map((k) => [k, a[k]])));
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'update_ticket', entityType: 'crm_ticket', entityId: id, before: b, after: a }));
      if (dto.assigneeId && dto.assigneeId !== before.assigneeId) await this.notifyAssigned(tx, ctx, dto.assigneeId, after);
      return this.view(after);
    });
  }

  async setStatus(ctx: RequestContext, meta: RequestMetadata, id: string, dto: TicketStatusDto) {
    if (dto.status === 'resolved' && !dto.resolution?.trim()) throw invalid('resolution', 'is required when resolving a ticket');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      if (!(TRANSITIONS[before.status] ?? []).includes(dto.status)) throw new BusinessRuleException('INVALID_TICKET_TRANSITION', `A ${before.status} ticket cannot become ${dto.status}`, 422);
      const now = new Date();
      const reopening = DONE.includes(before.status) && !DONE.includes(dto.status);
      const res = await tx.crmTicket.updateMany({
        where: { id, version: dto.version, status: before.status },
        data: {
          status: dto.status, version: { increment: 1 },
          ...(dto.status === 'resolved' ? { resolution: dto.resolution!.trim(), resolvedAt: now } : {}),
          ...(dto.status === 'closed' ? { closedAt: now } : {}),
          ...(reopening ? { resolution: null, resolvedAt: null, closedAt: null } : {}),
        },
      });
      if (res.count === 0) throw versionMismatch();
      const after = await this.load(tx, ctx, id);
      await this.history(tx, ctx, id, 'status_changed', { status: before.status }, { status: after.status, resolution: after.resolution });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'set_ticket_status', entityType: 'crm_ticket', entityId: id, before: { status: before.status }, after: { status: after.status } }));
      return this.view(after);
    });
  }

  // --------------------------------------------------------------- comments

  async addComment(ctx: RequestContext, meta: RequestMetadata, id: string, dto: CreateCommentDto) {
    if (!dto.body.trim()) throw invalid('body', 'cannot be blank');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const t = await this.load(tx, ctx, id);
      if (t.status === 'closed') throw new BusinessRuleException('TICKET_CLOSED', 'A closed ticket cannot receive comments', 422);
      const c = await tx.crmTicketComment.create({ data: { companyId: ctx.companyId, ticketId: id, authorId: ctx.userId, body: dto.body.trim(), isInternal: dto.isInternal ?? false } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'comment_ticket', entityType: 'crm_ticket', entityId: id, after: { commentId: c.id, isInternal: c.isInternal } }));
      if (t.assigneeId && t.assigneeId !== ctx.userId) {
        await this.notifications.notifyInTx(tx, {
          companyId: ctx.companyId, userId: t.assigneeId, type: 'crm.ticket_comment',
          vars: { actorName: await userName(tx, ctx.userId), ticketNo: t.ticketNo, subject: t.subject }, data: { ticketId: id, commentId: c.id },
        });
      }
      return { id: c.id, authorId: c.authorId, body: c.body, isInternal: c.isInternal, createdAt: c.createdAt };
    });
  }
}
