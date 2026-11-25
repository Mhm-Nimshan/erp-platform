import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { EmployeesService } from '../employees/employees.service';
import { NotificationsService } from '../notifications/notifications.service';
import { OutboxService } from '../outbox/outbox.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { SettingsService } from '../settings/settings.service';
import {
  AcknowledgeDto,
  CalibrateDto,
  FinalizeDto,
  ListAppraisalsDto,
  RatingItemDto,
  SaveAssessmentDto,
  VersionDto,
} from './dto/performance.dto';
import {
  addDaysIso,
  companyToday,
  D,
  ensureScale,
  forbidden,
  fullName,
  inBranchScope,
  invalid,
  iso,
  LIVE,
  NO_ID,
  ownEmployee,
  parseDate,
  Tx,
} from './performance.common';
import {
  AppraisalStatus,
  canTransition,
  nearestLevel,
  overallScore,
  Relation,
  visibility,
} from './performance.logic';

const appraisalListInclude = {
  cycle: {
    select: {
      id: true,
      name: true,
      status: true,
      periodStart: true,
      periodEnd: true,
      selfDueDate: true,
      managerDueDate: true,
      goalsShare: true,
    },
  },
  employee: {
    select: {
      id: true,
      employeeNo: true,
      firstName: true,
      lastName: true,
      branchId: true,
      departmentId: true,
      userId: true,
      status: true,
    },
  },
} satisfies Prisma.PerfAppraisalInclude;

const appraisalDetailInclude = {
  ...appraisalListInclude,
  cycle: {
    select: {
      ...appraisalListInclude.cycle.select,
      competencies: {
        include: { competency: { select: { id: true, code: true, name: true } } },
        orderBy: { competency: { code: 'asc' } },
      },
    },
  },
  ratings: {
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.PerfAppraisalInclude;

type AppraisalListRow = Prisma.PerfAppraisalGetPayload<{ include: typeof appraisalListInclude }>;
type AppraisalDetailRow = Prisma.PerfAppraisalGetPayload<{ include: typeof appraisalDetailInclude }>;
type RatingRow = AppraisalDetailRow['ratings'][number];

const ratingView = (r: RatingRow) => ({
  id: r.id,
  goalId: r.goalId,
  competencyId: r.competencyId,
  rating: r.rating,
  comment: r.comment,
  weight: r.weight.toFixed(2),
});

/**
 * Full 6-state appraisal lifecycle (draft -> self_submitted -> manager_submitted -> calibrated -> finalized -> acknowledged)
 * with strict role-and-stage visibility gating, append-only history, notifications, outbox events, and due reminders.
 */
@Injectable()
export class PerfAppraisalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly employees: EmployeesService,
    private readonly notifications: NotificationsService,
    private readonly outbox: OutboxService,
    private readonly settings: SettingsService,
  ) {}

  // ------------------------------------------------------------------ relation & visibility

  private async actorContext(tx: Tx, ctx: RequestContext) {
    const canViewHr = ctx.permissions.has('performance.view');
    const canManageHr = ctx.permissions.has('performance.manage');
    const canParticipate = ctx.permissions.has('performance.participate');
    if (!canViewHr && !canManageHr && !canParticipate) throw forbidden();
    const own = await ownEmployee(tx, ctx);
    const reportIds = own && canParticipate ? await this.employees.directReportIds(tx, own.id) : [];
    return { canViewHr, canManageHr, canParticipate, own, reportIds };
  }

  private relation(
    ctx: RequestContext,
    actor: Awaited<ReturnType<PerfAppraisalsService['actorContext']>>,
    emp: { id: string; branchId: string },
  ): Relation {
    const isOwn = actor.own !== null && actor.own.id === emp.id;
    const isManager = !isOwn && actor.canParticipate && actor.reportIds.includes(emp.id);
    const isHr = !isOwn && (actor.canViewHr || actor.canManageHr) && inBranchScope(ctx, emp.branchId);
    return { isOwn, isManager, isHr };
  }

  private briefView(a: AppraisalListRow, rel: Relation) {
    const vis = visibility(a.status as AppraisalStatus, rel);
    return {
      id: a.id,
      appraisalNo: a.appraisalNo,
      status: a.status,
      cycle: {
        id: a.cycle.id,
        name: a.cycle.name,
        status: a.cycle.status,
        periodStart: iso(a.cycle.periodStart),
        periodEnd: iso(a.cycle.periodEnd),
        selfDueDate: iso(a.cycle.selfDueDate),
        managerDueDate: iso(a.cycle.managerDueDate),
        goalsShare: a.cycle.goalsShare.toFixed(2),
      },
      employee: {
        id: a.employee.id,
        employeeNo: a.employee.employeeNo,
        fullName: fullName(a.employee),
        branchId: a.employee.branchId,
        departmentId: a.employee.departmentId,
      },
      selfScore: vis.self && a.selfScore !== null ? a.selfScore.toFixed(2) : null,
      selfSubmittedAt: vis.self ? a.selfSubmittedAt : null,
      managerScore: vis.manager && a.managerScore !== null ? a.managerScore.toFixed(2) : null,
      managerSubmittedAt: vis.manager ? a.managerSubmittedAt : null,
      calibratedScore: vis.outcome && a.calibratedScore !== null ? a.calibratedScore.toFixed(2) : null,
      finalScore: vis.outcome && a.finalScore !== null ? a.finalScore.toFixed(2) : null,
      finalRatingValue: vis.outcome ? a.finalRatingValue : null,
      finalRatingLabel: vis.outcome ? a.finalRatingLabel : null,
      finalizedAt: vis.outcome ? a.finalizedAt : null,
      acknowledgedAt: vis.outcome ? a.acknowledgedAt : null,
      visibility: vis,
      version: a.version,
      createdAt: a.createdAt,
      updatedAt: a.updatedAt,
    };
  }

  private async detailView(tx: Tx, a: AppraisalDetailRow, rel: Relation) {
    const vis = visibility(a.status as AppraisalStatus, rel);
    const goals = await tx.perfGoal.findMany({
      where: { cycleId: a.cycleId, employeeId: a.employeeId, status: { not: 'cancelled' } },
      orderBy: { dueDate: 'asc' },
      select: { id: true, title: true, weight: true, progressPercent: true, status: true, dueDate: true },
    });

    const selfRatings = vis.self ? a.ratings.filter((r) => r.raterRole === 'self').map(ratingView) : [];
    const managerRatings = vis.manager ? a.ratings.filter((r) => r.raterRole === 'manager').map(ratingView) : [];

    return {
      ...this.briefView(a, rel),
      selfComment: vis.self ? a.selfComment : null,
      selfRatings,
      managerComment: vis.manager ? a.managerComment : null,
      managerRatings,
      calibrationNote: vis.outcome ? a.calibrationNote : null,
      calibratedAt: vis.outcome ? a.calibratedAt : null,
      finalSummary: vis.outcome ? a.finalSummary : null,
      ackComment: vis.outcome ? a.ackComment : null,
      goals: goals.map((g) => ({
        id: g.id,
        title: g.title,
        weight: g.weight.toFixed(2),
        progressPercent: g.progressPercent.toFixed(2),
        status: g.status,
        dueDate: iso(g.dueDate),
      })),
      competencies: a.cycle.competencies.map((cc) => ({
        competencyId: cc.competencyId,
        code: cc.competency.code,
        name: cc.competency.name,
        weight: cc.weight.toFixed(2),
      })),
    };
  }

  // ------------------------------------------------------------------ queries

  async list(ctx: RequestContext, q: ListAppraisalsDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const actor = await this.actorContext(tx, ctx);
      const hr = actor.canViewHr || actor.canManageHr;

      const scopeFilter: Prisma.PerfAppraisalWhereInput = hr
        ? ctx.branchIds
          ? {
              OR: [
                { employee: { branchId: { in: [...ctx.branchIds] } } },
                ...(actor.own ? [{ employeeId: actor.own.id }] : []),
              ],
            }
          : {}
        : { employeeId: { in: actor.own ? [actor.own.id, ...actor.reportIds] : [NO_ID] } };

      const where: Prisma.PerfAppraisalWhereInput = {
        AND: [
          scopeFilter,
          {
            ...(q.cycleId ? { cycleId: q.cycleId } : {}),
            ...(q.employeeId ? { employeeId: q.employeeId } : {}),
            ...(q.status ? { status: q.status } : {}),
          },
        ],
      };

      const items = await tx.perfAppraisal.findMany({
        where,
        include: appraisalListInclude,
        orderBy: buildOrderBy(q.sort, ['appraisalNo', 'status', 'createdAt', 'updatedAt', 'finalizedAt'], '-createdAt'),
        ...pageArgs(q),
      });
      const total = await tx.perfAppraisal.count({ where });
      return toPage(
        items.map((a) => this.briefView(a, this.relation(ctx, actor, a.employee))),
        total,
        q,
      );
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const actor = await this.actorContext(tx, ctx);
      const a = await tx.perfAppraisal.findFirst({ where: { id }, include: appraisalDetailInclude });
      if (!a) throw notFound('Appraisal');
      const rel = this.relation(ctx, actor, a.employee);
      if (!rel.isOwn && !rel.isManager && !rel.isHr) throw notFound('Appraisal');
      return this.detailView(tx, a, rel);
    });
  }

  async history(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const actor = await this.actorContext(tx, ctx);
      const a = await tx.perfAppraisal.findFirst({
        where: { id },
        select: { id: true, status: true, employee: { select: { id: true, branchId: true } } },
      });
      if (!a) throw notFound('Appraisal');
      const rel = this.relation(ctx, actor, a.employee);
      if (!rel.isOwn && !rel.isManager && !rel.isHr) throw notFound('Appraisal');

      const vis = visibility(a.status as AppraisalStatus, rel);
      const rows = await tx.perfAppraisalHistory.findMany({
        where: { appraisalId: id },
        orderBy: { seq: 'asc' },
      });
      return rows.map((h) => ({
        seq: h.seq,
        fromStatus: h.fromStatus,
        toStatus: h.toStatus,
        actorUserId: h.actorUserId,
        // Never leak calibration or manager notes to the employee before finalisation.
        note: !vis.outcome && (h.toStatus === 'calibrated' || h.toStatus === 'manager_submitted') ? null : h.note,
        createdAt: h.createdAt,
      }));
    });
  }

  // ------------------------------------------------------------------ rating helpers

  private async validateAndReplaceRatings(
    tx: Tx,
    companyId: string,
    appraisal: AppraisalDetailRow,
    raterRole: 'self' | 'manager',
    ratings: readonly RatingItemDto[],
  ): Promise<void> {
    const scale = await ensureScale(tx, companyId);
    const validRatings = new Set(scale.map((l) => l.value));

    const activeGoals = await tx.perfGoal.findMany({
      where: { cycleId: appraisal.cycleId, employeeId: appraisal.employeeId, status: { not: 'cancelled' } },
      select: { id: true },
    });
    const goalIds = new Set(activeGoals.map((g) => g.id));
    const compIds = new Set(appraisal.cycle.competencies.map((c) => c.competencyId));

    const seenGoals = new Set<string>();
    const seenComps = new Set<string>();

    for (const item of ratings) {
      if (Boolean(item.goalId) === Boolean(item.competencyId)) {
        throw invalid('ratings', 'each rating must reference either a goalId or a competencyId, not both');
      }
      if (!validRatings.has(item.rating)) {
        throw new BusinessRuleException(
          'INVALID_RATING',
          `Rating ${item.rating} is outside the company rating scale (1..${scale.length})`,
          422,
        );
      }
      if (item.goalId) {
        if (seenGoals.has(item.goalId)) throw invalid('ratings', `duplicate rating for goal ${item.goalId}`);
        seenGoals.add(item.goalId);
        if (!goalIds.has(item.goalId)) {
          throw new BusinessRuleException('GOAL_NOT_IN_APPRAISAL', 'Goal does not belong to this employee and cycle or is cancelled', 422);
        }
      } else if (item.competencyId) {
        if (seenComps.has(item.competencyId)) throw invalid('ratings', `duplicate rating for competency ${item.competencyId}`);
        seenComps.add(item.competencyId);
        if (!compIds.has(item.competencyId)) {
          throw new BusinessRuleException('COMPETENCY_NOT_IN_APPRAISAL', 'Competency is not part of this cycle', 422);
        }
      }
    }

    await tx.perfAppraisalRating.deleteMany({ where: { appraisalId: appraisal.id, raterRole } });
    if (ratings.length > 0) {
      await tx.perfAppraisalRating.createMany({
        data: ratings.map((r) => ({
          companyId,
          appraisalId: appraisal.id,
          raterRole,
          goalId: r.goalId ?? null,
          competencyId: r.competencyId ?? null,
          rating: r.rating,
          comment: r.comment?.trim() || null,
          weight: D(0), // stamped with active weight on submission
        })),
      });
    }
  }

  private async scoreAndStampSubmission(
    tx: Tx,
    companyId: string,
    appraisal: AppraisalDetailRow,
    raterRole: 'self' | 'manager',
  ): Promise<Prisma.Decimal> {
    const scale = await ensureScale(tx, companyId);
    const validRatings = new Set(scale.map((l) => l.value));

    const activeGoals = await tx.perfGoal.findMany({
      where: { cycleId: appraisal.cycleId, employeeId: appraisal.employeeId, status: { not: 'cancelled' } },
      select: { id: true, weight: true },
    });
    const cycleComps = appraisal.cycle.competencies;

    if (activeGoals.length === 0 && cycleComps.length === 0) {
      throw new BusinessRuleException(
        'NOTHING_TO_RATE',
        'At least one active goal or cycle competency is required before submitting an assessment',
        422,
      );
    }

    const saved = appraisal.ratings.filter((r) => r.raterRole === raterRole);
    const byGoal = new Map<string, RatingRow>();
    const byComp = new Map<string, RatingRow>();
    const staleIds: string[] = [];

    const activeGoalMap = new Map(activeGoals.map((g) => [g.id, g.weight]));
    const cycleCompMap = new Map(cycleComps.map((c) => [c.competencyId, c.weight]));

    for (const r of saved) {
      if (r.goalId) {
        if (activeGoalMap.has(r.goalId)) byGoal.set(r.goalId, r);
        else staleIds.push(r.id); // goal was cancelled after draft was saved
      } else if (r.competencyId) {
        if (cycleCompMap.has(r.competencyId)) byComp.set(r.competencyId, r);
        else staleIds.push(r.id);
      }
    }

    if (staleIds.length > 0) {
      await tx.perfAppraisalRating.deleteMany({ where: { id: { in: staleIds } } });
    }

    for (const g of activeGoals) {
      const r = byGoal.get(g.id);
      if (!r) {
        throw new BusinessRuleException(
          'INCOMPLETE_RATINGS',
          'Every active goal and cycle competency must be rated before submitting',
          422,
        );
      }
      if (!validRatings.has(r.rating)) {
        throw new BusinessRuleException('INVALID_RATING', `Rating ${r.rating} is outside the company rating scale`, 422);
      }
      await tx.perfAppraisalRating.update({ where: { id: r.id }, data: { weight: g.weight } });
    }

    for (const c of cycleComps) {
      const r = byComp.get(c.competencyId);
      if (!r) {
        throw new BusinessRuleException(
          'INCOMPLETE_RATINGS',
          'Every active goal and cycle competency must be rated before submitting',
          422,
        );
      }
      if (!validRatings.has(r.rating)) {
        throw new BusinessRuleException('INVALID_RATING', `Rating ${r.rating} is outside the company rating scale`, 422);
      }
      await tx.perfAppraisalRating.update({ where: { id: r.id }, data: { weight: c.weight } });
    }

    const score = overallScore(
      activeGoals.map((g) => ({ rating: byGoal.get(g.id)!.rating, weight: g.weight })),
      cycleComps.map((c) => ({ rating: byComp.get(c.competencyId)!.rating, weight: c.weight })),
      appraisal.cycle.goalsShare,
    );
    if (!score) {
      throw new BusinessRuleException('NOTHING_TO_RATE', 'No weighted goals or competencies to score', 422);
    }
    return score;
  }

  // ------------------------------------------------------------------ self assessment

  async saveSelf(ctx: RequestContext, meta: RequestMetadata, id: string, dto: SaveAssessmentDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const actor = await this.actorContext(tx, ctx);
      const a = await tx.perfAppraisal.findFirst({ where: { id }, include: appraisalDetailInclude });
      if (!a) throw notFound('Appraisal');
      if (!actor.own || actor.own.id !== a.employeeId) {
        throw forbidden('Only the employee may edit their self assessment');
      }
      if (a.cycle.status !== 'open') {
        throw new BusinessRuleException('CYCLE_CLOSED', 'Assessments cannot be edited once the cycle is closed', 409);
      }
      if (a.status !== 'draft') {
        throw new BusinessRuleException('INVALID_STATE', 'Self assessment can only be edited while in draft status', 409);
      }

      const res = await tx.perfAppraisal.updateMany({
        where: { id, version: dto.version, status: 'draft' },
        data: {
          selfComment: dto.comment !== undefined ? dto.comment.trim() || null : undefined,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      await this.validateAndReplaceRatings(tx, ctx.companyId, a, 'self', dto.ratings);

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'save_self_assessment',
          entityType: 'appraisal',
          entityId: id,
          after: { ratingsCount: dto.ratings.length },
        }),
      );

      const after = await tx.perfAppraisal.findFirstOrThrow({ where: { id }, include: appraisalDetailInclude });
      return this.detailView(tx, after, this.relation(ctx, actor, after.employee));
    });
  }

  async submitSelf(ctx: RequestContext, meta: RequestMetadata, id: string, dto: VersionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const actor = await this.actorContext(tx, ctx);
      const a = await tx.perfAppraisal.findFirst({ where: { id }, include: appraisalDetailInclude });
      if (!a) throw notFound('Appraisal');
      if (!actor.own || actor.own.id !== a.employeeId) {
        throw forbidden('Only the employee may submit their self assessment');
      }
      if (a.cycle.status !== 'open') {
        throw new BusinessRuleException('CYCLE_CLOSED', 'Assessments cannot be submitted once the cycle is closed', 409);
      }
      if (!canTransition(a.status as AppraisalStatus, 'self_submitted')) {
        throw new BusinessRuleException('INVALID_STATE', 'Self assessment can only be submitted from draft status', 409);
      }

      const selfScore = await this.scoreAndStampSubmission(tx, ctx.companyId, a, 'self');

      const res = await tx.perfAppraisal.updateMany({
        where: { id, version: dto.version, status: 'draft' },
        data: {
          status: 'self_submitted',
          selfScore,
          selfSubmittedAt: new Date(),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      await tx.perfAppraisalHistory.create({
        data: {
          companyId: ctx.companyId,
          appraisalId: id,
          fromStatus: 'draft',
          toStatus: 'self_submitted',
          actorUserId: ctx.userId,
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'submit_self_assessment',
          entityType: 'appraisal',
          entityId: id,
          before: { status: 'draft' },
          after: { status: 'self_submitted', selfScore: selfScore.toFixed(2) },
        }),
      );

      const after = await tx.perfAppraisal.findFirstOrThrow({ where: { id }, include: appraisalDetailInclude });
      return this.detailView(tx, after, this.relation(ctx, actor, after.employee));
    });
  }

  // ------------------------------------------------------------------ manager assessment

  private assertManagerActor(
    ctx: RequestContext,
    actor: Awaited<ReturnType<PerfAppraisalsService['actorContext']>>,
    a: AppraisalDetailRow,
  ): void {
    if (actor.own && actor.own.id === a.employeeId) {
      throw forbidden('You cannot perform a manager assessment on your own appraisal');
    }
    const isDirectManager = actor.canParticipate && actor.reportIds.includes(a.employeeId);
    const isHrManage = actor.canManageHr && inBranchScope(ctx, a.employee.branchId);
    if (!isDirectManager && !isHrManage) {
      if (actor.canManageHr) throw notFound('Appraisal'); // outside branch scope
      throw forbidden('Only the direct manager or HR may complete the manager assessment');
    }
  }

  async saveManager(ctx: RequestContext, meta: RequestMetadata, id: string, dto: SaveAssessmentDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const actor = await this.actorContext(tx, ctx);
      const a = await tx.perfAppraisal.findFirst({ where: { id }, include: appraisalDetailInclude });
      if (!a) throw notFound('Appraisal');
      this.assertManagerActor(ctx, actor, a);

      if (a.cycle.status !== 'open') {
        throw new BusinessRuleException('CYCLE_CLOSED', 'Assessments cannot be edited once the cycle is closed', 409);
      }
      if (a.status !== 'draft' && a.status !== 'self_submitted') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          'Manager assessment can only be edited before it is submitted',
          409,
        );
      }

      const res = await tx.perfAppraisal.updateMany({
        where: { id, version: dto.version, status: { in: ['draft', 'self_submitted'] } },
        data: {
          managerComment: dto.comment !== undefined ? dto.comment.trim() || null : undefined,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      await this.validateAndReplaceRatings(tx, ctx.companyId, a, 'manager', dto.ratings);

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'save_manager_assessment',
          entityType: 'appraisal',
          entityId: id,
          after: { ratingsCount: dto.ratings.length },
        }),
      );

      const after = await tx.perfAppraisal.findFirstOrThrow({ where: { id }, include: appraisalDetailInclude });
      return this.detailView(tx, after, this.relation(ctx, actor, after.employee));
    });
  }

  async submitManager(ctx: RequestContext, meta: RequestMetadata, id: string, dto: VersionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const actor = await this.actorContext(tx, ctx);
      const a = await tx.perfAppraisal.findFirst({ where: { id }, include: appraisalDetailInclude });
      if (!a) throw notFound('Appraisal');
      this.assertManagerActor(ctx, actor, a);

      if (a.cycle.status !== 'open') {
        throw new BusinessRuleException('CYCLE_CLOSED', 'Assessments cannot be submitted once the cycle is closed', 409);
      }
      if (!canTransition(a.status as AppraisalStatus, 'manager_submitted')) {
        throw new BusinessRuleException(
          'INVALID_STATE',
          'Manager assessment can only be submitted after the self assessment is submitted',
          409,
        );
      }

      const managerScore = await this.scoreAndStampSubmission(tx, ctx.companyId, a, 'manager');

      const res = await tx.perfAppraisal.updateMany({
        where: { id, version: dto.version, status: 'self_submitted' },
        data: {
          status: 'manager_submitted',
          managerScore,
          managerSubmittedAt: new Date(),
          managerSubmittedBy: ctx.userId,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      await tx.perfAppraisalHistory.create({
        data: {
          companyId: ctx.companyId,
          appraisalId: id,
          fromStatus: 'self_submitted',
          toStatus: 'manager_submitted',
          actorUserId: ctx.userId,
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'submit_manager_assessment',
          entityType: 'appraisal',
          entityId: id,
          before: { status: 'self_submitted' },
          after: { status: 'manager_submitted', managerScore: managerScore.toFixed(2) },
        }),
      );

      const after = await tx.perfAppraisal.findFirstOrThrow({ where: { id }, include: appraisalDetailInclude });
      return this.detailView(tx, after, this.relation(ctx, actor, after.employee));
    });
  }

  // ------------------------------------------------------------------ calibrate & finalize (HR manage)

  async calibrate(ctx: RequestContext, meta: RequestMetadata, id: string, dto: CalibrateDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const actor = await this.actorContext(tx, ctx);
      const a = await tx.perfAppraisal.findFirst({ where: { id }, include: appraisalDetailInclude });
      if (!a || !inBranchScope(ctx, a.employee.branchId)) throw notFound('Appraisal');
      if (actor.own && actor.own.id === a.employeeId) {
        throw forbidden('You cannot calibrate your own appraisal');
      }
      if (a.cycle.status !== 'open') {
        throw new BusinessRuleException('CYCLE_CLOSED', 'Appraisals cannot be calibrated after the cycle is closed', 409);
      }
      if (!canTransition(a.status as AppraisalStatus, 'calibrated')) {
        throw new BusinessRuleException(
          'INVALID_STATE',
          'An appraisal can only be calibrated after the manager assessment is submitted',
          409,
        );
      }

      const scale = await ensureScale(tx, ctx.companyId);
      const minVal = scale[0]!.value;
      const maxVal = scale[scale.length - 1]!.value;
      const note = dto.note?.trim() || null;

      let calibratedScore: Prisma.Decimal;
      if (dto.score !== undefined) {
        calibratedScore = D(dto.score).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
        if (calibratedScore.lt(minVal) || calibratedScore.gt(maxVal)) {
          throw new BusinessRuleException(
            'SCORE_OUT_OF_RANGE',
            `Calibrated score must be between ${minVal} and ${maxVal}`,
            422,
          );
        }
        const differs = !a.managerScore || !calibratedScore.eq(a.managerScore);
        if (differs && !note) {
          throw new BusinessRuleException(
            'CALIBRATION_NOTE_REQUIRED',
            'A calibration note is required when overriding the manager score',
            422,
          );
        }
      } else {
        calibratedScore = a.managerScore!;
      }

      const res = await tx.perfAppraisal.updateMany({
        where: { id, version: dto.version, status: 'manager_submitted' },
        data: {
          status: 'calibrated',
          calibratedScore,
          calibrationNote: note,
          calibratedAt: new Date(),
          calibratedBy: ctx.userId,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      await tx.perfAppraisalHistory.create({
        data: {
          companyId: ctx.companyId,
          appraisalId: id,
          fromStatus: 'manager_submitted',
          toStatus: 'calibrated',
          actorUserId: ctx.userId,
          note,
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'calibrate_appraisal',
          entityType: 'appraisal',
          entityId: id,
          before: { status: 'manager_submitted', managerScore: a.managerScore?.toFixed(2) ?? null },
          after: { status: 'calibrated', calibratedScore: calibratedScore.toFixed(2), note },
        }),
      );

      const after = await tx.perfAppraisal.findFirstOrThrow({ where: { id }, include: appraisalDetailInclude });
      return this.detailView(tx, after, this.relation(ctx, actor, after.employee));
    });
  }

  async finalize(ctx: RequestContext, meta: RequestMetadata, id: string, dto: FinalizeDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const actor = await this.actorContext(tx, ctx);
      const a = await tx.perfAppraisal.findFirst({ where: { id }, include: appraisalDetailInclude });
      if (!a || !inBranchScope(ctx, a.employee.branchId)) throw notFound('Appraisal');
      if (actor.own && actor.own.id === a.employeeId) {
        throw forbidden('You cannot finalise your own appraisal');
      }
      if (a.cycle.status !== 'open') {
        throw new BusinessRuleException('CYCLE_CLOSED', 'Appraisals cannot be finalised after the cycle is closed', 409);
      }
      if (!canTransition(a.status as AppraisalStatus, 'finalized')) {
        throw new BusinessRuleException('INVALID_STATE', 'An appraisal can only be finalised after calibration', 409);
      }

      const scale = await ensureScale(tx, ctx.companyId);
      const finalScore = a.calibratedScore!;
      const level = nearestLevel(finalScore, scale);
      const summary = dto.summary?.trim() || null;

      const res = await tx.perfAppraisal.updateMany({
        where: { id, version: dto.version, status: 'calibrated' },
        data: {
          status: 'finalized',
          finalScore,
          finalRatingValue: level.value,
          finalRatingLabel: level.label,
          finalSummary: summary,
          finalizedAt: new Date(),
          finalizedBy: ctx.userId,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      await tx.perfAppraisalHistory.create({
        data: {
          companyId: ctx.companyId,
          appraisalId: id,
          fromStatus: 'calibrated',
          toStatus: 'finalized',
          actorUserId: ctx.userId,
          note: summary,
        },
      });

      if (a.employee.userId) {
        await this.notifications.notifyInTx(tx, {
          companyId: ctx.companyId,
          userId: a.employee.userId,
          type: 'performance.appraisal_finalized',
          vars: { cycleName: a.cycle.name, appraisalNo: a.appraisalNo },
          data: { appraisalId: a.id, cycleId: a.cycleId },
        });
      }

      await this.outbox.publishInTx(tx, {
        companyId: ctx.companyId,
        type: 'performance.appraisal_finalized',
        payload: {
          appraisalId: a.id,
          appraisalNo: a.appraisalNo,
          cycleId: a.cycleId,
          cycleName: a.cycle.name,
          employeeId: a.employeeId,
          finalScore: finalScore.toFixed(2),
          finalRatingValue: level.value,
          finalRatingLabel: level.label,
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'finalize_appraisal',
          entityType: 'appraisal',
          entityId: id,
          before: { status: 'calibrated' },
          after: {
            status: 'finalized',
            finalScore: finalScore.toFixed(2),
            finalRatingValue: level.value,
            finalRatingLabel: level.label,
          },
        }),
      );

      const after = await tx.perfAppraisal.findFirstOrThrow({ where: { id }, include: appraisalDetailInclude });
      return this.detailView(tx, after, this.relation(ctx, actor, after.employee));
    });
  }

  // ------------------------------------------------------------------ acknowledge (employee only)

  async acknowledge(ctx: RequestContext, meta: RequestMetadata, id: string, dto: AcknowledgeDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const actor = await this.actorContext(tx, ctx);
      const a = await tx.perfAppraisal.findFirst({ where: { id }, include: appraisalDetailInclude });
      if (!a) throw notFound('Appraisal');
      if (!actor.own || actor.own.id !== a.employeeId) {
        throw forbidden('Only the employee may acknowledge their appraisal');
      }
      if (!canTransition(a.status as AppraisalStatus, 'acknowledged')) {
        throw new BusinessRuleException('INVALID_STATE', 'Only a finalised appraisal can be acknowledged', 409);
      }

      const comment = dto.comment?.trim() || null;
      const res = await tx.perfAppraisal.updateMany({
        where: { id, version: dto.version, status: 'finalized' },
        data: {
          status: 'acknowledged',
          acknowledgedAt: new Date(),
          ackComment: comment,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      await tx.perfAppraisalHistory.create({
        data: {
          companyId: ctx.companyId,
          appraisalId: id,
          fromStatus: 'finalized',
          toStatus: 'acknowledged',
          actorUserId: ctx.userId,
          note: comment,
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'acknowledge_appraisal',
          entityType: 'appraisal',
          entityId: id,
          before: { status: 'finalized' },
          after: { status: 'acknowledged' },
        }),
      );

      const after = await tx.perfAppraisal.findFirstOrThrow({ where: { id }, include: appraisalDetailInclude });
      return this.detailView(tx, after, this.relation(ctx, actor, after.employee));
    });
  }

  // ------------------------------------------------------------------ due reminders (scheduled job & HR trigger)

  /**
   * Sends due-date reminders for open cycles in `companyId` respecting `performance.reminderLeadDays`
   * and `performance.reminderIntervalDays`. Intended for a nightly scheduled job and HR manual trigger.
   */
  async sendDueRemindersForCompany(companyId: string): Promise<{ selfRemindersSent: number; managerRemindersSent: number }> {
    return this.prisma.withTenant({ companyId }, async (tx) => {
      const leadDays = await this.settings.getInTx<number>(tx, companyId, 'performance.reminderLeadDays');
      const intervalDays = await this.settings.getInTx<number>(tx, companyId, 'performance.reminderIntervalDays');
      const today = await companyToday(tx, companyId);
      const cutoff = parseDate(addDaysIso(today, leadDays), 'cutoff');
      const now = new Date();
      const minIntervalMs = intervalDays * 86_400_000;

      const cycles = await tx.perfCycle.findMany({
        where: {
          status: 'open',
          OR: [{ selfDueDate: { not: null } }, { managerDueDate: { not: null } }],
        },
        select: { id: true, name: true, selfDueDate: true, managerDueDate: true },
      });

      let selfRemindersSent = 0;
      let managerRemindersSent = 0;

      for (const cycle of cycles) {
        if (cycle.selfDueDate && cycle.selfDueDate <= cutoff) {
          const drafts = await tx.perfAppraisal.findMany({
            where: { cycleId: cycle.id, status: 'draft' },
            select: {
              id: true,
              appraisalNo: true,
              selfRemindedAt: true,
              employee: { select: { userId: true, status: true } },
            },
          });
          for (const a of drafts) {
            if (!a.employee.userId || !LIVE.includes(a.employee.status)) continue;
            if (a.selfRemindedAt && now.getTime() - a.selfRemindedAt.getTime() < minIntervalMs) continue;
            await this.notifications.notifyInTx(tx, {
              companyId,
              userId: a.employee.userId,
              type: 'performance.self_assessment_due',
              vars: { cycleName: cycle.name, appraisalNo: a.appraisalNo, dueDate: iso(cycle.selfDueDate) },
              data: { appraisalId: a.id, cycleId: cycle.id },
            });
            await tx.perfAppraisal.update({ where: { id: a.id }, data: { selfRemindedAt: now } });
            selfRemindersSent++;
          }
        }

        if (cycle.managerDueDate && cycle.managerDueDate <= cutoff) {
          const awaitingManager = await tx.perfAppraisal.findMany({
            where: { cycleId: cycle.id, status: 'self_submitted' },
            select: {
              id: true,
              appraisalNo: true,
              managerRemindedAt: true,
              employee: {
                select: {
                  firstName: true,
                  lastName: true,
                  status: true,
                  manager: { select: { userId: true, status: true } },
                },
              },
            },
          });
          for (const a of awaitingManager) {
            const mgr = a.employee.manager;
            if (!mgr?.userId || !LIVE.includes(mgr.status)) continue;
            if (a.managerRemindedAt && now.getTime() - a.managerRemindedAt.getTime() < minIntervalMs) continue;
            await this.notifications.notifyInTx(tx, {
              companyId,
              userId: mgr.userId,
              type: 'performance.manager_assessment_due',
              vars: {
                employeeName: fullName(a.employee),
                cycleName: cycle.name,
                appraisalNo: a.appraisalNo,
                dueDate: iso(cycle.managerDueDate),
              },
              data: { appraisalId: a.id, cycleId: cycle.id },
            });
            await tx.perfAppraisal.update({ where: { id: a.id }, data: { managerRemindedAt: now } });
            managerRemindersSent++;
          }
        }
      }

      return { selfRemindersSent, managerRemindersSent };
    });
  }

  async sendDueReminders(ctx: RequestContext, meta: RequestMetadata) {
    const result = await this.sendDueRemindersForCompany(ctx.companyId);
    await this.prisma.withTenant(toTenant(ctx), (tx) =>
      this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'send_due_reminders',
          entityType: 'company',
          entityId: ctx.companyId,
          after: result,
        }),
      ),
    );
    return result;
  }
}
