import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { assertCompanyUser, branchScope, invalid, ownerScope, Tx, userName, VIEW_ALL } from './crm.shared';
import { CustomersService } from './customers.service';
import { CompleteActivityDto, CreateActivityDto, ListActivitiesDto, MyTasksDto, TimelineDto, UpdateActivityDto } from './dto/activity.dto';

type Row = Prisma.CrmActivityGetPayload<object>;

const TIMELINE_PERMISSION = { lead: 'crm.leads.view', customer: 'crm.customers.view', opportunity: 'crm.opportunities.view', ticket: 'crm.support.view' } as const;

const view = (a: Row) => ({
  id: a.id, type: a.type, subject: a.subject, body: a.body, leadId: a.leadId, customerId: a.customerId, opportunityId: a.opportunityId, ticketId: a.ticketId,
  ownerId: a.ownerId, occurredAt: a.occurredAt, dueAt: a.dueAt, reminderAt: a.reminderAt, completedAt: a.completedAt, version: a.version, createdAt: a.createdAt,
});

const parseInstant = (s: string | null | undefined, field: string): Date | null => {
  if (!s) return null;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) throw invalid(field, 'is not a valid date and time');
  return d;
};

@Injectable()
export class ActivitiesService {
  private readonly logger = new Logger(ActivitiesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly customers: CustomersService,
  ) {}

  /** Own activities unless the caller can see every CRM record. */
  private scope(ctx: RequestContext): Prisma.CrmActivityWhereInput {
    return { companyId: ctx.companyId, ...ownerScope(ctx, ['ownerId']) };
  }

  private async load(tx: Tx, ctx: RequestContext, id: string): Promise<Row> {
    const a = await tx.crmActivity.findFirst({ where: { id, ...this.scope(ctx) } });
    if (!a) throw notFound('Activity');
    return a;
  }

  /** Every linked record must exist and be visible to the caller (their own scope, not just the company). */
  private async assertLinks(tx: Tx, ctx: RequestContext, d: { leadId?: string | null; customerId?: string | null; opportunityId?: string | null; ticketId?: string | null }) {
    const bs = branchScope(ctx);
    if (d.leadId && !(await tx.crmLead.findFirst({ where: { id: d.leadId, companyId: ctx.companyId, AND: [bs, ownerScope(ctx, ['ownerId'])] }, select: { id: true } }))) throw notFound('Lead');
    if (d.customerId && !(await tx.crmCustomer.findFirst({ where: { id: d.customerId, companyId: ctx.companyId, ...bs }, select: { id: true } }))) throw notFound('Customer');
    if (d.opportunityId && !(await tx.crmOpportunity.findFirst({ where: { id: d.opportunityId, companyId: ctx.companyId, AND: [bs, ownerScope(ctx, ['ownerId'])] }, select: { id: true } }))) throw notFound('Opportunity');
    if (d.ticketId && !(await tx.crmTicket.findFirst({ where: { id: d.ticketId, companyId: ctx.companyId, AND: [bs, ownerScope(ctx, ['assigneeId'])] }, select: { id: true } }))) throw notFound('Ticket');
  }

  private checkTimes(type: string, dueAt: Date | null, reminderAt: Date | null): void {
    if (type !== 'task' && (dueAt || reminderAt)) throw invalid(dueAt ? 'dueAt' : 'reminderAt', 'only tasks have a due date and reminder');
    if (reminderAt && !dueAt) throw invalid('reminderAt', 'a reminder needs a due date');
    if (reminderAt && dueAt && reminderAt > dueAt) throw invalid('reminderAt', 'cannot be after the due date');
  }

  private async notifyTask(tx: Tx, ctx: RequestContext, ownerId: string | null, a: Row) {
    if (!ownerId || ownerId === ctx.userId || a.type !== 'task') return;
    await this.notifications.notifyInTx(tx, {
      companyId: ctx.companyId, userId: ownerId, type: 'crm.task_assigned',
      vars: { actorName: await userName(tx, ctx.userId), subject: a.subject, dueAt: a.dueAt ? a.dueAt.toISOString() : 'no due date' }, data: { activityId: a.id },
    });
  }

  // ---------------------------------------------------------------- queries

  async list(ctx: RequestContext, q: ListActivitiesDto) {
    const where: Prisma.CrmActivityWhereInput = {
      ...this.scope(ctx),
      ...(q.type ? { type: q.type } : {}), ...(q.leadId ? { leadId: q.leadId } : {}), ...(q.customerId ? { customerId: q.customerId } : {}),
      ...(q.opportunityId ? { opportunityId: q.opportunityId } : {}), ...(q.ticketId ? { ticketId: q.ticketId } : {}), ...(q.ownerId ? { ownerId: q.ownerId } : {}),
      ...(q.completed === undefined ? {} : q.completed ? { completedAt: { not: null } } : { completedAt: null }),
      ...(q.q ? { subject: { contains: q.q, mode: 'insensitive' } } : {}),
    };
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const items = await tx.crmActivity.findMany({ where, orderBy: buildOrderBy(q.sort, ['occurredAt', 'dueAt', 'createdAt', 'subject'], '-occurredAt'), ...pageArgs(q) });
      return toPage(items.map(view), await tx.crmActivity.count({ where }), q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => view(await this.load(tx, ctx, id)));
  }

  /** The caller's own tasks: open (default), overdue, done or all; soonest due date first, undated last. */
  async myTasks(ctx: RequestContext, q: MyTasksDto) {
    const state = q.state ?? 'open';
    const now = new Date();
    const where: Prisma.CrmActivityWhereInput = {
      companyId: ctx.companyId, type: 'task', ownerId: ctx.userId,
      ...(state === 'open' ? { completedAt: null } : state === 'overdue' ? { completedAt: null, dueAt: { lt: now } } : state === 'done' ? { completedAt: { not: null } } : {}),
    };
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const items = await tx.crmActivity.findMany({
        where, orderBy: state === 'done' ? [{ completedAt: 'desc' }, { id: 'asc' }] : [{ dueAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }, { id: 'asc' }], ...pageArgs(q),
      });
      return toPage(items.map((a) => ({ ...view(a), overdue: a.completedAt === null && a.dueAt !== null && a.dueAt < now })), await tx.crmActivity.count({ where }), q);
    });
  }

  /** One chronological feed for a lead, customer, opportunity or ticket (activities plus the record's own events). */
  async timeline(ctx: RequestContext, q: TimelineDto) {
    const needed = TIMELINE_PERMISSION[q.entityType];
    if (!ctx.permissions.has(needed)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Access denied' });
    if (q.entityType === 'customer') return this.customers.timeline(ctx, q.entityId, q);
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const bs = branchScope(ctx);
      const key = ({ lead: 'leadId', opportunity: 'opportunityId', ticket: 'ticketId' } as const)[q.entityType as 'lead' | 'opportunity' | 'ticket'];
      let events: { kind: string; at: Date; id: string; type: string; title: string; detail: string | null }[] = [];
      if (q.entityType === 'lead') {
        if (!(await tx.crmLead.findFirst({ where: { id: q.entityId, companyId: ctx.companyId, AND: [bs, ownerScope(ctx, ['ownerId'])] }, select: { id: true } }))) throw notFound('Lead');
        events = (await tx.crmLeadHistory.findMany({ where: { leadId: q.entityId }, take: 200, orderBy: { seq: 'desc' } })).map((h) => ({ kind: 'event', at: h.createdAt, id: h.id, type: h.changeType, title: `Lead ${h.changeType.replace('_', ' ')}`, detail: null }));
      } else if (q.entityType === 'opportunity') {
        if (!(await tx.crmOpportunity.findFirst({ where: { id: q.entityId, companyId: ctx.companyId, AND: [bs, ownerScope(ctx, ['ownerId'])] }, select: { id: true } }))) throw notFound('Opportunity');
        events = (await tx.crmOpportunityHistory.findMany({ where: { opportunityId: q.entityId }, take: 200, orderBy: { seq: 'desc' } })).map((h) => ({ kind: 'event', at: h.createdAt, id: h.id, type: h.changeType, title: `Opportunity ${h.changeType.replace('_', ' ')}`, detail: h.note }));
      } else {
        if (!(await tx.crmTicket.findFirst({ where: { id: q.entityId, companyId: ctx.companyId, AND: [bs, ownerScope(ctx, ['assigneeId'])] }, select: { id: true } }))) throw notFound('Ticket');
        const [h, c] = await Promise.all([
          tx.crmTicketHistory.findMany({ where: { ticketId: q.entityId }, take: 200, orderBy: { seq: 'desc' } }),
          tx.crmTicketComment.findMany({ where: { ticketId: q.entityId }, take: 200, orderBy: { seq: 'desc' } }),
        ]);
        events = [
          ...h.map((x) => ({ kind: 'event', at: x.createdAt, id: x.id, type: x.changeType, title: `Ticket ${x.changeType.replace('_', ' ')}`, detail: null as string | null })),
          ...c.map((x) => ({ kind: 'comment', at: x.createdAt, id: x.id, type: x.isInternal ? 'internal_comment' : 'comment', title: 'Comment', detail: x.body })),
        ];
      }
      const acts = await tx.crmActivity.findMany({ where: { [key]: q.entityId, ...this.scope(ctx) }, orderBy: { occurredAt: 'desc' }, take: 200 });
      const all = [
        ...events,
        ...acts.map((a) => ({ kind: 'activity', at: a.occurredAt, id: a.id, type: a.type, title: a.subject, detail: a.body })),
      ].sort((a, b) => b.at.getTime() - a.at.getTime() || a.id.localeCompare(b.id));
      return toPage(all.slice((q.page - 1) * q.pageSize, q.page * q.pageSize), all.length, q);
    });
  }

  // ----------------------------------------------------------------- writes

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateActivityDto) {
    const dueAt = parseInstant(dto.dueAt, 'dueAt');
    const reminderAt = parseInstant(dto.reminderAt, 'reminderAt');
    this.checkTimes(dto.type, dueAt, reminderAt);
    const occurredAt = parseInstant(dto.occurredAt, 'occurredAt') ?? new Date();
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await this.assertLinks(tx, ctx, dto);
      await assertCompanyUser(tx, ctx.companyId, dto.ownerId, 'Owner');
      const a = await tx.crmActivity.create({
        data: {
          companyId: ctx.companyId, type: dto.type, subject: dto.subject.trim(), body: dto.body?.trim() || null, leadId: dto.leadId ?? null, customerId: dto.customerId ?? null,
          opportunityId: dto.opportunityId ?? null, ticketId: dto.ticketId ?? null, ownerId: dto.ownerId ?? ctx.userId, occurredAt, dueAt, reminderAt, createdBy: ctx.userId,
        },
      });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'create_activity', entityType: 'crm_activity', entityId: a.id, after: { type: a.type, subject: a.subject, ownerId: a.ownerId, dueAt: a.dueAt } }));
      await this.notifyTask(tx, ctx, a.ownerId, a);
      return view(a);
    });
  }

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateActivityDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      if (before.completedAt) throw new BusinessRuleException('ACTIVITY_COMPLETED', 'A completed task cannot be changed', 422);
      const dueAt = dto.dueAt === undefined ? before.dueAt : parseInstant(dto.dueAt, 'dueAt');
      const reminderAt = dto.reminderAt === undefined ? before.reminderAt : parseInstant(dto.reminderAt, 'reminderAt');
      this.checkTimes(before.type, dueAt, reminderAt);
      if (dto.ownerId) await assertCompanyUser(tx, ctx.companyId, dto.ownerId, 'Owner');
      const reminderChanged = reminderAt?.getTime() !== before.reminderAt?.getTime();
      const res = await tx.crmActivity.updateMany({
        where: { id, version: dto.version, completedAt: null },
        data: {
          ...(dto.subject ? { subject: dto.subject.trim() } : {}), ...(dto.body !== undefined ? { body: dto.body?.trim() || null } : {}), ...(dto.ownerId ? { ownerId: dto.ownerId } : {}),
          dueAt, reminderAt, ...(reminderChanged ? { reminderSentAt: null } : {}), version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();
      const after = await tx.crmActivity.findUniqueOrThrow({ where: { id } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, {
        module: 'crm', action: 'update_activity', entityType: 'crm_activity', entityId: id,
        before: { subject: before.subject, ownerId: before.ownerId, dueAt: before.dueAt, reminderAt: before.reminderAt }, after: { subject: after.subject, ownerId: after.ownerId, dueAt: after.dueAt, reminderAt: after.reminderAt },
      }));
      if (dto.ownerId && dto.ownerId !== before.ownerId) await this.notifyTask(tx, ctx, dto.ownerId, after);
      return view(after);
    });
  }

  /** Completing is idempotent-safe: a second call fails with 409 instead of overwriting the completion time. */
  async complete(ctx: RequestContext, meta: RequestMetadata, id: string, dto: CompleteActivityDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      if (before.type !== 'task') throw new BusinessRuleException('NOT_A_TASK', 'Only tasks can be completed', 422);
      if (before.completedAt) throw new BusinessRuleException('ALREADY_COMPLETED', 'This task is already completed', 409);
      const res = await tx.crmActivity.updateMany({ where: { id, version: dto.version, completedAt: null }, data: { completedAt: new Date(), version: { increment: 1 } } });
      if (res.count === 0) throw versionMismatch();
      const after = await tx.crmActivity.findUniqueOrThrow({ where: { id } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'complete_task', entityType: 'crm_activity', entityId: id, after: { completedAt: after.completedAt } }));
      return view(after);
    });
  }

  /** Deleting is limited to the creator, the owner, or someone who sees every record. */
  async remove(ctx: RequestContext, meta: RequestMetadata, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const a = await this.load(tx, ctx, id);
      if (!ctx.permissions.has(VIEW_ALL) && a.createdBy !== ctx.userId && a.ownerId !== ctx.userId) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Access denied' });
      await tx.crmActivity.delete({ where: { id } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'crm', action: 'delete_activity', entityType: 'crm_activity', entityId: id, before: { type: a.type, subject: a.subject } }));
      return { deleted: true };
    });
  }

  // -------------------------------------------------------------- reminders

  /**
   * Sends the reminder notification for every open task whose reminder time has passed, once. Rows are claimed with
   * FOR UPDATE SKIP LOCKED, so several workers never notify twice; the notification and the sent marker commit together.
   */
  async sendDueReminders(now = new Date(), batch = 200): Promise<number> {
    const companies = await this.prisma.company.findMany({ select: { id: true } });
    let sent = 0;
    for (const c of companies) {
      try {
        sent += await this.prisma.withTenant({ companyId: c.id }, async (tx) => {
          const due = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM crm_activities
            WHERE type = 'task' AND completed_at IS NULL AND reminder_at IS NOT NULL AND reminder_at <= ${now} AND reminder_sent_at IS NULL AND owner_id IS NOT NULL
            ORDER BY reminder_at, id LIMIT ${batch} FOR UPDATE SKIP LOCKED`;
          for (const { id } of due) {
            const a = await tx.crmActivity.findUniqueOrThrow({ where: { id } });
            await this.notifications.notifyInTx(tx, {
              companyId: c.id, userId: a.ownerId!, type: 'crm.task_reminder',
              vars: { subject: a.subject, activityType: a.type, dueAt: a.dueAt ? a.dueAt.toISOString() : 'no due date' }, data: { activityId: a.id },
            });
            await tx.crmActivity.update({ where: { id }, data: { reminderSentAt: now } });
          }
          return due.length;
        });
      } catch (e) {
        this.logger.warn(`CRM reminders failed for company ${c.id}: ${String((e as Error).message ?? e).slice(0, 200)}`);
      }
    }
    return sent;
  }
}
