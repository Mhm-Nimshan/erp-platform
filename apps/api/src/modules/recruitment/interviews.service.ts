import { ForbiddenException, Injectable } from '@nestjs/common';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { notFound, versionMismatch } from '../rbac/guards';
import {
  CreateInterviewDto,
  InterviewActionDto,
  ListInterviewsDto,
  SaveFeedbackDto,
  SubmitFeedbackDto,
  UpdateInterviewDto,
} from './dto/recruitment.dto';
import {
  FeedbackRecommendation,
  FeedbackStatus,
  InterviewMode,
  InterviewStatus,
  parseCalendarDate,
  parseOffsetTimestamp,
  validationError,
} from './recruitment.logic';

type Tx = Prisma.TransactionClient;

const LIVE_EMP = ['active', 'suspended'];

const interviewInclude = {
  application: {
    select: {
      id: true,
      status: true,
      candidate: { select: { id: true, firstName: true, lastName: true } },
      vacancy: { select: { id: true, vacancyNo: true, title: true, branchId: true } },
    },
  },
  panel: true,
  feedback: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.InterviewInclude;
type InterviewRow = Prisma.InterviewGetPayload<{ include: typeof interviewInclude }>;
type FeedbackRow = Prisma.InterviewFeedbackGetPayload<object>;

interface EmpInfo {
  id: string;
  employeeNo: string;
  fullName: string;
  userId: string | null;
}

@Injectable()
export class InterviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private branchScope(ctx: RequestContext): Prisma.InterviewWhereInput {
    return {
      companyId: ctx.companyId,
      ...(ctx.branchIds ? { application: { vacancy: { branchId: { in: [...ctx.branchIds] } } } } : {}),
    };
  }

  private async loadEmployees(tx: Tx, companyId: string, employeeIds: readonly string[]): Promise<Map<string, EmpInfo>> {
    const ids = [...new Set(employeeIds)];
    if (ids.length === 0) return new Map();
    const rows = await tx.employee.findMany({
      where: { companyId, id: { in: ids } },
      select: { id: true, employeeNo: true, firstName: true, lastName: true, userId: true },
    });
    return new Map(
      rows.map((e) => [e.id, { id: e.id, employeeNo: e.employeeNo, fullName: `${e.firstName} ${e.lastName}`, userId: e.userId }]),
    );
  }

  private feedbackView(f: FeedbackRow, emps: Map<string, EmpInfo>) {
    const emp = emps.get(f.interviewerId);
    return {
      id: f.id,
      interviewId: f.interviewId,
      interviewerId: f.interviewerId,
      interviewer: emp ? { id: emp.id, employeeNo: emp.employeeNo, fullName: emp.fullName } : null,
      rating: f.rating,
      recommendation: f.recommendation as FeedbackRecommendation,
      comments: f.comments,
      status: f.status as FeedbackStatus,
      submittedAt: f.submittedAt,
      version: f.version,
      createdAt: f.createdAt,
      updatedAt: f.updatedAt,
    };
  }

  private view(i: InterviewRow, emps: Map<string, EmpInfo>) {
    return {
      id: i.id,
      applicationId: i.applicationId,
      candidate: {
        id: i.application.candidate.id,
        fullName: `${i.application.candidate.firstName} ${i.application.candidate.lastName}`,
      },
      vacancy: {
        id: i.application.vacancy.id,
        vacancyNo: i.application.vacancy.vacancyNo,
        title: i.application.vacancy.title,
        branchId: i.application.vacancy.branchId,
      },
      scheduledAt: i.scheduledAt,
      durationMinutes: i.durationMinutes,
      mode: i.mode as InterviewMode,
      location: i.location,
      status: i.status as InterviewStatus,
      panel: i.panel.map((p) => {
        const emp = emps.get(p.employeeId);
        return {
          employeeId: p.employeeId,
          employeeNo: emp?.employeeNo ?? null,
          fullName: emp?.fullName ?? null,
        };
      }),
      feedbackCount: i.feedback.length,
      submittedFeedbackCount: i.feedback.filter((f) => f.status === 'submitted').length,
      version: i.version,
      createdBy: i.createdBy,
      createdAt: i.createdAt,
      updatedAt: i.updatedAt,
    };
  }

  private async load(tx: Tx, ctx: RequestContext, id: string): Promise<InterviewRow> {
    const i = await tx.interview.findFirst({ where: { id, ...this.branchScope(ctx) }, include: interviewInclude });
    if (!i) throw notFound('Interview');
    return i;
  }

  private async assertPanelEmployees(tx: Tx, companyId: string, employeeIds: readonly string[]): Promise<EmpInfo[]> {
    const uniqueIds = [...new Set(employeeIds)];
    const rows = await tx.employee.findMany({
      where: { companyId, id: { in: uniqueIds }, status: { in: LIVE_EMP } },
      select: { id: true, employeeNo: true, firstName: true, lastName: true, userId: true },
    });
    if (rows.length !== uniqueIds.length) {
      throw new BusinessRuleException('PANEL_MEMBER_NOT_FOUND', 'One or more panel members were not found or are inactive', 422);
    }
    return rows.map((e) => ({ id: e.id, employeeNo: e.employeeNo, fullName: `${e.firstName} ${e.lastName}`, userId: e.userId }));
  }

  private async notifyPanel(
    tx: Tx,
    companyId: string,
    type: 'recruitment.interview_scheduled' | 'recruitment.interview_cancelled',
    interview: InterviewRow,
    members: readonly EmpInfo[],
  ): Promise<void> {
    const candidateName = `${interview.application.candidate.firstName} ${interview.application.candidate.lastName}`;
    const scheduledAt = interview.scheduledAt.toISOString();
    for (const m of members) {
      if (!m.userId) continue;
      await this.notifications.notifyInTx(tx, {
        companyId,
        userId: m.userId,
        type,
        vars: {
          candidateName,
          vacancyTitle: interview.application.vacancy.title,
          scheduledAt,
          mode: interview.mode,
          location: interview.location ?? 'TBD',
        },
        data: { interviewId: interview.id, applicationId: interview.applicationId, vacancyId: interview.application.vacancy.id },
      });
    }
  }

  private async ownEmployee(tx: Tx, ctx: RequestContext): Promise<EmpInfo> {
    const e = await tx.employee.findFirst({
      where: { userId: ctx.userId, companyId: ctx.companyId },
      select: { id: true, employeeNo: true, firstName: true, lastName: true, userId: true },
    });
    if (!e) throw new BusinessRuleException('NO_EMPLOYEE_RECORD', 'No employee record is linked to your login', 404);
    return { id: e.id, employeeNo: e.employeeNo, fullName: `${e.firstName} ${e.lastName}`, userId: e.userId };
  }

  // ------------------------------------------------------------------ queries

  async list(ctx: RequestContext, q: ListInterviewsDto) {
    const fromDate = q.from ? parseCalendarDate(q.from, 'from') : undefined;
    const toDateEnd = q.to ? new Date(parseCalendarDate(q.to, 'to').getTime() + 86_400_000 - 1) : undefined;
    const where: Prisma.InterviewWhereInput = {
      AND: [
        this.branchScope(ctx),
        {
          ...(q.applicationId ? { applicationId: q.applicationId } : {}),
          ...(q.vacancyId ? { application: { vacancyId: q.vacancyId } } : {}),
          ...(q.status ? { status: q.status } : {}),
          ...(fromDate || toDateEnd
            ? { scheduledAt: { ...(fromDate ? { gte: fromDate } : {}), ...(toDateEnd ? { lte: toDateEnd } : {}) } }
            : {}),
        },
      ],
    };
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const items = await tx.interview.findMany({
        where,
        include: interviewInclude,
        orderBy: buildOrderBy(q.sort, ['scheduledAt', 'createdAt', 'status'], 'scheduledAt'),
        ...pageArgs(q),
      });
      const total = await tx.interview.count({ where });
      const empIds = items.flatMap((i) => [...i.panel.map((p) => p.employeeId), ...i.feedback.map((f) => f.interviewerId)]);
      const emps = await this.loadEmployees(tx, ctx.companyId, empIds);
      return toPage(items.map((i) => this.view(i, emps)), total, q);
    });
  }

  /** Interviews assigned to the signed-in employee as a panel member (uses `recruitment.interview`). */
  async listMine(ctx: RequestContext, q: ListInterviewsDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const me = await this.ownEmployee(tx, ctx);
      const where: Prisma.InterviewWhereInput = {
        companyId: ctx.companyId,
        panel: { some: { employeeId: me.id } },
        ...(q.status ? { status: q.status } : {}),
        ...(q.applicationId ? { applicationId: q.applicationId } : {}),
      };
      const items = await tx.interview.findMany({
        where,
        include: interviewInclude,
        orderBy: buildOrderBy(q.sort, ['scheduledAt', 'createdAt', 'status'], 'scheduledAt'),
        ...pageArgs(q),
      });
      const total = await tx.interview.count({ where });
      const empIds = items.flatMap((i) => [...i.panel.map((p) => p.employeeId), me.id]);
      const emps = await this.loadEmployees(tx, ctx.companyId, empIds);
      return toPage(
        items.map((i) => {
          const mine = i.feedback.find((f) => f.interviewerId === me.id);
          return { ...this.view(i, emps), myFeedback: mine ? this.feedbackView(mine, emps) : null };
        }),
        total,
        q,
      );
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const i = await this.load(tx, ctx, id);
      const emps = await this.loadEmployees(tx, ctx.companyId, [
        ...i.panel.map((p) => p.employeeId),
        ...i.feedback.map((f) => f.interviewerId),
      ]);
      return {
        ...this.view(i, emps),
        feedback: i.feedback.map((f) => this.feedbackView(f, emps)),
      };
    });
  }

  async listFeedback(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const i = await this.load(tx, ctx, id);
      const emps = await this.loadEmployees(tx, ctx.companyId, i.feedback.map((f) => f.interviewerId));
      return i.feedback.map((f) => this.feedbackView(f, emps));
    });
  }

  // ------------------------------------------------------------------ mutations

  async schedule(ctx: RequestContext, meta: RequestMetadata, dto: CreateInterviewDto) {
    const scheduledAt = parseOffsetTimestamp(dto.scheduledAt, 'scheduledAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const app = await tx.recruitmentApplication.findFirst({
        where: {
          id: dto.applicationId,
          companyId: ctx.companyId,
          ...(ctx.branchIds ? { vacancy: { branchId: { in: [...ctx.branchIds] } } } : {}),
        },
        select: { id: true, status: true },
      });
      if (!app) throw notFound('Application');
      if (app.status !== 'active') {
        throw new BusinessRuleException('APPLICATION_CLOSED', `Cannot schedule an interview for a ${app.status} application`, 409);
      }

      const panelMembers = await this.assertPanelEmployees(tx, ctx.companyId, dto.panelEmployeeIds);
      const created = await tx.interview.create({
        data: {
          companyId: ctx.companyId,
          applicationId: dto.applicationId,
          scheduledAt,
          durationMinutes: dto.durationMinutes,
          mode: dto.mode,
          location: dto.location?.trim() || null,
          status: 'scheduled',
          createdBy: ctx.userId,
          panel: {
            create: panelMembers.map((m) => ({ companyId: ctx.companyId, employeeId: m.id })),
          },
        },
        include: interviewInclude,
      });

      await this.notifyPanel(tx, ctx.companyId, 'recruitment.interview_scheduled', created, panelMembers);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'recruitment',
          action: 'interview_schedule',
          entityType: 'interview',
          entityId: created.id,
          after: {
            applicationId: created.applicationId,
            scheduledAt: created.scheduledAt.toISOString(),
            durationMinutes: created.durationMinutes,
            mode: created.mode,
            panelCount: panelMembers.length,
          },
        }),
      );
      const emps = new Map(panelMembers.map((m) => [m.id, m]));
      return this.view(created, emps);
    });
  }

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateInterviewDto) {
    const scheduledAt = dto.scheduledAt !== undefined ? parseOffsetTimestamp(dto.scheduledAt, 'scheduledAt') : undefined;
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      if (before.status !== 'scheduled') {
        throw new BusinessRuleException('INVALID_STATE', `A ${before.status} interview cannot be edited`, 409);
      }

      let nextPanelMembers: EmpInfo[] | null = null;
      if (dto.panelEmployeeIds !== undefined) {
        nextPanelMembers = await this.assertPanelEmployees(tx, ctx.companyId, dto.panelEmployeeIds);
        const nextSet = new Set(nextPanelMembers.map((m) => m.id));
        const removedWithFeedback = before.feedback.find((f) => !nextSet.has(f.interviewerId));
        if (removedWithFeedback) {
          throw new BusinessRuleException(
            'PANEL_MEMBER_HAS_FEEDBACK',
            'Cannot remove a panel member who has already recorded feedback',
            409,
          );
        }
      }

      const res = await tx.interview.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version, status: 'scheduled' },
        data: {
          scheduledAt,
          durationMinutes: dto.durationMinutes,
          mode: dto.mode,
          location: dto.location === undefined ? undefined : dto.location?.trim() || null,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      const oldPanelSet = new Set(before.panel.map((p) => p.employeeId));
      if (nextPanelMembers) {
        await tx.interviewPanelMember.deleteMany({ where: { companyId: ctx.companyId, interviewId: id } });
        await tx.interviewPanelMember.createMany({
          data: nextPanelMembers.map((m) => ({ companyId: ctx.companyId, interviewId: id, employeeId: m.id })),
        });
      }

      const after = await tx.interview.findUniqueOrThrow({ where: { id }, include: interviewInclude });
      const emps = await this.loadEmployees(
        tx,
        ctx.companyId,
        after.panel.map((p) => p.employeeId),
      );

      const scheduleChanged =
        scheduledAt !== undefined || dto.durationMinutes !== undefined || dto.mode !== undefined || dto.location !== undefined;
      if (scheduleChanged) {
        await this.notifyPanel(tx, ctx.companyId, 'recruitment.interview_scheduled', after, [...emps.values()]);
      } else if (nextPanelMembers) {
        const added = nextPanelMembers.filter((m) => !oldPanelSet.has(m.id));
        if (added.length > 0) {
          await this.notifyPanel(tx, ctx.companyId, 'recruitment.interview_scheduled', after, added);
        }
      }

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'recruitment',
          action: 'interview_update',
          entityType: 'interview',
          entityId: id,
          before: { scheduledAt: before.scheduledAt.toISOString(), mode: before.mode, durationMinutes: before.durationMinutes },
          after: { scheduledAt: after.scheduledAt.toISOString(), mode: after.mode, durationMinutes: after.durationMinutes },
        }),
      );
      return this.view(after, emps);
    });
  }

  async complete(ctx: RequestContext, meta: RequestMetadata, id: string, dto: InterviewActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      if (before.status !== 'scheduled') {
        throw new BusinessRuleException('INVALID_STATE', `A ${before.status} interview cannot be completed`, 409);
      }
      const res = await tx.interview.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version, status: 'scheduled' },
        data: { status: 'completed', version: { increment: 1 } },
      });
      if (res.count === 0) throw versionMismatch();

      const after = await tx.interview.findUniqueOrThrow({ where: { id }, include: interviewInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'recruitment',
          action: 'interview_complete',
          entityType: 'interview',
          entityId: id,
          before: { status: before.status },
          after: { status: after.status },
        }),
      );
      const emps = await this.loadEmployees(tx, ctx.companyId, after.panel.map((p) => p.employeeId));
      return this.view(after, emps);
    });
  }

  async cancel(ctx: RequestContext, meta: RequestMetadata, id: string, dto: InterviewActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      if (before.status !== 'scheduled') {
        throw new BusinessRuleException('INVALID_STATE', `A ${before.status} interview cannot be cancelled`, 409);
      }
      const res = await tx.interview.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version, status: 'scheduled' },
        data: { status: 'cancelled', version: { increment: 1 } },
      });
      if (res.count === 0) throw versionMismatch();

      const after = await tx.interview.findUniqueOrThrow({ where: { id }, include: interviewInclude });
      const emps = await this.loadEmployees(tx, ctx.companyId, after.panel.map((p) => p.employeeId));
      await this.notifyPanel(tx, ctx.companyId, 'recruitment.interview_cancelled', after, [...emps.values()]);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'recruitment',
          action: 'interview_cancel',
          entityType: 'interview',
          entityId: id,
          before: { status: before.status },
          after: { status: after.status },
        }),
      );
      return this.view(after, emps);
    });
  }

  // ------------------------------------------------------------------ feedback

  private async loadInterviewForPanelist(tx: Tx, ctx: RequestContext, interviewId: string) {
    const me = await this.ownEmployee(tx, ctx);
    const interview = await tx.interview.findFirst({
      where: { id: interviewId, companyId: ctx.companyId },
      include: { panel: true },
    });
    if (!interview) throw notFound('Interview');
    const onPanel = interview.panel.some((p) => p.employeeId === me.id);
    if (!onPanel) {
      throw new ForbiddenException({ code: 'NOT_ON_PANEL', message: 'You are not assigned to this interview panel' });
    }
    if (interview.status === 'cancelled') {
      throw new BusinessRuleException('INTERVIEW_CANCELLED', 'Cannot record feedback for a cancelled interview', 409);
    }
    return { me, interview };
  }

  async saveFeedbackDraft(ctx: RequestContext, meta: RequestMetadata, interviewId: string, dto: SaveFeedbackDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const { me } = await this.loadInterviewForPanelist(tx, ctx, interviewId);
      const existing = await tx.interviewFeedback.findUnique({
        where: { interviewId_interviewerId: { interviewId, interviewerId: me.id } },
      });
      if (existing?.status === 'submitted') {
        throw new BusinessRuleException('FEEDBACK_FINAL', 'Submitted interview feedback is final and cannot be modified', 409);
      }

      const comments = dto.comments === undefined ? (existing?.comments ?? null) : dto.comments?.trim() || null;
      const saved = existing
        ? await tx.interviewFeedback.update({
            where: { id: existing.id },
            data: { rating: dto.rating, recommendation: dto.recommendation, comments, version: { increment: 1 } },
          })
        : await tx.interviewFeedback.create({
            data: {
              companyId: ctx.companyId,
              interviewId,
              interviewerId: me.id,
              rating: dto.rating,
              recommendation: dto.recommendation,
              comments,
              status: 'draft',
            },
          });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'recruitment',
          action: 'feedback_save_draft',
          entityType: 'interview_feedback',
          entityId: saved.id,
          after: { interviewId, rating: saved.rating, recommendation: saved.recommendation, status: saved.status },
        }),
      );
      return this.feedbackView(saved, new Map([[me.id, me]]));
    });
  }

  async submitFeedback(ctx: RequestContext, meta: RequestMetadata, interviewId: string, dto: SubmitFeedbackDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const { me } = await this.loadInterviewForPanelist(tx, ctx, interviewId);
      const existing = await tx.interviewFeedback.findUnique({
        where: { interviewId_interviewerId: { interviewId, interviewerId: me.id } },
      });
      if (existing?.status === 'submitted') {
        throw new BusinessRuleException('FEEDBACK_FINAL', 'Submitted interview feedback is final and cannot be modified', 409);
      }

      const rating = dto.rating ?? existing?.rating;
      const recommendation = dto.recommendation ?? (existing?.recommendation as FeedbackRecommendation | undefined);
      if (rating === undefined) throw validationError('rating', 'rating is required to submit feedback');
      if (recommendation === undefined) throw validationError('recommendation', 'recommendation is required to submit feedback');
      const comments = dto.comments === undefined ? (existing?.comments ?? null) : dto.comments?.trim() || null;
      const now = new Date();

      const submitted = existing
        ? await tx.interviewFeedback.update({
            where: { id: existing.id },
            data: {
              rating,
              recommendation,
              comments,
              status: 'submitted',
              submittedAt: now,
              version: { increment: 1 },
            },
          })
        : await tx.interviewFeedback.create({
            data: {
              companyId: ctx.companyId,
              interviewId,
              interviewerId: me.id,
              rating,
              recommendation,
              comments,
              status: 'submitted',
              submittedAt: now,
            },
          });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'recruitment',
          action: 'feedback_submit',
          entityType: 'interview_feedback',
          entityId: submitted.id,
          after: { interviewId, rating: submitted.rating, recommendation: submitted.recommendation, status: 'submitted' },
        }),
      );
      return this.feedbackView(submitted, new Map([[me.id, me]]));
    });
  }
}
