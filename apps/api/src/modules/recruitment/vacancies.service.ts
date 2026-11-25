import { ForbiddenException, Injectable } from '@nestjs/common';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { SequencesService } from '../sequences/sequences.service';
import { WorkflowOutcome } from '../workflows/workflow.registry';
import { WorkflowsService } from '../workflows/workflows.service';
import { CloseVacancyDto, CreateVacancyDto, ListVacanciesDto, UpdateVacancyDto, VacancyActionDto } from './dto/recruitment.dto';
import { canTransitionVacancy, VacancyStatus } from './recruitment.logic';

type Tx = Prisma.TransactionClient;
type VacancyRow = Prisma.VacancyGetPayload<object>;

export const VACANCY_ENTITY = 'vacancy';
const LIVE_EMP = ['active', 'suspended'];

interface RefMaps {
  departments: Map<string, { id: string; code: string; name: string }>;
  designations: Map<string, { id: string; code: string; name: string }>;
  branches: Map<string, { id: string; code: string; name: string }>;
  managers: Map<string, { id: string; employeeNo: string; fullName: string }>;
}

@Injectable()
export class VacanciesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequencesService,
    private readonly workflows: WorkflowsService,
  ) {}

  private scope(ctx: RequestContext): Prisma.VacancyWhereInput {
    return {
      companyId: ctx.companyId,
      ...(ctx.branchIds ? { branchId: { in: [...ctx.branchIds] } } : {}),
    };
  }

  private async loadRefs(tx: Tx, companyId: string, rows: readonly VacancyRow[]): Promise<RefMaps> {
    const deptIds = [...new Set(rows.map((r) => r.departmentId))];
    const desigIds = [...new Set(rows.map((r) => r.designationId))];
    const branchIds = [...new Set(rows.map((r) => r.branchId))];
    const mgrIds = [...new Set(rows.map((r) => r.hiringManagerId).filter((x): x is string => x !== null))];

    const [depts, desigs, branches, managers] = await Promise.all([
      deptIds.length
        ? tx.department.findMany({ where: { id: { in: deptIds }, companyId }, select: { id: true, code: true, name: true } })
        : [],
      desigIds.length
        ? tx.designation.findMany({ where: { id: { in: desigIds }, companyId }, select: { id: true, code: true, name: true } })
        : [],
      branchIds.length
        ? tx.branch.findMany({ where: { id: { in: branchIds }, companyId }, select: { id: true, code: true, name: true } })
        : [],
      mgrIds.length
        ? tx.employee.findMany({
            where: { id: { in: mgrIds }, companyId },
            select: { id: true, employeeNo: true, firstName: true, lastName: true },
          })
        : [],
    ]);

    return {
      departments: new Map(depts.map((d) => [d.id, d])),
      designations: new Map(desigs.map((d) => [d.id, d])),
      branches: new Map(branches.map((b) => [b.id, b])),
      managers: new Map(managers.map((m) => [m.id, { id: m.id, employeeNo: m.employeeNo, fullName: `${m.firstName} ${m.lastName}` }])),
    };
  }

  private view(v: VacancyRow, refs: RefMaps) {
    return {
      id: v.id,
      vacancyNo: v.vacancyNo,
      title: v.title,
      departmentId: v.departmentId,
      department: refs.departments.get(v.departmentId) ?? null,
      designationId: v.designationId,
      designation: refs.designations.get(v.designationId) ?? null,
      branchId: v.branchId,
      branch: refs.branches.get(v.branchId) ?? null,
      hiringManagerId: v.hiringManagerId,
      hiringManager: v.hiringManagerId ? (refs.managers.get(v.hiringManagerId) ?? null) : null,
      headcount: v.headcount,
      filledCount: v.filledCount,
      remainingSlots: Math.max(0, v.headcount - v.filledCount),
      employmentType: v.employmentType,
      description: v.description,
      status: v.status as VacancyStatus,
      workflowInstanceId: v.workflowInstanceId,
      openedAt: v.openedAt,
      closedAt: v.closedAt,
      closeReason: v.closeReason,
      version: v.version,
      createdBy: v.createdBy,
      createdAt: v.createdAt,
      updatedAt: v.updatedAt,
    };
  }

  private snapshot(v: VacancyRow) {
    return {
      vacancyNo: v.vacancyNo,
      title: v.title,
      departmentId: v.departmentId,
      designationId: v.designationId,
      branchId: v.branchId,
      hiringManagerId: v.hiringManagerId,
      headcount: v.headcount,
      filledCount: v.filledCount,
      employmentType: v.employmentType,
      status: v.status,
      closeReason: v.closeReason,
    };
  }

  private async load(tx: Tx, ctx: RequestContext, id: string): Promise<VacancyRow> {
    const v = await tx.vacancy.findFirst({ where: { id, ...this.scope(ctx) } });
    if (!v) throw notFound('Vacancy');
    return v;
  }

  private async assertRefs(
    tx: Tx,
    ctx: RequestContext,
    r: { departmentId: string; designationId: string; branchId: string; hiringManagerId?: string | null },
  ): Promise<void> {
    const [dept, desig, branch] = await Promise.all([
      tx.department.findFirst({ where: { id: r.departmentId, companyId: ctx.companyId, isActive: true }, select: { id: true } }),
      tx.designation.findFirst({ where: { id: r.designationId, companyId: ctx.companyId, isActive: true }, select: { id: true } }),
      tx.branch.findFirst({ where: { id: r.branchId, companyId: ctx.companyId, isActive: true }, select: { id: true } }),
    ]);
    if (!dept) throw new BusinessRuleException('DEPARTMENT_NOT_FOUND', 'Department not found or inactive', 422);
    if (!desig) throw new BusinessRuleException('DESIGNATION_NOT_FOUND', 'Designation not found or inactive', 422);
    if (!branch) throw new BusinessRuleException('BRANCH_NOT_FOUND', 'Branch not found or inactive', 422);
    if (ctx.branchIds && !ctx.branchIds.includes(r.branchId)) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'That branch is outside your access' });
    }
    if (r.hiringManagerId) {
      const mgr = await tx.employee.findFirst({
        where: { id: r.hiringManagerId, companyId: ctx.companyId, status: { in: LIVE_EMP } },
        select: { id: true },
      });
      if (!mgr) throw new BusinessRuleException('HIRING_MANAGER_NOT_FOUND', 'Hiring manager not found or inactive', 422);
    }
  }

  // ------------------------------------------------------------------ queries

  async list(ctx: RequestContext, q: ListVacanciesDto) {
    const where: Prisma.VacancyWhereInput = {
      AND: [
        this.scope(ctx),
        {
          ...(q.departmentId ? { departmentId: q.departmentId } : {}),
          ...(q.designationId ? { designationId: q.designationId } : {}),
          ...(q.branchId ? { branchId: q.branchId } : {}),
          ...(q.hiringManagerId ? { hiringManagerId: q.hiringManagerId } : {}),
          ...(q.status ? { status: q.status } : {}),
          ...(q.employmentType ? { employmentType: q.employmentType } : {}),
          ...(q.q
            ? {
                OR: [
                  { title: { contains: q.q, mode: 'insensitive' } },
                  { vacancyNo: { contains: q.q, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
      ],
    };
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const items = await tx.vacancy.findMany({
        where,
        orderBy: buildOrderBy(q.sort, ['vacancyNo', 'title', 'status', 'headcount', 'createdAt', 'openedAt'], '-createdAt'),
        ...pageArgs(q),
      });
      const total = await tx.vacancy.count({ where });
      const refs = await this.loadRefs(tx, ctx.companyId, items);
      return toPage(items.map((v) => this.view(v, refs)), total, q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const v = await this.load(tx, ctx, id);
      const refs = await this.loadRefs(tx, ctx.companyId, [v]);
      return this.view(v, refs);
    });
  }

  // ------------------------------------------------------------------ mutations

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateVacancyDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await this.assertRefs(tx, ctx, dto);
      const { formatted } = await this.sequences.next(tx, ctx.companyId, 'vacancy');
      const created = await tx.vacancy.create({
        data: {
          companyId: ctx.companyId,
          vacancyNo: formatted,
          title: dto.title.trim(),
          departmentId: dto.departmentId,
          designationId: dto.designationId,
          branchId: dto.branchId,
          hiringManagerId: dto.hiringManagerId ?? null,
          headcount: dto.headcount,
          employmentType: dto.employmentType,
          description: dto.description?.trim() || null,
          status: 'draft',
          createdBy: ctx.userId,
        },
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'recruitment',
          action: 'vacancy_create',
          entityType: 'vacancy',
          entityId: created.id,
          after: this.snapshot(created),
        }),
      );
      const refs = await this.loadRefs(tx, ctx.companyId, [created]);
      return this.view(created, refs);
    });
  }

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateVacancyDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      if (!['draft', 'open', 'on_hold'].includes(before.status)) {
        throw new BusinessRuleException('INVALID_STATE', `A ${before.status} vacancy cannot be edited`, 409);
      }
      if (
        before.status !== 'draft' &&
        (dto.departmentId !== undefined || dto.designationId !== undefined || dto.branchId !== undefined || dto.employmentType !== undefined)
      ) {
        throw new BusinessRuleException(
          'VACANCY_ALREADY_OPEN',
          'Department, designation, branch and employment type can only be changed while a vacancy is in draft',
          409,
        );
      }

      const nextHeadcount = dto.headcount ?? before.headcount;
      if (nextHeadcount < before.filledCount) {
        throw new BusinessRuleException(
          'HEADCOUNT_BELOW_FILLED',
          `Headcount cannot be reduced below the ${before.filledCount} hire(s) already made`,
          422,
        );
      }

      const departmentId = dto.departmentId ?? before.departmentId;
      const designationId = dto.designationId ?? before.designationId;
      const branchId = dto.branchId ?? before.branchId;
      const hiringManagerId = dto.hiringManagerId !== undefined ? dto.hiringManagerId : before.hiringManagerId;
      await this.assertRefs(tx, ctx, { departmentId, designationId, branchId, hiringManagerId });

      const autoFilled = before.status === 'open' && before.filledCount > 0 && nextHeadcount === before.filledCount;
      const res = await tx.vacancy.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version },
        data: {
          title: dto.title !== undefined ? dto.title.trim() : undefined,
          departmentId,
          designationId,
          branchId,
          hiringManagerId,
          headcount: nextHeadcount,
          employmentType: dto.employmentType,
          description: dto.description === undefined ? undefined : dto.description?.trim() || null,
          ...(autoFilled ? { status: 'filled', closedAt: new Date() } : {}),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      const after = await tx.vacancy.findUniqueOrThrow({ where: { id } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'recruitment',
          action: 'vacancy_update',
          entityType: 'vacancy',
          entityId: id,
          before: this.snapshot(before),
          after: this.snapshot(after),
        }),
      );
      const refs = await this.loadRefs(tx, ctx.companyId, [after]);
      return this.view(after, refs);
    });
  }

  /**
   * Opens a draft vacancy (going through the `vacancy` approval workflow if one is active for the company),
   * or resumes an `on_hold` vacancy back to `open`.
   */
  async open(ctx: RequestContext, meta: RequestMetadata, id: string, dto: VacancyActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      const status = before.status as VacancyStatus;

      if (status === 'on_hold') {
        const res = await tx.vacancy.updateMany({
          where: { id, companyId: ctx.companyId, version: dto.version, status: 'on_hold' },
          data: { status: 'open', openedAt: before.openedAt ?? new Date(), version: { increment: 1 } },
        });
        if (res.count === 0) throw versionMismatch();
        const after = await tx.vacancy.findUniqueOrThrow({ where: { id } });
        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'recruitment',
            action: 'vacancy_reopen',
            entityType: 'vacancy',
            entityId: id,
            before: { status: before.status },
            after: { status: after.status },
          }),
        );
        const refs = await this.loadRefs(tx, ctx.companyId, [after]);
        return this.view(after, refs);
      }

      if (status !== 'draft') {
        throw new BusinessRuleException('INVALID_STATE', `A ${status} vacancy cannot be opened`, 409);
      }

      const hasWorkflow = await this.workflows.hasActiveDefinition(tx, ctx.companyId, VACANCY_ENTITY);
      if (!hasWorkflow) {
        const res = await tx.vacancy.updateMany({
          where: { id, companyId: ctx.companyId, version: dto.version, status: 'draft' },
          data: { status: 'open', openedAt: new Date(), version: { increment: 1 } },
        });
        if (res.count === 0) throw versionMismatch();
        const after = await tx.vacancy.findUniqueOrThrow({ where: { id } });
        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'recruitment',
            action: 'vacancy_open',
            entityType: 'vacancy',
            entityId: id,
            before: { status: before.status },
            after: { status: after.status },
          }),
        );
        const refs = await this.loadRefs(tx, ctx.companyId, [after]);
        return this.view(after, refs);
      }

      const res = await tx.vacancy.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version, status: 'draft' },
        data: { status: 'pending_approval', version: { increment: 1 } },
      });
      if (res.count === 0) throw versionMismatch();

      const inst = await this.workflows.submit(
        tx,
        { userId: ctx.userId, ip: meta.ip, correlationId: meta.correlationId },
        {
          companyId: ctx.companyId,
          entityType: VACANCY_ENTITY,
          entityId: id,
          entityLabel: `Vacancy ${before.vacancyNo}: ${before.title}`,
          context: {
            vacancyNo: before.vacancyNo,
            title: before.title,
            headcount: before.headcount,
            departmentId: before.departmentId,
            branchId: before.branchId,
            employmentType: before.employmentType,
          },
          subjectEmployeeId: before.hiringManagerId ?? undefined,
        },
      );
      await tx.vacancy.update({ where: { id }, data: { workflowInstanceId: inst.id } });
      const after = await tx.vacancy.findUniqueOrThrow({ where: { id } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'recruitment',
          action: 'vacancy_submit',
          entityType: 'vacancy',
          entityId: id,
          before: { status: before.status },
          after: { status: after.status, workflowInstanceId: inst.id },
        }),
      );
      const refs = await this.loadRefs(tx, ctx.companyId, [after]);
      return this.view(after, refs);
    });
  }

  async hold(ctx: RequestContext, meta: RequestMetadata, id: string, dto: VacancyActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      if (!canTransitionVacancy(before.status as VacancyStatus, 'on_hold')) {
        throw new BusinessRuleException('INVALID_STATE', `A ${before.status} vacancy cannot be put on hold`, 409);
      }
      const res = await tx.vacancy.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version, status: 'open' },
        data: { status: 'on_hold', version: { increment: 1 } },
      });
      if (res.count === 0) throw versionMismatch();
      const after = await tx.vacancy.findUniqueOrThrow({ where: { id } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'recruitment',
          action: 'vacancy_hold',
          entityType: 'vacancy',
          entityId: id,
          before: { status: before.status },
          after: { status: after.status },
        }),
      );
      const refs = await this.loadRefs(tx, ctx.companyId, [after]);
      return this.view(after, refs);
    });
  }

  async close(ctx: RequestContext, meta: RequestMetadata, id: string, dto: CloseVacancyDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.load(tx, ctx, id);
      if (!canTransitionVacancy(before.status as VacancyStatus, 'closed')) {
        throw new BusinessRuleException('INVALID_STATE', `A ${before.status} vacancy cannot be closed`, 409);
      }
      const res = await tx.vacancy.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version },
        data: {
          status: 'closed',
          closedAt: new Date(),
          closeReason: dto.reason?.trim() || null,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();
      const after = await tx.vacancy.findUniqueOrThrow({ where: { id } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'recruitment',
          action: 'vacancy_close',
          entityType: 'vacancy',
          entityId: id,
          before: { status: before.status },
          after: { status: after.status, closeReason: after.closeReason },
        }),
      );
      const refs = await this.loadRefs(tx, ctx.companyId, [after]);
      return this.view(after, refs);
    });
  }

  // ------------------------------------------------------- workflow callbacks

  onWorkflowApproved = async (tx: Tx, o: WorkflowOutcome): Promise<void> => {
    await tx.$queryRaw`SELECT id FROM vacancies WHERE id = ${o.entityId}::uuid FOR UPDATE`;
    const v = await tx.vacancy.findFirst({ where: { id: o.entityId, companyId: o.companyId } });
    if (!v || v.status !== 'pending_approval') return;
    await tx.vacancy.update({
      where: { id: v.id },
      data: { status: 'open', openedAt: new Date(), version: { increment: 1 } },
    });
    await this.audit.recordInTx(tx, {
      companyId: o.companyId,
      userId: null,
      module: 'recruitment',
      action: 'vacancy_approved',
      entityType: 'vacancy',
      entityId: v.id,
      before: { status: 'pending_approval' },
      after: { status: 'open', workflowInstanceId: o.instanceId },
    });
  };

  onWorkflowRejected = async (tx: Tx, o: WorkflowOutcome): Promise<void> => {
    const res = await tx.vacancy.updateMany({
      where: { id: o.entityId, companyId: o.companyId, status: 'pending_approval' },
      data: { status: 'draft', version: { increment: 1 } },
    });
    if (res.count > 0) {
      await this.audit.recordInTx(tx, {
        companyId: o.companyId,
        userId: null,
        module: 'recruitment',
        action: 'vacancy_rejected',
        entityType: 'vacancy',
        entityId: o.entityId,
        before: { status: 'pending_approval' },
        after: { status: 'draft', workflowInstanceId: o.instanceId },
      });
    }
  };

  onWorkflowCancelled = async (tx: Tx, o: WorkflowOutcome): Promise<void> => {
    const res = await tx.vacancy.updateMany({
      where: { id: o.entityId, companyId: o.companyId, status: 'pending_approval' },
      data: { status: 'draft', version: { increment: 1 } },
    });
    if (res.count > 0) {
      await this.audit.recordInTx(tx, {
        companyId: o.companyId,
        userId: null,
        module: 'recruitment',
        action: 'vacancy_approval_cancelled',
        entityType: 'vacancy',
        entityId: o.entityId,
        before: { status: 'pending_approval' },
        after: { status: 'draft', workflowInstanceId: o.instanceId },
      });
    }
  };
}
