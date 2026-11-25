import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { SequencesService } from '../sequences/sequences.service';
import {
  AddProjectMemberDto,
  CreateProjectDto,
  ListProjectsDto,
  TransitionProjectStatusDto,
  UpdateProjectDto,
  UpdateProjectMemberDto,
} from './dto/projects.dto';
import {
  calculateProjectProgress,
  canTransitionProjectStatus,
  ProjectStatus,
} from './projects.logic';
import {
  assertBranch,
  assertLiveEmployee,
  branchScope,
  canViewAllProjects,
  D,
  employeeSummary,
  hoursStr,
  invalid,
  isoDate,
  isPrismaUniqueError,
  loadManagedProject,
  loadVisibleProject,
  ownEmployee,
  parseDate,
  rateStr,
  Tx,
} from './projects.shared';

const projectInclude = {
  manager: { select: { id: true, employeeNo: true, firstName: true, lastName: true } },
  branch: { select: { id: true, code: true, name: true } },
} satisfies Prisma.ProjectInclude;

type ProjectRow = Prisma.ProjectGetPayload<{ include: typeof projectInclude }>;

const memberInclude = {
  employee: { select: { id: true, employeeNo: true, firstName: true, lastName: true, status: true } },
} satisfies Prisma.ProjectMemberInclude;

type MemberRow = Prisma.ProjectMemberGetPayload<{ include: typeof memberInclude }>;

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequencesService,
  ) {}

  private projectView(p: ProjectRow, extras?: Record<string, unknown>) {
    return {
      id: p.id,
      projectNo: p.projectNo,
      name: p.name,
      description: p.description,
      clientName: p.clientName,
      status: p.status,
      startDate: isoDate(p.startDate),
      endDate: isoDate(p.endDate),
      manager: employeeSummary(p.manager),
      branch: p.branch ? { id: p.branch.id, code: p.branch.code, name: p.branch.name } : null,
      isBillable: p.isBillable,
      budgetHours: p.budgetHours !== null ? hoursStr(p.budgetHours) : null,
      completedAt: p.completedAt,
      version: p.version,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      ...extras,
    };
  }

  private memberView(m: MemberRow, includeCostRate: boolean) {
    return {
      id: m.id,
      projectId: m.projectId,
      employee: employeeSummary(m.employee),
      role: m.role,
      allocationPct: m.allocationPct.toFixed(2),
      isActive: m.isActive,
      joinedOn: isoDate(m.joinedOn),
      version: m.version,
      ...(includeCostRate ? { costRate: m.costRate !== null ? rateStr(m.costRate) : null } : {}),
    };
  }

  private assertDateOrder(start: Date | null, end: Date | null): void {
    if (start && end && end < start) {
      throw invalid('endDate', 'endDate cannot be before startDate');
    }
  }

  // ------------------------------------------------------------------ projects

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateProjectDto) {
    const startDate = dto.startDate ? parseDate(dto.startDate, 'startDate') : null;
    const endDate = dto.endDate ? parseDate(dto.endDate, 'endDate') : null;
    this.assertDateOrder(startDate, endDate);

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await assertBranch(tx, ctx, dto.branchId);
      if (dto.managerId) {
        await assertLiveEmployee(tx, ctx, dto.managerId, { label: 'Project manager' });
      }

      const { formatted } = await this.sequences.next(tx, ctx.companyId, 'project');
      const created = await tx.project.create({
        data: {
          companyId: ctx.companyId,
          projectNo: formatted,
          name: dto.name.trim(),
          description: dto.description?.trim() || null,
          clientName: dto.clientName?.trim() || null,
          startDate,
          endDate,
          managerId: dto.managerId ?? null,
          branchId: dto.branchId ?? null,
          isBillable: dto.isBillable ?? true,
          budgetHours: dto.budgetHours !== undefined ? D(dto.budgetHours) : null,
          createdBy: ctx.userId,
        },
        include: projectInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'projects',
          action: 'create',
          entityType: 'project',
          entityId: created.id,
          after: {
            projectNo: created.projectNo,
            name: created.name,
            status: created.status,
            branchId: created.branchId,
            managerId: created.managerId,
            isBillable: created.isBillable,
            budgetHours: created.budgetHours !== null ? hoursStr(created.budgetHours) : null,
          },
        }),
      );

      return this.projectView(created);
    });
  }

  async list(ctx: RequestContext, q: ListProjectsDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const andClauses: Prisma.ProjectWhereInput[] = [{ companyId: ctx.companyId }];

      if (canViewAllProjects(ctx)) {
        const bs = branchScope(ctx);
        if (Object.keys(bs).length > 0) andClauses.push(bs);
      } else {
        const own = await ownEmployee(tx, ctx);
        if (!own) return toPage([], 0, q);
        andClauses.push({
          OR: [
            { managerId: own.id },
            { members: { some: { employeeId: own.id, isActive: true } } },
          ],
        });
      }

      if (q.status) andClauses.push({ status: q.status });
      if (q.managerId) andClauses.push({ managerId: q.managerId });
      if (q.branchId) andClauses.push({ branchId: q.branchId });
      if (q.isBillable !== undefined) andClauses.push({ isBillable: q.isBillable === 'true' });
      if (q.q?.trim()) {
        const term = q.q.trim();
        andClauses.push({
          OR: [
            { name: { contains: term, mode: 'insensitive' } },
            { projectNo: { contains: term, mode: 'insensitive' } },
            { clientName: { contains: term, mode: 'insensitive' } },
          ],
        });
      }

      const where: Prisma.ProjectWhereInput = { AND: andClauses };
      const orderBy = buildOrderBy(
        q.sort,
        ['createdAt', 'updatedAt', 'projectNo', 'name', 'status', 'startDate', 'endDate'],
        '-createdAt',
      );
      const [rows, total] = await Promise.all([
        tx.project.findMany({ where, include: projectInclude, orderBy, ...pageArgs(q) }),
        tx.project.count({ where }),
      ]);

      return toPage(rows.map((p) => this.projectView(p)), total, q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const project = await loadVisibleProject(tx, ctx, id);
      const [tasks, memberCount, milestoneCount] = await Promise.all([
        tx.projectTask.findMany({ where: { projectId: id, companyId: ctx.companyId }, select: { status: true } }),
        tx.projectMember.count({ where: { projectId: id, companyId: ctx.companyId, isActive: true } }),
        tx.projectMilestone.count({ where: { projectId: id, companyId: ctx.companyId } }),
      ]);
      const progress = calculateProjectProgress(tasks.map((t) => t.status));
      return this.projectView(project, { progress, activeMembers: memberCount, milestones: milestoneCount });
    });
  }

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateProjectDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const existing = await loadManagedProject(tx, ctx, id);
      if (existing.status === 'completed' || existing.status === 'cancelled') {
        throw new BusinessRuleException('INVALID_STATE', `A ${existing.status} project cannot be edited`, 409);
      }

      const startDate =
        dto.startDate === undefined
          ? existing.startDate
          : dto.startDate === null
            ? null
            : parseDate(dto.startDate, 'startDate');
      const endDate =
        dto.endDate === undefined
          ? existing.endDate
          : dto.endDate === null
            ? null
            : parseDate(dto.endDate, 'endDate');
      this.assertDateOrder(startDate, endDate);

      if (dto.branchId !== undefined && dto.branchId !== null) {
        await assertBranch(tx, ctx, dto.branchId);
      }
      if (dto.managerId !== undefined && dto.managerId !== null) {
        await assertLiveEmployee(tx, ctx, dto.managerId, { label: 'Project manager' });
      }

      const res = await tx.project.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined ? { description: dto.description ? dto.description.trim() : null } : {}),
          ...(dto.clientName !== undefined ? { clientName: dto.clientName ? dto.clientName.trim() : null } : {}),
          ...(dto.startDate !== undefined ? { startDate } : {}),
          ...(dto.endDate !== undefined ? { endDate } : {}),
          ...(dto.managerId !== undefined ? { managerId: dto.managerId } : {}),
          ...(dto.branchId !== undefined ? { branchId: dto.branchId } : {}),
          ...(dto.isBillable !== undefined ? { isBillable: dto.isBillable } : {}),
          ...(dto.budgetHours !== undefined ? { budgetHours: dto.budgetHours !== null ? D(dto.budgetHours) : null } : {}),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      const updated = await tx.project.findUniqueOrThrow({ where: { id }, include: projectInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'projects',
          action: 'update',
          entityType: 'project',
          entityId: id,
          before: { name: existing.name, branchId: existing.branchId, managerId: existing.managerId, isBillable: existing.isBillable },
          after: { name: updated.name, branchId: updated.branchId, managerId: updated.managerId, isBillable: updated.isBillable },
        }),
      );
      return this.projectView(updated);
    });
  }

  async transitionStatus(ctx: RequestContext, meta: RequestMetadata, id: string, dto: TransitionProjectStatusDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const existing = await loadManagedProject(tx, ctx, id);
      const from = existing.status as ProjectStatus;
      if (!canTransitionProjectStatus(from, dto.status)) {
        throw new BusinessRuleException('INVALID_STATE', `Cannot move project from "${from}" to "${dto.status}"`, 409);
      }

      const res = await tx.project.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version },
        data: {
          status: dto.status,
          completedAt: dto.status === 'completed' ? new Date() : existing.completedAt,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      const updated = await tx.project.findUniqueOrThrow({ where: { id }, include: projectInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'projects',
          action: 'status_change',
          entityType: 'project',
          entityId: id,
          before: { status: from },
          after: { status: dto.status },
        }),
      );
      return this.projectView(updated);
    });
  }

  // ------------------------------------------------------------------- members

  async listMembers(ctx: RequestContext, projectId: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadVisibleProject(tx, ctx, projectId);
      const includeCostRate = ctx.permissions.has('projects.manage');
      const rows = await tx.projectMember.findMany({
        where: { projectId, companyId: ctx.companyId },
        include: memberInclude,
        orderBy: [{ isActive: 'desc' }, { joinedOn: 'asc' }, { id: 'asc' }],
      });
      return rows.map((m) => this.memberView(m, includeCostRate));
    });
  }

  async addMember(ctx: RequestContext, meta: RequestMetadata, projectId: string, dto: AddProjectMemberDto) {
    const allocationPct = dto.allocationPct !== undefined ? D(dto.allocationPct) : D(100);
    if (allocationPct.lte(0) || allocationPct.gt(100)) {
      throw invalid('allocationPct', 'must be greater than 0 and at most 100');
    }
    const joinedOn = dto.joinedOn ? parseDate(dto.joinedOn, 'joinedOn') : new Date();

    try {
      return await this.prisma.withTenant(toTenant(ctx), async (tx) => {
        await loadManagedProject(tx, ctx, projectId);
        await assertLiveEmployee(tx, ctx, dto.employeeId, { label: 'Member employee' });

        const created = await tx.projectMember.create({
          data: {
            companyId: ctx.companyId,
            projectId,
            employeeId: dto.employeeId,
            role: dto.role ?? 'member',
            costRate: dto.costRate !== undefined ? D(dto.costRate) : null,
            allocationPct,
            joinedOn,
          },
          include: memberInclude,
        });

        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'projects',
            action: 'member_add',
            entityType: 'project_member',
            entityId: created.id,
            after: {
              projectId,
              employeeId: created.employeeId,
              role: created.role,
              allocationPct: created.allocationPct.toFixed(2),
              hasCostRateOverride: created.costRate !== null,
            },
          }),
        );

        return this.memberView(created, true);
      });
    } catch (e) {
      if (isPrismaUniqueError(e, 'project_members_project_id_employee_id_key')) {
        throw new BusinessRuleException('MEMBER_EXISTS', 'This employee is already a member of the project', 409);
      }
      throw e;
    }
  }

  async updateMember(
    ctx: RequestContext,
    meta: RequestMetadata,
    projectId: string,
    memberId: string,
    dto: UpdateProjectMemberDto,
  ) {
    if (dto.allocationPct !== undefined) {
      const pct = D(dto.allocationPct);
      if (pct.lte(0) || pct.gt(100)) throw invalid('allocationPct', 'must be greater than 0 and at most 100');
    }

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadManagedProject(tx, ctx, projectId);
      const existing = await tx.projectMember.findFirst({ where: { id: memberId, projectId, companyId: ctx.companyId } });
      if (!existing) throw notFound('Project member');

      const res = await tx.projectMember.updateMany({
        where: { id: memberId, projectId, companyId: ctx.companyId, version: dto.version },
        data: {
          ...(dto.role !== undefined ? { role: dto.role } : {}),
          ...(dto.costRate !== undefined ? { costRate: dto.costRate !== null ? D(dto.costRate) : null } : {}),
          ...(dto.allocationPct !== undefined ? { allocationPct: D(dto.allocationPct) } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      const updated = await tx.projectMember.findUniqueOrThrow({ where: { id: memberId }, include: memberInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'projects',
          action: 'member_update',
          entityType: 'project_member',
          entityId: memberId,
          before: { role: existing.role, isActive: existing.isActive, allocationPct: existing.allocationPct.toFixed(2) },
          after: { role: updated.role, isActive: updated.isActive, allocationPct: updated.allocationPct.toFixed(2), hasCostRateOverride: updated.costRate !== null },
        }),
      );
      return this.memberView(updated, true);
    });
  }

  async removeMember(ctx: RequestContext, meta: RequestMetadata, projectId: string, memberId: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadManagedProject(tx, ctx, projectId);
      const existing = await tx.projectMember.findFirst({ where: { id: memberId, projectId, companyId: ctx.companyId } });
      if (!existing) throw notFound('Project member');

      await tx.projectMember.delete({ where: { id: memberId } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'projects',
          action: 'member_remove',
          entityType: 'project_member',
          entityId: memberId,
          before: { projectId, employeeId: existing.employeeId, role: existing.role },
        }),
      );
    });
  }

  // ------------------------------------------------ exported in-tx API for other modules

  async getProjectInTx(tx: Tx, companyId: string, projectId: string) {
    return tx.project.findFirst({ where: { id: projectId, companyId }, include: projectInclude });
  }
}
