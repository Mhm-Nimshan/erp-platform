import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, PageQueryDto, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { EmployeesService } from '../employees/employees.service';
import { NotificationsService } from '../notifications/notifications.service';
import { notFound } from '../rbac/guards';
import { SettingsService } from '../settings/settings.service';
import { ListFeedbackDto, RequestFeedbackDto, SubmitFeedbackDto } from './dto/performance.dto';
import {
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
import { anonymousOrderKey } from './performance.logic';

const empBriefSelect = {
  id: true,
  employeeNo: true,
  firstName: true,
  lastName: true,
  branchId: true,
  userId: true,
  status: true,
} satisfies Prisma.EmployeeSelect;

const feedbackInclude = {
  cycle: { select: { id: true, name: true, status: true } },
  subject: { select: empBriefSelect },
  reviewer: { select: empBriefSelect },
} satisfies Prisma.PerfFeedbackInclude;

type FeedbackRow = Prisma.PerfFeedbackGetPayload<{ include: typeof feedbackInclude }>;

const person = (e: { id: string; employeeNo: string; firstName: string; lastName: string }) => ({
  id: e.id,
  employeeNo: e.employeeNo,
  fullName: fullName(e),
});

/** Reviewer's own view or named feedback view. */
const namedView = (f: FeedbackRow) => ({
  id: f.id as string | null,
  cycle: { id: f.cycle.id, name: f.cycle.name, status: f.cycle.status },
  subject: person(f.subject),
  reviewer: person(f.reviewer) as ReturnType<typeof person> | null,
  isAnonymous: f.isAnonymous,
  status: f.status,
  dueDate: iso(f.dueDate),
  rating: f.rating,
  strengths: f.strengths,
  improvements: f.improvements,
  respondedAt: f.respondedAt as Date | null,
  createdAt: f.createdAt as Date | null,
});

/** Anonymised view: strips row ID, reviewer identity, and timestamps so authorship cannot be inferred. */
const anonymisedView = (f: FeedbackRow) => ({
  id: null as string | null,
  cycle: { id: f.cycle.id, name: f.cycle.name, status: f.cycle.status },
  subject: person(f.subject),
  reviewer: null as ReturnType<typeof person> | null,
  isAnonymous: true,
  status: 'submitted' as string,
  dueDate: null as string | null,
  rating: f.rating,
  strengths: f.strengths,
  improvements: f.improvements,
  respondedAt: null as Date | null,
  createdAt: null as Date | null,
});

/** 360-degree peer/colleague feedback with strict anonymity threshold and identity stripping. */
@Injectable()
export class PerfFeedbackService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly employees: EmployeesService,
    private readonly notifications: NotificationsService,
    private readonly settings: SettingsService,
  ) {}

  private async actorContext(tx: Tx, ctx: RequestContext) {
    const canViewHr = ctx.permissions.has('performance.view');
    const canManageHr = ctx.permissions.has('performance.manage');
    const canParticipate = ctx.permissions.has('performance.participate');
    if (!canViewHr && !canManageHr && !canParticipate) throw forbidden();
    const own = await ownEmployee(tx, ctx);
    const reportIds = own && canParticipate ? await this.employees.directReportIds(tx, own.id) : [];
    return { canViewHr, canManageHr, canParticipate, own, reportIds };
  }

  // ------------------------------------------------------------------ request

  async request(ctx: RequestContext, meta: RequestMetadata, dto: RequestFeedbackDto) {
    const dueDate = dto.dueDate ? parseDate(dto.dueDate, 'dueDate') : null;
    const isAnonymous = !!dto.anonymous;

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const actor = await this.actorContext(tx, ctx);
      if (!actor.canParticipate && !actor.canManageHr) throw forbidden();

      const cycle = await tx.perfCycle.findFirst({ where: { id: dto.cycleId }, select: { id: true, name: true, status: true } });
      if (!cycle) throw notFound('Cycle');
      if (cycle.status !== 'open') {
        throw new BusinessRuleException('INVALID_STATE', 'Feedback can only be requested for an open cycle', 409);
      }

      let subjectId: string;
      if (!dto.subjectEmployeeId || dto.subjectEmployeeId === actor.own?.id) {
        if (!actor.own) throw new BusinessRuleException('NO_EMPLOYEE_RECORD', 'No employee record is linked to your login', 404);
        subjectId = actor.own.id;
      } else {
        const emp = await tx.employee.findFirst({ where: { id: dto.subjectEmployeeId }, select: { id: true, branchId: true } });
        if (!emp) throw notFound('Employee');
        const isReport = actor.canParticipate && actor.reportIds.includes(emp.id);
        const isHrAllowed = actor.canManageHr && inBranchScope(ctx, emp.branchId);
        if (!isReport && !isHrAllowed) {
          if (actor.canManageHr) throw notFound('Employee');
          throw forbidden('You can only request feedback for yourself or your direct reports');
        }
        subjectId = emp.id;
      }

      const subject = await tx.employee.findFirst({ where: { id: subjectId }, select: empBriefSelect });
      if (!subject) throw notFound('Employee');
      if (!LIVE.includes(subject.status)) {
        throw new BusinessRuleException('EMPLOYEE_INACTIVE', 'Feedback cannot be requested for an inactive employee', 422);
      }

      if (dto.reviewerEmployeeIds.includes(subject.id)) {
        throw new BusinessRuleException('SELF_FEEDBACK_NOT_ALLOWED', 'An employee cannot be asked to review themselves', 422);
      }

      const reviewers = await tx.employee.findMany({
        where: { id: { in: dto.reviewerEmployeeIds }, status: { in: LIVE } },
        select: empBriefSelect,
      });
      if (reviewers.length !== dto.reviewerEmployeeIds.length) {
        throw new BusinessRuleException('REVIEWER_NOT_FOUND', 'One or more reviewers were not found or are inactive', 422);
      }

      const existing = await tx.perfFeedback.findMany({
        where: { cycleId: cycle.id, subjectEmployeeId: subject.id, reviewerEmployeeId: { in: dto.reviewerEmployeeIds } },
        select: { reviewerEmployeeId: true },
      });
      if (existing.length > 0) {
        throw new BusinessRuleException(
          'DUPLICATE_FEEDBACK_REQUEST',
          'Feedback has already been requested from one or more of these reviewers in this cycle',
          409,
        );
      }

      const requester = await tx.user.findUnique({ where: { id: ctx.userId }, select: { fullName: true } });
      const requesterName = requester?.fullName ?? 'A colleague';
      const anonymityNote = isAnonymous
        ? 'Your response will be kept anonymous.'
        : 'Your name will be shown with your response.';

      const reviewerMap = new Map(reviewers.map((r) => [r.id, r]));
      const created: FeedbackRow[] = [];

      for (const reviewerId of dto.reviewerEmployeeIds) {
        const rev = reviewerMap.get(reviewerId)!;
        const row = await tx.perfFeedback.create({
          data: {
            companyId: ctx.companyId,
            cycleId: cycle.id,
            subjectEmployeeId: subject.id,
            reviewerEmployeeId: rev.id,
            requestedByUserId: ctx.userId,
            isAnonymous,
            status: 'requested',
            dueDate,
          },
          include: feedbackInclude,
        });
        created.push(row);

        if (rev.userId) {
          await this.notifications.notifyInTx(tx, {
            companyId: ctx.companyId,
            userId: rev.userId,
            type: 'performance.feedback_requested',
            vars: {
              subjectName: fullName(subject),
              requesterName,
              cycleName: cycle.name,
              anonymityNote,
            },
            data: { feedbackId: row.id, cycleId: cycle.id, subjectEmployeeId: subject.id },
          });
        }
      }

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'request_feedback',
          entityType: 'feedback',
          entityId: cycle.id,
          after: {
            cycleId: cycle.id,
            subjectEmployeeId: subject.id,
            count: created.length,
            isAnonymous,
          },
        }),
      );

      return created.map((row) => ({
        id: isAnonymous ? null : row.id,
        cycleId: row.cycleId,
        subjectEmployeeId: row.subjectEmployeeId,
        reviewer: person(row.reviewer),
        isAnonymous: row.isAnonymous,
        status: row.status,
        dueDate: iso(row.dueDate),
      }));
    });
  }

  // ------------------------------------------------------------------ respond (reviewer only)

  async submit(ctx: RequestContext, meta: RequestMetadata, id: string, dto: SubmitFeedbackDto) {
    const strengths = dto.strengths?.trim() || null;
    const improvements = dto.improvements?.trim() || null;
    if (dto.rating === undefined && !strengths && !improvements) {
      throw invalid('rating', 'provide a rating, strengths, or improvements');
    }

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const own = await ownEmployee(tx, ctx);
      if (!own) throw new BusinessRuleException('NO_EMPLOYEE_RECORD', 'No employee record is linked to your login', 404);

      const row = await tx.perfFeedback.findFirst({ where: { id }, include: feedbackInclude });
      if (!row) throw notFound('Feedback request');
      if (row.reviewerEmployeeId !== own.id) {
        throw forbidden('Only the assigned reviewer can submit this feedback');
      }
      if (row.cycle.status !== 'open') {
        throw new BusinessRuleException('CYCLE_CLOSED', 'Feedback cannot be submitted after the cycle is closed', 409);
      }
      if (row.status !== 'requested') {
        throw new BusinessRuleException('INVALID_STATE', 'This feedback request has already been answered or declined', 409);
      }

      if (dto.rating !== undefined) {
        const scale = await ensureScale(tx, ctx.companyId);
        const validValues = new Set(scale.map((l) => l.value));
        if (!validValues.has(dto.rating)) {
          throw new BusinessRuleException(
            'INVALID_RATING',
            `Rating ${dto.rating} is outside the company rating scale (1..${scale.length})`,
            422,
          );
        }
      }

      const res = await tx.perfFeedback.updateMany({
        where: { id, status: 'requested' },
        data: {
          status: 'submitted',
          rating: dto.rating ?? null,
          strengths,
          improvements,
          respondedAt: new Date(),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) {
        throw new BusinessRuleException('INVALID_STATE', 'This feedback request has already been answered or declined', 409);
      }

      const after = await tx.perfFeedback.findFirstOrThrow({ where: { id }, include: feedbackInclude });

      // Never place anonymous feedback text or rating into audit logs (protects anonymity from audit.view).
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'submit_feedback',
          entityType: 'feedback',
          entityId: row.isAnonymous ? row.cycleId : id,
          after: {
            cycleId: row.cycleId,
            subjectEmployeeId: row.subjectEmployeeId,
            isAnonymous: row.isAnonymous,
            status: 'submitted',
          },
        }),
      );

      return namedView(after);
    });
  }

  async decline(ctx: RequestContext, meta: RequestMetadata, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const own = await ownEmployee(tx, ctx);
      if (!own) throw new BusinessRuleException('NO_EMPLOYEE_RECORD', 'No employee record is linked to your login', 404);

      const row = await tx.perfFeedback.findFirst({ where: { id }, include: feedbackInclude });
      if (!row) throw notFound('Feedback request');
      if (row.reviewerEmployeeId !== own.id) {
        throw forbidden('Only the assigned reviewer can decline this feedback');
      }
      if (row.status !== 'requested') {
        throw new BusinessRuleException('INVALID_STATE', 'This feedback request has already been answered or declined', 409);
      }

      const res = await tx.perfFeedback.updateMany({
        where: { id, status: 'requested' },
        data: { status: 'declined', respondedAt: new Date(), version: { increment: 1 } },
      });
      if (res.count === 0) {
        throw new BusinessRuleException('INVALID_STATE', 'This feedback request has already been answered or declined', 409);
      }

      const after = await tx.perfFeedback.findFirstOrThrow({ where: { id }, include: feedbackInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'decline_feedback',
          entityType: 'feedback',
          entityId: row.isAnonymous ? row.cycleId : id,
          after: {
            cycleId: row.cycleId,
            subjectEmployeeId: row.subjectEmployeeId,
            isAnonymous: row.isAnonymous,
            status: 'declined',
          },
        }),
      );
      return namedView(after);
    });
  }

  // ------------------------------------------------------------------ list & view

  /** Feedback requests assigned to the signed-in employee to answer. */
  async listAssigned(ctx: RequestContext, q: PageQueryDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const own = await ownEmployee(tx, ctx);
      if (!own) return toPage([], 0, q);
      const where: Prisma.PerfFeedbackWhereInput = { reviewerEmployeeId: own.id };
      const items = await tx.perfFeedback.findMany({
        where,
        include: feedbackInclude,
        orderBy: buildOrderBy(q.sort, ['createdAt', 'dueDate', 'status'], '-createdAt'),
        ...pageArgs(q),
      });
      return toPage(items.map(namedView), await tx.perfFeedback.count({ where }), q);
    });
  }

  /**
   * Lists feedback about subjects in the caller's scope with strict anonymity enforcement:
   * - Named feedback is returned normally.
   * - Anonymous feedback is hidden completely until a (cycle, subject) pair has at least
   *   `performance.anonymousMinResponses` submitted anonymous responses.
   * - Once visible, anonymous responses are stripped of row ID, reviewer identity, and timestamps,
   *   and sorted deterministically by `anonymousOrderKey` so order leaks nothing.
   */
  async list(ctx: RequestContext, q: ListFeedbackDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const actor = await this.actorContext(tx, ctx);
      const hr = actor.canViewHr || actor.canManageHr;

      const scopeFilter: Prisma.PerfFeedbackWhereInput = hr
        ? ctx.branchIds
          ? { subject: { branchId: { in: [...ctx.branchIds] } } }
          : {}
        : { subjectEmployeeId: { in: actor.own ? [actor.own.id, ...actor.reportIds] : [NO_ID] } };

      const where: Prisma.PerfFeedbackWhereInput = {
        AND: [
          scopeFilter,
          {
            ...(q.cycleId ? { cycleId: q.cycleId } : {}),
            ...(q.subjectEmployeeId ? { subjectEmployeeId: q.subjectEmployeeId } : {}),
          },
        ],
      };

      const minResponses = await this.settings.getInTx<number>(tx, ctx.companyId, 'performance.anonymousMinResponses');
      const allRows = await tx.perfFeedback.findMany({
        where,
        include: feedbackInclude,
        orderBy: { createdAt: 'desc' },
      });

      const named: ReturnType<typeof namedView>[] = [];
      const anonGroups = new Map<string, FeedbackRow[]>();

      for (const row of allRows) {
        if (!row.isAnonymous) {
          named.push(namedView(row));
        } else if (row.status === 'submitted') {
          const key = `${row.cycleId}:${row.subjectEmployeeId}`;
          const list = anonGroups.get(key) ?? [];
          list.push(row);
          anonGroups.set(key, list);
        }
        // Pending or declined anonymous rows are never exposed here so participation cannot be inferred.
      }

      const anonVisible: ReturnType<typeof anonymisedView>[] = [];
      for (const [salt, group] of anonGroups.entries()) {
        if (group.length < minResponses) continue;
        const sorted = [...group].sort((a, b) => {
          const ka = anonymousOrderKey(`${a.rating ?? ''}|${a.strengths ?? ''}|${a.improvements ?? ''}`, salt);
          const kb = anonymousOrderKey(`${b.rating ?? ''}|${b.strengths ?? ''}|${b.improvements ?? ''}`, salt);
          return ka.localeCompare(kb);
        });
        for (const r of sorted) anonVisible.push(anonymisedView(r));
      }

      const combined = [...named, ...anonVisible];
      const { skip, take } = pageArgs(q);
      return toPage(combined.slice(skip, skip + take), combined.length, q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const actor = await this.actorContext(tx, ctx);
      const row = await tx.perfFeedback.findFirst({ where: { id }, include: feedbackInclude });
      if (!row) throw notFound('Feedback');

      // The reviewer can always view their own assignment.
      if (actor.own && row.reviewerEmployeeId === actor.own.id) return namedView(row);

      // Anonymous feedback is never directly addressable by row ID for non-reviewers.
      if (row.isAnonymous) throw notFound('Feedback');

      const hr = (actor.canViewHr || actor.canManageHr) && inBranchScope(ctx, row.subject.branchId);
      const subjectOrManager =
        actor.canParticipate &&
        ((actor.own && row.subjectEmployeeId === actor.own.id) || actor.reportIds.includes(row.subjectEmployeeId));

      if (!hr && !subjectOrManager) throw notFound('Feedback');
      return namedView(row);
    });
  }
}
