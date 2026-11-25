import { Injectable } from '@nestjs/common';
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
  CreateApplicationDto,
  FunnelReportDto,
  ListApplicationsDto,
  MoveApplicationStageDto,
  RejectApplicationDto,
} from './dto/recruitment.dto';
import {
  ApplicationStatus,
  CandidateSource,
  computePipelineFunnel,
  LIVE_OFFER_STATUSES,
  parseCalendarDate,
  StageKind,
  VacancyStatus,
  validateStageMove,
} from './recruitment.logic';
import { StagesService } from './stages.service';

type Tx = Prisma.TransactionClient;

const appInclude = {
  candidate: { select: { id: true, firstName: true, lastName: true, source: true, status: true } },
  vacancy: {
    select: {
      id: true,
      vacancyNo: true,
      title: true,
      branchId: true,
      departmentId: true,
      hiringManagerId: true,
      status: true,
    },
  },
  stage: { select: { id: true, code: true, name: true, kind: true, position: true } },
} satisfies Prisma.RecruitmentApplicationInclude;
type AppRow = Prisma.RecruitmentApplicationGetPayload<{ include: typeof appInclude }>;

@Injectable()
export class ApplicationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly stages: StagesService,
    private readonly notifications: NotificationsService,
  ) {}

  private branchScope(ctx: RequestContext): Prisma.RecruitmentApplicationWhereInput {
    return {
      companyId: ctx.companyId,
      ...(ctx.branchIds ? { vacancy: { branchId: { in: [...ctx.branchIds] } } } : {}),
    };
  }

  private view(a: AppRow) {
    return {
      id: a.id,
      candidateId: a.candidateId,
      candidate: {
        id: a.candidate.id,
        fullName: `${a.candidate.firstName} ${a.candidate.lastName}`,
        source: a.candidate.source as CandidateSource,
        status: a.candidate.status,
      },
      vacancyId: a.vacancyId,
      vacancy: {
        id: a.vacancy.id,
        vacancyNo: a.vacancy.vacancyNo,
        title: a.vacancy.title,
        branchId: a.vacancy.branchId,
        status: a.vacancy.status as VacancyStatus,
      },
      stageId: a.stageId,
      stage: {
        id: a.stage.id,
        code: a.stage.code,
        name: a.stage.name,
        kind: a.stage.kind as StageKind,
        position: a.stage.position,
      },
      status: a.status as ApplicationStatus,
      rejectionReason: a.rejectionReason,
      notes: a.notes,
      appliedAt: a.appliedAt,
      decidedAt: a.decidedAt,
      hiredEmployeeId: a.hiredEmployeeId,
      version: a.version,
      createdBy: a.createdBy,
      createdAt: a.createdAt,
      updatedAt: a.updatedAt,
    };
  }

  private async load(tx: Tx, ctx: RequestContext, id: string): Promise<AppRow> {
    const a = await tx.recruitmentApplication.findFirst({ where: { id, ...this.branchScope(ctx) }, include: appInclude });
    if (!a) throw notFound('Application');
    return a;
  }

  private async notifyHiringManagerStageChange(
    tx: Tx,
    companyId: string,
    app: AppRow,
    fromStageName: string,
    toStageName: string,
    fromCode: string,
    toCode: string,
  ): Promise<void> {
    if (!app.vacancy.hiringManagerId) return;
    const manager = await tx.employee.findFirst({
      where: { id: app.vacancy.hiringManagerId, companyId },
      select: { userId: true },
    });
    if (!manager?.userId) return;
    await this.notifications.notifyInTx(tx, {
      companyId,
      userId: manager.userId,
      type: 'recruitment.stage_changed',
      vars: {
        candidateName: `${app.candidate.firstName} ${app.candidate.lastName}`,
        fromStage: fromStageName,
        toStage: toStageName,
        vacancyTitle: app.vacancy.title,
        vacancyNo: app.vacancy.vacancyNo,
      },
      data: {
        applicationId: app.id,
        vacancyId: app.vacancyId,
        candidateId: app.candidateId,
        fromCode,
        toCode,
      },
    });
  }

  // ------------------------------------------------------------------ queries

  async list(ctx: RequestContext, q: ListApplicationsDto) {
    const where: Prisma.RecruitmentApplicationWhereInput = {
      AND: [
        this.branchScope(ctx),
        {
          ...(q.vacancyId ? { vacancyId: q.vacancyId } : {}),
          ...(q.candidateId ? { candidateId: q.candidateId } : {}),
          ...(q.stageId ? { stageId: q.stageId } : {}),
          ...(q.status ? { status: q.status } : {}),
          ...(q.q
            ? {
                OR: [
                  { candidate: { firstName: { contains: q.q, mode: 'insensitive' } } },
                  { candidate: { lastName: { contains: q.q, mode: 'insensitive' } } },
                  { vacancy: { title: { contains: q.q, mode: 'insensitive' } } },
                  { vacancy: { vacancyNo: { contains: q.q, mode: 'insensitive' } } },
                ],
              }
            : {}),
        },
      ],
    };
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const items = await tx.recruitmentApplication.findMany({
        where,
        include: appInclude,
        orderBy: buildOrderBy(q.sort, ['appliedAt', 'createdAt', 'status', 'decidedAt'], '-appliedAt'),
        ...pageArgs(q),
      });
      const total = await tx.recruitmentApplication.count({ where });
      return toPage(items.map((a) => this.view(a)), total, q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => this.view(await this.load(tx, ctx, id)));
  }

  async history(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await this.load(tx, ctx, id);
      const rows = await tx.applicationStageHistory.findMany({
        where: { companyId: ctx.companyId, applicationId: id },
        orderBy: { seq: 'asc' },
      });
      return rows.map((h) => ({
        id: h.id,
        seq: h.seq,
        fromStageId: h.fromStageId,
        toStageId: h.toStageId,
        fromCode: h.fromCode,
        toCode: h.toCode,
        changedBy: h.changedBy,
        createdAt: h.createdAt,
      }));
    });
  }

  // ------------------------------------------------------------------ mutations

  async apply(ctx: RequestContext, meta: RequestMetadata, dto: CreateApplicationDto) {
    try {
      return await this.prisma.withTenant(toTenant(ctx), async (tx) => {
        const candidate = await tx.candidate.findFirst({ where: { id: dto.candidateId, companyId: ctx.companyId } });
        if (!candidate) throw notFound('Candidate');
        if (candidate.status !== 'active') {
          throw new BusinessRuleException('CANDIDATE_ANONYMISED', 'An anonymised candidate cannot apply to a vacancy', 409);
        }

        const vacancy = await tx.vacancy.findFirst({
          where: {
            id: dto.vacancyId,
            companyId: ctx.companyId,
            ...(ctx.branchIds ? { branchId: { in: [...ctx.branchIds] } } : {}),
          },
        });
        if (!vacancy) throw notFound('Vacancy');
        if (vacancy.status !== 'open') {
          throw new BusinessRuleException('VACANCY_NOT_OPEN', `Cannot apply to a vacancy with status "${vacancy.status}"`, 409);
        }

        const existing = await tx.recruitmentApplication.findUnique({
          where: { candidateId_vacancyId: { candidateId: dto.candidateId, vacancyId: dto.vacancyId } },
          select: { id: true },
        });
        if (existing) {
          throw new BusinessRuleException('DUPLICATE_APPLICATION', 'This candidate has already applied to this vacancy', 409);
        }

        const initialStage = await this.stages.getSpecialStageInTx(tx, ctx.companyId, 'initial');
        const created = await tx.recruitmentApplication.create({
          data: {
            companyId: ctx.companyId,
            candidateId: dto.candidateId,
            vacancyId: dto.vacancyId,
            stageId: initialStage.id,
            status: 'active',
            notes: dto.notes?.trim() || null,
            createdBy: ctx.userId,
          },
          include: appInclude,
        });

        await tx.applicationStageHistory.create({
          data: {
            companyId: ctx.companyId,
            applicationId: created.id,
            fromStageId: null,
            toStageId: initialStage.id,
            fromCode: null,
            toCode: initialStage.code,
            changedBy: ctx.userId,
          },
        });

        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'recruitment',
            action: 'application_create',
            entityType: 'recruitment_application',
            entityId: created.id,
            after: {
              candidateId: created.candidateId,
              vacancyId: created.vacancyId,
              vacancyNo: vacancy.vacancyNo,
              stageCode: initialStage.code,
            },
          }),
        );
        return this.view(created);
      });
    } catch (err) {
      if (String((err as Error)?.message ?? err).includes('recruitment_applications_candidate_id_vacancy_id_key')) {
        throw new BusinessRuleException('DUPLICATE_APPLICATION', 'This candidate has already applied to this vacancy', 409);
      }
      throw err;
    }
  }

  async moveStage(ctx: RequestContext, meta: RequestMetadata, id: string, dto: MoveApplicationStageDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      const target = await tx.recruitmentStage.findFirst({ where: { id: dto.stageId, companyId: ctx.companyId } });
      if (!target) throw new BusinessRuleException('STAGE_NOT_FOUND', 'Target recruitment stage not found', 422);

      const check = validateStageMove(before.status as ApplicationStatus, before.stageId, {
        id: target.id,
        kind: target.kind as StageKind,
        isActive: target.isActive,
      });
      if (!check.ok) {
        const status = check.code === 'APPLICATION_CLOSED' ? 409 : 422;
        throw new BusinessRuleException(check.code, check.message, status);
      }

      const res = await tx.recruitmentApplication.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version, status: 'active' },
        data: { stageId: target.id, version: { increment: 1 } },
      });
      if (res.count === 0) throw versionMismatch();

      await tx.applicationStageHistory.create({
        data: {
          companyId: ctx.companyId,
          applicationId: id,
          fromStageId: before.stageId,
          toStageId: target.id,
          fromCode: before.stage.code,
          toCode: target.code,
          changedBy: ctx.userId,
        },
      });

      const after = await tx.recruitmentApplication.findUniqueOrThrow({ where: { id }, include: appInclude });
      await this.notifyHiringManagerStageChange(
        tx,
        ctx.companyId,
        after,
        before.stage.name,
        target.name,
        before.stage.code,
        target.code,
      );
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'recruitment',
          action: 'application_move_stage',
          entityType: 'recruitment_application',
          entityId: id,
          before: { stageId: before.stageId, stageCode: before.stage.code },
          after: { stageId: target.id, stageCode: target.code },
        }),
      );
      return this.view(after);
    });
  }

  async reject(ctx: RequestContext, meta: RequestMetadata, id: string, dto: RejectApplicationDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      if (before.status !== 'active') {
        throw new BusinessRuleException('APPLICATION_CLOSED', `Cannot reject a ${before.status} application`, 409);
      }
      const liveOffer = await tx.jobOffer.findFirst({
        where: { companyId: ctx.companyId, applicationId: id, status: { in: [...LIVE_OFFER_STATUSES] } },
        select: { id: true, status: true },
      });
      if (liveOffer) {
        throw new BusinessRuleException(
          'HAS_ACTIVE_OFFER',
          `This application has a live job offer (${liveOffer.status}); cancel or resolve the offer before rejecting`,
          409,
        );
      }

      const rejectedStage = await this.stages.getSpecialStageInTx(tx, ctx.companyId, 'rejected');
      const now = new Date();
      const reason = dto.reason.trim();
      const res = await tx.recruitmentApplication.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version, status: 'active' },
        data: {
          stageId: rejectedStage.id,
          status: 'rejected',
          rejectionReason: reason,
          decidedAt: now,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      await tx.applicationStageHistory.create({
        data: {
          companyId: ctx.companyId,
          applicationId: id,
          fromStageId: before.stageId,
          toStageId: rejectedStage.id,
          fromCode: before.stage.code,
          toCode: rejectedStage.code,
          changedBy: ctx.userId,
        },
      });

      const after = await tx.recruitmentApplication.findUniqueOrThrow({ where: { id }, include: appInclude });
      await this.notifyHiringManagerStageChange(
        tx,
        ctx.companyId,
        after,
        before.stage.name,
        rejectedStage.name,
        before.stage.code,
        rejectedStage.code,
      );
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'recruitment',
          action: 'application_reject',
          entityType: 'recruitment_application',
          entityId: id,
          before: { status: before.status, stageCode: before.stage.code },
          after: { status: 'rejected', stageCode: rejectedStage.code, rejectionReason: reason },
        }),
      );
      return this.view(after);
    });
  }

  // ------------------------------------------------------------------ reports

  async funnelReport(ctx: RequestContext, q: FunnelReportDto) {
    const fromDate = q.from ? parseCalendarDate(q.from, 'from') : undefined;
    const toDateEnd = q.to ? new Date(parseCalendarDate(q.to, 'to').getTime() + 86_400_000 - 1) : undefined;
    if (fromDate && toDateEnd && fromDate > toDateEnd) {
      throw new BusinessRuleException('INVALID_RANGE', 'from date must be on or before to date', 422);
    }

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await this.stages.ensureDefaultStagesInTx(tx, ctx.companyId);

      const vacancyWhere: Prisma.VacancyWhereInput = {
        AND: [
          { companyId: ctx.companyId, ...(ctx.branchIds ? { branchId: { in: [...ctx.branchIds] } } : {}) },
          {
            ...(q.vacancyId ? { id: q.vacancyId } : {}),
            ...(q.departmentId ? { departmentId: q.departmentId } : {}),
            ...(q.branchId ? { branchId: q.branchId } : {}),
          },
        ],
      };
      const vacancies = await tx.vacancy.findMany({
        where: vacancyWhere,
        select: { id: true, status: true, headcount: true, filledCount: true },
      });
      const vacancyIds = vacancies.map((v) => v.id);

      const [stages, applications] = await Promise.all([
        tx.recruitmentStage.findMany({
          where: { companyId: ctx.companyId },
          orderBy: [{ position: 'asc' }, { code: 'asc' }],
        }),
        vacancyIds.length > 0
          ? tx.recruitmentApplication.findMany({
              where: {
                companyId: ctx.companyId,
                vacancyId: { in: vacancyIds },
                ...(fromDate || toDateEnd
                  ? { appliedAt: { ...(fromDate ? { gte: fromDate } : {}), ...(toDateEnd ? { lte: toDateEnd } : {}) } }
                  : {}),
              },
              select: { id: true, stageId: true, status: true, candidate: { select: { source: true } } },
            })
          : [],
      ]);

      const appIds = applications.map((a) => a.id);
      const history =
        appIds.length > 0
          ? await tx.applicationStageHistory.findMany({
              where: { companyId: ctx.companyId, applicationId: { in: appIds } },
              select: { applicationId: true, toStageId: true },
            })
          : [];

      return computePipelineFunnel(
        vacancies.map((v) => ({ status: v.status as VacancyStatus, headcount: v.headcount, filledCount: v.filledCount })),
        stages.map((s) => ({
          id: s.id,
          code: s.code,
          name: s.name,
          kind: s.kind as StageKind,
          position: s.position,
          isActive: s.isActive,
        })),
        applications.map((a) => ({
          id: a.id,
          stageId: a.stageId,
          status: a.status as ApplicationStatus,
          candidateSource: a.candidate.source as CandidateSource,
        })),
        history,
      );
    });
  }
}
