import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { RequestMetadata } from '../../common/auth/request-meta';
import { pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { notFound } from '../rbac/guards';
import { assertValidCondition, ConditionError, evaluateCondition } from './condition';
import {
  ActDto, CancelDto, CommentDto, CreateDefinitionDto, CreateDelegationDto, DelegateDto, ListInstancesDto, ResubmitDto,
} from './dto/workflow.dto';
import { WorkflowApproverResolvers, WorkflowOutcome, WorkflowRegistry } from './workflow.registry';

export interface Actor {
  userId: string;
  ip?: string;
  correlationId?: string;
}

export interface SubmitParams {
  companyId: string;
  entityType: string;
  entityId: string;
  /** Human readable name used in notifications, e.g. "Leave request LV-0042". */
  entityLabel?: string;
  /** Facts available to step conditions, e.g. { amount: "150000.00", department: "sales" }. */
  context?: Record<string, unknown>;
  /** Employee the request is about when filed on their behalf; dynamic approvers ("manager") resolve from this person. */
  subjectEmployeeId?: string;
}

type Instance = Prisma.WorkflowInstanceGetPayload<{ include: { definition: { include: { steps: true } } } }>;
type Step = Prisma.WorkflowStepGetPayload<object>;

const includeDef = { definition: { include: { steps: { orderBy: { stepOrder: 'asc' } } } } } satisfies Prisma.WorkflowInstanceInclude;
const MAX_DELEGATION_DAYS = 90;
const NIL_UUID = '00000000-0000-0000-0000-000000000000';

@Injectable()
export class WorkflowsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly registry: WorkflowRegistry,
    private readonly resolvers: WorkflowApproverResolvers,
  ) {}

  // ==================================================================== definitions

  async createDefinition(ctx: RequestContext, meta: RequestMetadata, dto: CreateDefinitionDto) {
    dto.steps.forEach((s, i) => {
      try {
        if (s.condition) assertValidCondition(s.condition);
      } catch (e) {
        if (e instanceof ConditionError) {
          throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Validation failed', details: [{ field: `steps.${i}.condition`, message: e.message }] });
        }
        throw e;
      }
      if (s.escalateToUserId && !s.slaHours) {
        throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Validation failed', details: [{ field: `steps.${i}.slaHours`, message: 'slaHours is required with escalateToUserId' }] });
      }
      if (s.slaHours && !s.escalateToUserId) {
        throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Validation failed', details: [{ field: `steps.${i}.escalateToUserId`, message: 'escalateToUserId is required with slaHours' }] });
      }
    });

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      for (const [i, s] of dto.steps.entries()) {
        const ok =
          s.approverType === 'manager'
            ? !!this.resolvers.get('manager') // nothing to look up: resolved per request when the step activates
            : s.approverType === 'user'
              ? await this.userHasCompanyAccess(tx, s.approverId!, ctx.companyId)
              : !!(await tx.role.findUnique({ where: { id: s.approverId! } })); // RLS: system roles + this company's roles
        if (!ok) throw new BusinessRuleException('APPROVER_NOT_FOUND', `Step ${i + 1}: approver not found in this company`, 422);
        if (s.escalateToUserId && !(await this.userHasCompanyAccess(tx, s.escalateToUserId, ctx.companyId))) {
          throw new BusinessRuleException('APPROVER_NOT_FOUND', `Step ${i + 1}: escalation user not found in this company`, 422);
        }
      }
      const last = await tx.workflowDefinition.findFirst({ where: { companyId: ctx.companyId, entityType: dto.entityType }, orderBy: { version: 'desc' } });
      await tx.workflowDefinition.updateMany({ where: { companyId: ctx.companyId, entityType: dto.entityType, isActive: true }, data: { isActive: false } });
      const def = await tx.workflowDefinition.create({
        data: {
          companyId: ctx.companyId, entityType: dto.entityType, name: dto.name, version: (last?.version ?? 0) + 1, createdBy: ctx.userId,
          steps: {
            create: dto.steps.map((s, i) => ({
              companyId: ctx.companyId, stepOrder: i + 1, name: s.name, approverType: s.approverType, approverId: s.approverId ?? NIL_UUID,
              condition: (s.condition ?? undefined) as Prisma.InputJsonValue | undefined,
              slaHours: s.slaHours, escalateToUserId: s.escalateToUserId, allowSelfApproval: s.allowSelfApproval ?? false,
            })),
          },
        },
        include: { steps: { orderBy: { stepOrder: 'asc' } } },
      });
      await this.audit.recordInTx(tx, {
        companyId: ctx.companyId, userId: ctx.userId, module: 'workflows', action: 'define', entityType: 'workflow_definition',
        entityId: def.id, after: this.defView(def), ip: meta.ip, correlationId: meta.correlationId,
      });
      return this.defView(def);
    });
  }

  private defView(d: Prisma.WorkflowDefinitionGetPayload<{ include: { steps: true } }>) {
    return {
      id: d.id, entityType: d.entityType, name: d.name, version: d.version, isActive: d.isActive, createdAt: d.createdAt,
      steps: [...d.steps].sort((a, b) => a.stepOrder - b.stepOrder).map((s) => ({
        order: s.stepOrder, name: s.name, approverType: s.approverType, approverId: s.approverType === 'manager' ? null : s.approverId, condition: s.condition,
        slaHours: s.slaHours, escalateToUserId: s.escalateToUserId, allowSelfApproval: s.allowSelfApproval,
      })),
    };
  }

  async listDefinitions(ctx: RequestContext, entityType?: string) {
    const rows = await this.prisma.withTenant(toTenant(ctx), (tx) =>
      tx.workflowDefinition.findMany({
        where: { companyId: ctx.companyId, ...(entityType ? { entityType } : {}) },
        include: { steps: true }, orderBy: [{ entityType: 'asc' }, { version: 'desc' }],
      }),
    );
    return rows.map((d) => this.defView(d));
  }

  async getDefinition(ctx: RequestContext, id: string) {
    const d = await this.prisma.withTenant(toTenant(ctx), (tx) => tx.workflowDefinition.findFirst({ where: { id, companyId: ctx.companyId }, include: { steps: true } }));
    if (!d) throw notFound('Workflow definition');
    return this.defView(d);
  }

  /** Deactivating stops new submissions; running instances finish on the definition they started with. */
  async deactivateDefinition(ctx: RequestContext, meta: RequestMetadata, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const d = await tx.workflowDefinition.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!d) throw notFound('Workflow definition');
      await tx.workflowDefinition.update({ where: { id }, data: { isActive: false } });
      await this.audit.recordInTx(tx, { companyId: ctx.companyId, userId: ctx.userId, module: 'workflows', action: 'deactivate', entityType: 'workflow_definition', entityId: id, ip: meta.ip, correlationId: meta.correlationId });
      return this.defView((await tx.workflowDefinition.findUniqueOrThrow({ where: { id }, include: { steps: true } })));
    });
  }

  // ================================================== API for domain modules (in-tx)

  /** True when the company has an active definition for this entity type (modules may auto-approve otherwise). */
  async hasActiveDefinition(tx: Prisma.TransactionClient, companyId: string, entityType: string): Promise<boolean> {
    return (await tx.workflowDefinition.count({ where: { companyId, entityType, isActive: true } })) > 0;
  }

  /**
   * Starts an approval for a business entity, inside the caller's transaction. Steps whose condition is false are
   * skipped; if none apply the instance is approved immediately (and the handler runs).
   */
  async submit(tx: Prisma.TransactionClient, actor: Actor, p: SubmitParams) {
    const def = await tx.workflowDefinition.findFirst({
      where: { companyId: p.companyId, entityType: p.entityType, isActive: true },
      include: { steps: { orderBy: { stepOrder: 'asc' } } },
    });
    if (!def) throw new BusinessRuleException('NO_WORKFLOW', `No active approval workflow for "${p.entityType}"`, 422);

    const existing = await tx.workflowInstance.findFirst({ where: { companyId: p.companyId, entityType: p.entityType, entityId: p.entityId, status: 'pending' } });
    if (existing) throw new BusinessRuleException('ALREADY_PENDING', 'This item is already awaiting approval', 409);

    const instance = await tx.workflowInstance.create({
      data: {
        companyId: p.companyId, definitionId: def.id, entityType: p.entityType, entityId: p.entityId, requesterId: actor.userId,
        context: { ...(p.context ?? {}), _label: p.entityLabel ?? `${p.entityType} ${p.entityId}`, ...(p.subjectEmployeeId ? { _subjectEmployeeId: p.subjectEmployeeId } : {}) } as Prisma.InputJsonValue,
      },
      include: includeDef,
    });
    await this.record(tx, instance, 'submit', actor.userId, undefined, null);
    await this.audit.recordInTx(tx, { companyId: p.companyId, userId: actor.userId, module: 'workflows', action: 'submit', entityType: 'workflow_instance', entityId: instance.id, after: { entityType: p.entityType, entityId: p.entityId }, ip: actor.ip, correlationId: actor.correlationId });
    await this.advance(tx, instance, 0, actor);
    return this.detailed(tx, await this.reload(tx, instance.id));
  }

  // ======================================================================== actions

  async act(ctx: RequestContext, meta: RequestMetadata, id: string, dto: ActDto) {
    if (dto.decision === 'reject' && !dto.comment?.trim()) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Validation failed', details: [{ field: 'comment', message: 'A reason is required when rejecting' }] });
    }
    const actor = this.actor(ctx, meta);
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const inst = await this.lockAndLoad(tx, ctx.companyId, id);
      this.assertPending(inst);
      const step = this.currentStep(inst);
      const task = await tx.workflowTask.findFirst({ where: { instanceId: inst.id, stepOrder: step.stepOrder, round: inst.round, userId: ctx.userId, status: 'pending' } });
      if (!task) throw new ForbiddenException({ code: 'NOT_AN_APPROVER', message: 'You are not an approver for this step' });
      if (inst.requesterId === ctx.userId && !step.allowSelfApproval) {
        throw new ForbiddenException({ code: 'SELF_APPROVAL', message: 'You cannot approve your own request' });
      }

      await tx.workflowTask.update({ where: { id: task.id }, data: { status: 'done' } });
      // any-of semantics: the first decision settles the step; remaining approvers' tasks are withdrawn
      await tx.workflowTask.updateMany({ where: { instanceId: inst.id, stepOrder: step.stepOrder, round: inst.round, status: 'pending' }, data: { status: 'cancelled' } });
      await this.record(tx, inst, dto.decision, ctx.userId, dto.comment, step.stepOrder);
      await this.audit.recordInTx(tx, { companyId: ctx.companyId, userId: ctx.userId, module: 'workflows', action: dto.decision, entityType: 'workflow_instance', entityId: inst.id, after: { step: step.stepOrder, comment: dto.comment ?? null }, ip: meta.ip, correlationId: meta.correlationId });

      if (dto.decision === 'approve') await this.advance(tx, inst, step.stepOrder, actor);
      else await this.complete(tx, inst, 'rejected', actor, dto.comment);
      return this.detailed(tx, await this.reload(tx, inst.id));
    });
  }

  /** The requester revises a rejected request (new round) and sends it through the approval chain again. */
  async resubmit(ctx: RequestContext, meta: RequestMetadata, id: string, dto: ResubmitDto) {
    const actor = this.actor(ctx, meta);
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const inst = await this.lockAndLoad(tx, ctx.companyId, id);
      if (inst.requesterId !== ctx.userId) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only the requester can resubmit' });
      if (inst.status !== 'rejected') throw new BusinessRuleException('INVALID_STATE', 'Only rejected requests can be resubmitted', 409);
      if (await tx.workflowInstance.findFirst({ where: { companyId: ctx.companyId, entityType: inst.entityType, entityId: inst.entityId, status: 'pending' } })) {
        throw new BusinessRuleException('ALREADY_PENDING', 'This item is already awaiting approval', 409);
      }
      const prev = (inst.context ?? {}) as Record<string, unknown>;
      const context = { ...(dto.context ?? prev), _label: prev._label ?? `${inst.entityType} ${inst.entityId}`, ...(prev._subjectEmployeeId ? { _subjectEmployeeId: prev._subjectEmployeeId } : {}) };
      const updated = await tx.workflowInstance.update({
        where: { id }, data: { status: 'pending', round: { increment: 1 }, currentStepOrder: null, completedAt: null, context: context as Prisma.InputJsonValue, version: { increment: 1 } }, include: includeDef,
      });
      await this.record(tx, updated, 'resubmit', ctx.userId, dto.comment, null);
      await this.audit.recordInTx(tx, { companyId: ctx.companyId, userId: ctx.userId, module: 'workflows', action: 'resubmit', entityType: 'workflow_instance', entityId: id, after: { round: updated.round }, ip: meta.ip, correlationId: meta.correlationId });
      await this.advance(tx, updated, 0, actor);
      return this.detailed(tx, await this.reload(tx, id));
    });
  }

  async cancel(ctx: RequestContext, meta: RequestMetadata, id: string, dto: CancelDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const inst = await this.lockAndLoad(tx, ctx.companyId, id);
      this.assertPending(inst);
      if (inst.requesterId !== ctx.userId && !ctx.permissions.has('workflows.manage')) {
        const participant = await tx.workflowTask.findFirst({ where: { instanceId: id, userId: ctx.userId } });
        if (!participant) throw notFound('Workflow instance'); // do not reveal that it exists
        throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only the requester or a workflow manager can cancel' });
      }
      await tx.workflowTask.updateMany({ where: { instanceId: id, status: 'pending' }, data: { status: 'cancelled' } });
      await tx.workflowInstance.update({ where: { id }, data: { status: 'cancelled', currentStepOrder: null, completedAt: new Date(), version: { increment: 1 } } });
      await this.record(tx, inst, 'cancel', ctx.userId, dto.comment, inst.currentStepOrder);
      await this.audit.recordInTx(tx, { companyId: ctx.companyId, userId: ctx.userId, module: 'workflows', action: 'cancel', entityType: 'workflow_instance', entityId: id, ip: meta.ip, correlationId: meta.correlationId });
      await this.registry.get(inst.entityType)?.onCancelled?.(tx, this.outcome(inst));
      return this.detailed(tx, await this.reload(tx, id));
    });
  }

  /** An approver hands their pending task to someone else. */
  async delegate(ctx: RequestContext, meta: RequestMetadata, id: string, dto: DelegateDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const inst = await this.lockAndLoad(tx, ctx.companyId, id);
      this.assertPending(inst);
      const step = this.currentStep(inst);
      const mine = await tx.workflowTask.findFirst({ where: { instanceId: id, stepOrder: step.stepOrder, round: inst.round, userId: ctx.userId, status: 'pending' } });
      if (!mine) throw new ForbiddenException({ code: 'NOT_AN_APPROVER', message: 'You are not an approver for this step' });
      if (dto.toUserId === ctx.userId) throw new BusinessRuleException('INVALID_DELEGATE', 'You cannot delegate to yourself', 422);
      if (dto.toUserId === inst.requesterId && !step.allowSelfApproval) throw new BusinessRuleException('INVALID_DELEGATE', 'The requester cannot be an approver', 422);
      if (!(await this.userHasCompanyAccess(tx, dto.toUserId, ctx.companyId))) throw new BusinessRuleException('INVALID_DELEGATE', 'Delegate must be an active user in this company', 422);
      if (await tx.workflowTask.findFirst({ where: { instanceId: id, stepOrder: step.stepOrder, round: inst.round, userId: dto.toUserId } })) {
        throw new BusinessRuleException('ALREADY_ASSIGNED', 'That user already has a task for this step', 409);
      }
      await tx.workflowTask.update({ where: { id: mine.id }, data: { status: 'delegated' } });
      await tx.workflowTask.create({ data: { instanceId: id, companyId: ctx.companyId, stepOrder: step.stepOrder, round: inst.round, userId: dto.toUserId, source: 'delegate' } });
      await this.record(tx, inst, 'delegate', ctx.userId, dto.comment, step.stepOrder);
      await this.audit.recordInTx(tx, { companyId: ctx.companyId, userId: ctx.userId, module: 'workflows', action: 'delegate', entityType: 'workflow_instance', entityId: id, after: { toUserId: dto.toUserId }, ip: meta.ip, correlationId: meta.correlationId });
      const names = await this.names(tx, [ctx.userId, inst.requesterId]);
      await this.notifications.notifyInTx(tx, {
        companyId: ctx.companyId, userId: dto.toUserId, type: 'workflow.delegated', data: { instanceId: id },
        vars: { entityLabel: this.label(inst), actorName: names.get(ctx.userId), stepName: step.name, requesterName: names.get(inst.requesterId) },
      });
      return this.detailed(tx, await this.reload(tx, id));
    });
  }

  async comment(ctx: RequestContext, meta: RequestMetadata, id: string, dto: CommentDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const inst = await this.loadVisible(tx, ctx, id);
      await this.record(tx, inst, 'comment', ctx.userId, dto.comment, inst.currentStepOrder);
      await this.audit.recordInTx(tx, { companyId: ctx.companyId, userId: ctx.userId, module: 'workflows', action: 'comment', entityType: 'workflow_instance', entityId: id, ip: meta.ip, correlationId: meta.correlationId });
      return this.detailed(tx, await this.reload(tx, id));
    });
  }

  // ======================================================================= queries

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => this.detailed(tx, await this.loadVisible(tx, ctx, id)));
  }

  async list(ctx: RequestContext, q: ListInstancesDto) {
    const canSeeAll = ctx.permissions.has('workflows.view') || ctx.permissions.has('workflows.manage');
    const visible: Prisma.WorkflowInstanceWhereInput = canSeeAll ? {} : { OR: [{ requesterId: ctx.userId }, { tasks: { some: { userId: ctx.userId } } }] };
    const where: Prisma.WorkflowInstanceWhereInput = {
      companyId: ctx.companyId, AND: [visible],
      ...(q.entityType ? { entityType: q.entityType } : {}), ...(q.entityId ? { entityId: q.entityId } : {}),
      ...(q.status ? { status: q.status } : {}), ...(q.mine ? { requesterId: ctx.userId } : {}),
    };
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const rows = await tx.workflowInstance.findMany({ where, include: includeDef, orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }], ...pageArgs(q) });
      const total = await tx.workflowInstance.count({ where });
      return toPage(rows.map((r) => this.brief(r)), total, q);
    });
  }

  /** My pending approvals in the active company. */
  async inbox(ctx: RequestContext) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const tasks = await tx.workflowTask.findMany({
        where: { userId: ctx.userId, companyId: ctx.companyId, status: 'pending', instance: { status: 'pending' } },
        include: { instance: { include: includeDef } }, orderBy: { createdAt: 'asc' },
      });
      return Promise.all(tasks.map(async (t) => ({ taskId: t.id, since: t.createdAt, source: t.source, ...this.brief(t.instance) })));
    });
  }

  // ========================================================= standing delegations

  async createDelegation(ctx: RequestContext, meta: RequestMetadata, dto: CreateDelegationDto) {
    const from = new Date(dto.validFrom);
    const to = new Date(dto.validTo);
    if (!(to > from)) throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Validation failed', details: [{ field: 'validTo', message: 'validTo must be after validFrom' }] });
    if (to.getTime() - from.getTime() > MAX_DELEGATION_DAYS * 86_400_000) throw new BusinessRuleException('DELEGATION_TOO_LONG', `A delegation can last at most ${MAX_DELEGATION_DAYS} days`, 422);
    if (dto.toUserId === ctx.userId) throw new BusinessRuleException('INVALID_DELEGATE', 'You cannot delegate to yourself', 422);
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      if (!(await this.userHasCompanyAccess(tx, dto.toUserId, ctx.companyId))) throw new BusinessRuleException('INVALID_DELEGATE', 'Delegate must be an active user in this company', 422);
      const d = await tx.workflowDelegation.create({ data: { companyId: ctx.companyId, fromUserId: ctx.userId, toUserId: dto.toUserId, validFrom: from, validTo: to } });
      await this.audit.recordInTx(tx, { companyId: ctx.companyId, userId: ctx.userId, module: 'workflows', action: 'delegation_create', entityType: 'workflow_delegation', entityId: d.id, after: { toUserId: d.toUserId, validFrom: d.validFrom, validTo: d.validTo }, ip: meta.ip, correlationId: meta.correlationId });
      return this.delegationView(d);
    });
  }

  async listDelegations(ctx: RequestContext) {
    const rows = await this.prisma.withTenant(toTenant(ctx), (tx) =>
      tx.workflowDelegation.findMany({ where: { companyId: ctx.companyId, fromUserId: ctx.userId, revokedAt: null }, orderBy: { validFrom: 'asc' } }),
    );
    return rows.map((d) => this.delegationView(d));
  }

  async revokeDelegation(ctx: RequestContext, meta: RequestMetadata, id: string) {
    await this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const res = await tx.workflowDelegation.updateMany({ where: { id, companyId: ctx.companyId, fromUserId: ctx.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      if (res.count === 0) throw notFound('Delegation');
      await this.audit.recordInTx(tx, { companyId: ctx.companyId, userId: ctx.userId, module: 'workflows', action: 'delegation_revoke', entityType: 'workflow_delegation', entityId: id, ip: meta.ip, correlationId: meta.correlationId });
    });
  }

  private delegationView(d: { id: string; toUserId: string; validFrom: Date; validTo: Date }) {
    return { id: d.id, toUserId: d.toUserId, validFrom: d.validFrom, validTo: d.validTo };
  }

  // ===================================================================== escalation

  /**
   * Escalates steps that waited longer than their SLA: adds a task for the escalation user and notifies them.
   * Idempotent (one escalation per step and round). Called by the scheduler; `now` is injectable for tests.
   */
  async escalateOverdue(companyId: string, now = new Date()): Promise<number> {
    return this.prisma.withTenant({ companyId }, async (tx) => {
      const pending = await tx.workflowInstance.findMany({ where: { companyId, status: 'pending', currentStepOrder: { not: null } }, include: includeDef });
      let escalated = 0;
      for (const inst of pending) {
        const step = inst.definition.steps.find((s) => s.stepOrder === inst.currentStepOrder);
        if (!step?.slaHours || !step.escalateToUserId) continue;
        const stepTasks = await tx.workflowTask.findMany({ where: { instanceId: inst.id, stepOrder: step.stepOrder, round: inst.round } });
        if (stepTasks.length === 0 || stepTasks.some((t) => t.source === 'escalation')) continue;
        const since = Math.min(...stepTasks.map((t) => t.createdAt.getTime()));
        if (now.getTime() < since + step.slaHours * 3_600_000) continue;
        if (!(await this.userHasCompanyAccess(tx, step.escalateToUserId, companyId))) continue;

        await this.lockAndLoad(tx, companyId, inst.id);
        await tx.workflowTask.create({ data: { instanceId: inst.id, companyId, stepOrder: step.stepOrder, round: inst.round, userId: step.escalateToUserId, source: 'escalation' } });
        await this.record(tx, inst, 'escalate', null, `No response within ${step.slaHours}h`, step.stepOrder);
        await this.audit.recordInTx(tx, { companyId, userId: null, module: 'workflows', action: 'escalate', entityType: 'workflow_instance', entityId: inst.id, after: { step: step.stepOrder, to: step.escalateToUserId } });
        const names = await this.names(tx, [inst.requesterId]);
        await this.notifications.notifyInTx(tx, { companyId, userId: step.escalateToUserId, type: 'workflow.escalated', data: { instanceId: inst.id }, vars: { entityLabel: this.label(inst), requesterName: names.get(inst.requesterId), stepName: step.name } });
        escalated++;
      }
      return escalated;
    });
  }

  /** Runs escalation for every company (called by the scheduler). */
  async escalateAll(now = new Date()): Promise<number> {
    const companies = await this.prisma.company.findMany({ select: { id: true } });
    let total = 0;
    for (const c of companies) total += await this.escalateOverdue(c.id, now);
    return total;
  }

  // ================================================================== engine internals

  /** Activates the next applicable step after `afterOrder`, or completes the instance as approved. */
  private async advance(tx: Prisma.TransactionClient, inst: Instance, afterOrder: number, actor: Actor): Promise<void> {
    const facts = { ...((inst.context ?? {}) as Record<string, unknown>), requester: { id: inst.requesterId } };
    for (const step of inst.definition.steps.filter((s) => s.stepOrder > afterOrder)) {
      if (!evaluateCondition(step.condition, facts)) {
        await this.record(tx, inst, 'skip', null, 'Condition not met', step.stepOrder);
        continue;
      }
      await tx.workflowInstance.update({ where: { id: inst.id }, data: { currentStepOrder: step.stepOrder } });
      await this.createTasks(tx, inst, step);
      return;
    }
    await this.complete(tx, inst, 'approved', actor);
  }

  private async createTasks(tx: Prisma.TransactionClient, inst: Instance, step: Step): Promise<void> {
    const now = new Date();
    let base: string[];
    if (step.approverType === 'user') base = [step.approverId];
    else if (step.approverType === 'role') {
      base = (await tx.userRoleAssignment.findMany({ where: { roleId: step.approverId, companyId: inst.companyId }, select: { userId: true }, distinct: ['userId'] })).map((a) => a.userId);
    } else {
      const resolve = this.resolvers.get(step.approverType);
      if (!resolve) throw new BusinessRuleException('NO_APPROVER', `No resolver is registered for approver type "${step.approverType}"`, 422);
      base = await resolve(tx, { companyId: inst.companyId, requesterId: inst.requesterId, entityType: inst.entityType, entityId: inst.entityId, context: inst.context });
    }

    const eligible = async (ids: string[]) => {
      const ok: string[] = [];
      for (const id of new Set(ids)) {
        if (id === inst.requesterId && !step.allowSelfApproval) continue;
        if (await this.userHasCompanyAccess(tx, id, inst.companyId)) ok.push(id);
      }
      return ok;
    };
    const approvers = await eligible(base);
    if (approvers.length === 0) {
      throw new BusinessRuleException('NO_APPROVER', `No eligible approver for step "${step.name}"`, 422);
    }
    const delegations = await tx.workflowDelegation.findMany({
      where: { companyId: inst.companyId, fromUserId: { in: approvers }, revokedAt: null, validFrom: { lte: now }, validTo: { gte: now } },
    });
    const delegates = (await eligible(delegations.map((d) => d.toUserId))).filter((id) => !approvers.includes(id));

    const rows = [
      ...approvers.map((userId) => ({ userId, source: 'approver' })),
      ...delegates.map((userId) => ({ userId, source: 'standing_delegate' })),
    ];
    await tx.workflowTask.createMany({
      data: rows.map((r) => ({ instanceId: inst.id, companyId: inst.companyId, stepOrder: step.stepOrder, round: inst.round, userId: r.userId, source: r.source })),
      skipDuplicates: true,
    });
    const names = await this.names(tx, [inst.requesterId]);
    for (const r of rows) {
      await this.notifications.notifyInTx(tx, {
        companyId: inst.companyId, userId: r.userId, type: 'workflow.task_assigned', data: { instanceId: inst.id },
        vars: { entityLabel: this.label(inst), requesterName: names.get(inst.requesterId), stepName: step.name },
      });
    }
  }

  private async complete(tx: Prisma.TransactionClient, inst: Instance, status: 'approved' | 'rejected', actor: Actor, comment?: string): Promise<void> {
    await tx.workflowTask.updateMany({ where: { instanceId: inst.id, status: 'pending' }, data: { status: 'cancelled' } });
    await tx.workflowInstance.update({ where: { id: inst.id }, data: { status, currentStepOrder: null, completedAt: new Date(), version: { increment: 1 } } });
    const handler = this.registry.get(inst.entityType);
    if (status === 'approved') await handler?.onApproved?.(tx, this.outcome(inst));
    else await handler?.onRejected?.(tx, this.outcome(inst));
    const names = await this.names(tx, [actor.userId]);
    await this.notifications.notifyInTx(tx, {
      companyId: inst.companyId, userId: inst.requesterId, type: status === 'approved' ? 'workflow.approved' : 'workflow.rejected', data: { instanceId: inst.id },
      vars: { entityLabel: this.label(inst), actorName: names.get(actor.userId) ?? 'an approver', comment: comment ?? '' },
    });
  }

  private outcome(inst: Instance): WorkflowOutcome {
    return { instanceId: inst.id, companyId: inst.companyId, entityType: inst.entityType, entityId: inst.entityId, requesterId: inst.requesterId, context: inst.context };
  }

  // ----------------------------------------------------------------------- helpers

  private actor(ctx: RequestContext, meta: RequestMetadata): Actor {
    return { userId: ctx.userId, ip: meta.ip, correlationId: meta.correlationId };
  }

  private label(inst: { entityType: string; entityId: string; context: unknown }): string {
    const l = (inst.context as Record<string, unknown> | null)?._label;
    return typeof l === 'string' ? l : `${inst.entityType} ${inst.entityId}`;
  }

  private async record(tx: Prisma.TransactionClient, inst: { id: string; companyId: string; round: number }, action: string, actorId: string | null | undefined, comment: string | undefined | null, stepOrder: number | null | undefined) {
    await tx.workflowAction.create({ data: { instanceId: inst.id, companyId: inst.companyId, round: inst.round, stepOrder: stepOrder ?? null, actorId: actorId ?? null, action, comment: comment ?? null } });
  }

  /** Serialises concurrent decisions on one instance, then returns its current state. */
  private async lockAndLoad(tx: Prisma.TransactionClient, companyId: string, id: string): Promise<Instance> {
    await tx.$queryRaw`SELECT id FROM workflow_instances WHERE id = ${id}::uuid FOR UPDATE`;
    const inst = await tx.workflowInstance.findFirst({ where: { id, companyId }, include: includeDef });
    if (!inst) throw notFound('Workflow instance');
    return inst;
  }

  private reload(tx: Prisma.TransactionClient, id: string): Promise<Instance> {
    return tx.workflowInstance.findUniqueOrThrow({ where: { id }, include: includeDef });
  }

  private assertPending(inst: Instance): void {
    if (inst.status !== 'pending') throw new BusinessRuleException('INVALID_STATE', `This request is already ${inst.status}`, 409);
  }

  private currentStep(inst: Instance): Step {
    const step = inst.definition.steps.find((s) => s.stepOrder === inst.currentStepOrder);
    if (!step) throw new BusinessRuleException('INVALID_STATE', 'This request has no active step', 409);
    return step;
  }

  private async userHasCompanyAccess(tx: Prisma.TransactionClient, userId: string, companyId: string): Promise<boolean> {
    const u = await tx.user.findFirst({ where: { id: userId, status: 'active', assignments: { some: { companyId } } }, select: { id: true } });
    return !!u;
  }

  private async names(tx: Prisma.TransactionClient, ids: string[]): Promise<Map<string, string>> {
    const rows = await tx.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, fullName: true } });
    return new Map(rows.map((u) => [u.id, u.fullName]));
  }

  /** Requesters, task holders and workflow viewers may see an instance; everyone else gets 404. */
  private async loadVisible(tx: Prisma.TransactionClient, ctx: RequestContext, id: string): Promise<Instance> {
    const inst = await tx.workflowInstance.findFirst({ where: { id, companyId: ctx.companyId }, include: includeDef });
    if (!inst) throw notFound('Workflow instance');
    const privileged = ctx.permissions.has('workflows.view') || ctx.permissions.has('workflows.manage');
    if (!privileged && inst.requesterId !== ctx.userId && !(await tx.workflowTask.findFirst({ where: { instanceId: id, userId: ctx.userId } }))) {
      throw notFound('Workflow instance');
    }
    return inst;
  }

  private brief(inst: Instance) {
    const step = inst.definition.steps.find((s) => s.stepOrder === inst.currentStepOrder);
    return {
      id: inst.id, entityType: inst.entityType, entityId: inst.entityId, label: this.label(inst), requesterId: inst.requesterId,
      status: inst.status, round: inst.round, definition: { id: inst.definition.id, name: inst.definition.name, version: inst.definition.version },
      currentStep: step ? { order: step.stepOrder, name: step.name } : null,
      context: inst.context, submittedAt: inst.submittedAt, completedAt: inst.completedAt, version: inst.version,
    };
  }

  private async detailed(tx: Prisma.TransactionClient, inst: Instance) {
    const [tasks, actions] = await Promise.all([
      tx.workflowTask.findMany({ where: { instanceId: inst.id, round: inst.round }, orderBy: [{ stepOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }] }),
      tx.workflowAction.findMany({ where: { instanceId: inst.id }, orderBy: { seq: 'asc' } }),
    ]);
    const names = await this.names(tx, [inst.requesterId, ...tasks.map((t) => t.userId), ...actions.flatMap((a) => (a.actorId ? [a.actorId] : []))]);
    return {
      ...this.brief(inst), requesterName: names.get(inst.requesterId) ?? null,
      tasks: tasks.map((t) => ({ userId: t.userId, userName: names.get(t.userId) ?? null, stepOrder: t.stepOrder, status: t.status, source: t.source })),
      actions: actions.map((a) => ({ round: a.round, stepOrder: a.stepOrder, action: a.action, actorId: a.actorId, actorName: a.actorId ? (names.get(a.actorId) ?? null) : null, comment: a.comment, at: a.createdAt })),
    };
  }
}
