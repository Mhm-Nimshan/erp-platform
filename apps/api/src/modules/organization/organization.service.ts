import { Injectable } from '@nestjs/common';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound, versionMismatch } from '../rbac/guards';
import {
  CreateDepartmentDto, CreateDesignationDto, CreateJobGradeDto, CreateTeamDto, ListDepartmentsDto, ListOrgDto, ListTeamsDto,
  UpdateDepartmentDto, UpdateDesignationDto, UpdateJobGradeDto, UpdateTeamDto,
} from './dto/organization.dto';

const ACTIVE_STATUSES = ['active', 'suspended']; // people who still count towards a unit
const MAX_DEPTH = 10;

type Tx = Prisma.TransactionClient;

@Injectable()
export class OrganizationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async write<T extends { id: string }>(
    ctx: RequestContext, meta: RequestMetadata, entityType: string, action: string,
    fn: (tx: Tx) => Promise<{ before?: unknown; after: T }>,
  ): Promise<T> {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const { before, after } = await fn(tx);
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'organization', action, entityType, entityId: after.id, before, after }));
      return after;
    });
  }

  private search<T extends Record<string, unknown>>(q: ListOrgDto, base: T, fields: string[]): T {
    const where: Record<string, unknown> = { ...base };
    if (q.isActive !== undefined) where.isActive = q.isActive;
    if (q.q) where.OR = fields.map((f) => ({ [f]: { contains: q.q, mode: 'insensitive' } }));
    return where as T;
  }

  // =================================================================== job grades

  async listJobGrades(ctx: RequestContext, q: ListOrgDto) {
    const where = this.search<Prisma.JobGradeWhereInput>(q, {}, ['name', 'code']);
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const items = await tx.jobGrade.findMany({ where, orderBy: buildOrderBy(q.sort, ['level', 'code', 'name'], 'level'), ...pageArgs(q) });
      return toPage(items.map((g) => this.grade(g)), await tx.jobGrade.count({ where }), q);
    });
  }

  private grade(g: Prisma.JobGradeGetPayload<object>) {
    return { id: g.id, code: g.code, name: g.name, level: g.level, isActive: g.isActive, version: g.version };
  }

  createJobGrade(ctx: RequestContext, meta: RequestMetadata, dto: CreateJobGradeDto) {
    return this.write(ctx, meta, 'job_grade', 'create', async (tx) => {
      const g = await tx.jobGrade.create({ data: { companyId: ctx.companyId, ...dto } });
      return { after: this.grade(g) };
    });
  }

  updateJobGrade(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateJobGradeDto) {
    return this.write(ctx, meta, 'job_grade', 'update', async (tx) => {
      const before = await tx.jobGrade.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!before) throw notFound('Job grade');
      const res = await tx.jobGrade.updateMany({ where: { id, version: dto.version }, data: { name: dto.name, level: dto.level, isActive: dto.isActive, version: { increment: 1 } } });
      if (res.count === 0) throw versionMismatch();
      return { before: this.grade(before), after: this.grade(await tx.jobGrade.findUniqueOrThrow({ where: { id } })) };
    });
  }

  // ================================================================== designations

  private designation(d: Prisma.DesignationGetPayload<{ include: { jobGrade: true } }>) {
    return { id: d.id, code: d.code, name: d.name, isActive: d.isActive, version: d.version, jobGrade: d.jobGrade ? { id: d.jobGrade.id, code: d.jobGrade.code, level: d.jobGrade.level } : null };
  }

  async listDesignations(ctx: RequestContext, q: ListOrgDto) {
    const where = this.search<Prisma.DesignationWhereInput>(q, {}, ['name', 'code']);
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const items = await tx.designation.findMany({ where, include: { jobGrade: true }, orderBy: buildOrderBy(q.sort, ['code', 'name'], 'name'), ...pageArgs(q) });
      return toPage(items.map((d) => this.designation(d)), await tx.designation.count({ where }), q);
    });
  }

  private async assertGrade(tx: Tx, id: string | null | undefined) {
    if (id && !(await tx.jobGrade.findFirst({ where: { id, isActive: true } }))) throw new BusinessRuleException('JOB_GRADE_NOT_FOUND', 'Job grade not found or inactive', 422);
  }

  createDesignation(ctx: RequestContext, meta: RequestMetadata, dto: CreateDesignationDto) {
    return this.write(ctx, meta, 'designation', 'create', async (tx) => {
      await this.assertGrade(tx, dto.jobGradeId);
      const d = await tx.designation.create({ data: { companyId: ctx.companyId, ...dto }, include: { jobGrade: true } });
      return { after: this.designation(d) };
    });
  }

  updateDesignation(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateDesignationDto) {
    return this.write(ctx, meta, 'designation', 'update', async (tx) => {
      const before = await tx.designation.findFirst({ where: { id, companyId: ctx.companyId }, include: { jobGrade: true } });
      if (!before) throw notFound('Designation');
      await this.assertGrade(tx, dto.jobGradeId);
      if (dto.isActive === false) await this.assertNoPeople(tx, { designationId: id }, 'This designation is still held by active employees');
      const res = await tx.designation.updateMany({ where: { id, version: dto.version }, data: { name: dto.name, jobGradeId: dto.jobGradeId, isActive: dto.isActive, version: { increment: 1 } } });
      if (res.count === 0) throw versionMismatch();
      const after = await tx.designation.findUniqueOrThrow({ where: { id }, include: { jobGrade: true } });
      return { before: this.designation(before), after: this.designation(after) };
    });
  }

  // =================================================================== departments

  private department(d: Prisma.DepartmentGetPayload<object>) {
    return { id: d.id, code: d.code, name: d.name, parentId: d.parentId, headEmployeeId: d.headEmployeeId, isActive: d.isActive, version: d.version };
  }

  async listDepartments(ctx: RequestContext, q: ListDepartmentsDto) {
    const where = this.search<Prisma.DepartmentWhereInput>(q, q.parentId ? { parentId: q.parentId } : {}, ['name', 'code']);
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const items = await tx.department.findMany({ where, orderBy: buildOrderBy(q.sort, ['code', 'name'], 'name'), ...pageArgs(q) });
      return toPage(items.map((d) => this.department(d)), await tx.department.count({ where }), q);
    });
  }

  /** The whole department hierarchy as a tree (companies have tens of departments, so one query is fine). */
  async departmentTree(ctx: RequestContext) {
    const all = await this.prisma.withTenant(toTenant(ctx), (tx) => tx.department.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }));
    type Node = ReturnType<OrganizationService['department']> & { children: Node[] };
    const byId = new Map<string, Node>(all.map((d) => [d.id, { ...this.department(d), children: [] }]));
    const roots: Node[] = [];
    for (const n of byId.values()) {
      const parent = n.parentId ? byId.get(n.parentId) : undefined;
      (parent ? parent.children : roots).push(n);
    }
    return roots;
  }

  private async assertEmployee(tx: Tx, id: string | null | undefined, what: string) {
    if (id && !(await tx.employee.findFirst({ where: { id, status: { in: ACTIVE_STATUSES } } }))) {
      throw new BusinessRuleException('EMPLOYEE_NOT_FOUND', `${what} must be an active employee of this company`, 422);
    }
  }

  /** Walks up from the proposed parent; the department may not appear among its own ancestors. */
  private async assertNoCycle(tx: Tx, departmentId: string | null, parentId: string | null | undefined) {
    let cursor = parentId ?? null;
    for (let depth = 0; cursor; depth++) {
      if (cursor === departmentId) throw new BusinessRuleException('DEPARTMENT_CYCLE', 'A department cannot be placed under itself or its own sub-departments', 422);
      if (depth >= MAX_DEPTH) throw new BusinessRuleException('DEPARTMENT_TOO_DEEP', `Departments can be nested at most ${MAX_DEPTH} levels`, 422);
      const parent: { parentId: string | null } | null = await tx.department.findFirst({ where: { id: cursor }, select: { parentId: true } });
      if (!parent) throw new BusinessRuleException('DEPARTMENT_NOT_FOUND', 'Parent department not found', 422);
      cursor = parent.parentId;
    }
  }

  private async assertNoPeople(tx: Tx, where: Prisma.EmployeeWhereInput, message: string) {
    if ((await tx.employee.count({ where: { ...where, status: { in: ACTIVE_STATUSES } } })) > 0) throw new BusinessRuleException('IN_USE', message, 422);
  }

  createDepartment(ctx: RequestContext, meta: RequestMetadata, dto: CreateDepartmentDto) {
    return this.write(ctx, meta, 'department', 'create', async (tx) => {
      await this.assertNoCycle(tx, null, dto.parentId);
      await this.assertEmployee(tx, dto.headEmployeeId, 'The department head');
      const d = await tx.department.create({ data: { companyId: ctx.companyId, ...dto } });
      return { after: this.department(d) };
    });
  }

  updateDepartment(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateDepartmentDto) {
    return this.write(ctx, meta, 'department', 'update', async (tx) => {
      const before = await tx.department.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!before) throw notFound('Department');
      if (dto.parentId !== undefined) await this.assertNoCycle(tx, id, dto.parentId);
      await this.assertEmployee(tx, dto.headEmployeeId, 'The department head');
      if (dto.isActive === false) {
        await this.assertNoPeople(tx, { departmentId: id }, 'This department still has active employees');
        if ((await tx.department.count({ where: { parentId: id, isActive: true } })) > 0) throw new BusinessRuleException('IN_USE', 'This department still has active sub-departments', 422);
        if ((await tx.team.count({ where: { departmentId: id, isActive: true } })) > 0) throw new BusinessRuleException('IN_USE', 'This department still has active teams', 422);
      }
      const res = await tx.department.updateMany({ where: { id, version: dto.version }, data: { name: dto.name, parentId: dto.parentId, headEmployeeId: dto.headEmployeeId, isActive: dto.isActive, version: { increment: 1 } } });
      if (res.count === 0) throw versionMismatch();
      return { before: this.department(before), after: this.department(await tx.department.findUniqueOrThrow({ where: { id } })) };
    });
  }

  // ======================================================================== teams

  private team(t: Prisma.TeamGetPayload<object>) {
    return { id: t.id, departmentId: t.departmentId, name: t.name, leadEmployeeId: t.leadEmployeeId, isActive: t.isActive, version: t.version };
  }

  async listTeams(ctx: RequestContext, q: ListTeamsDto) {
    const where = this.search<Prisma.TeamWhereInput>(q, q.departmentId ? { departmentId: q.departmentId } : {}, ['name']);
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const items = await tx.team.findMany({ where, orderBy: buildOrderBy(q.sort, ['name'], 'name'), ...pageArgs(q) });
      return toPage(items.map((t) => this.team(t)), await tx.team.count({ where }), q);
    });
  }

  createTeam(ctx: RequestContext, meta: RequestMetadata, dto: CreateTeamDto) {
    return this.write(ctx, meta, 'team', 'create', async (tx) => {
      if (!(await tx.department.findFirst({ where: { id: dto.departmentId, isActive: true } }))) throw new BusinessRuleException('DEPARTMENT_NOT_FOUND', 'Department not found or inactive', 422);
      await this.assertEmployee(tx, dto.leadEmployeeId, 'The team lead');
      const t = await tx.team.create({ data: { companyId: ctx.companyId, ...dto } });
      return { after: this.team(t) };
    });
  }

  updateTeam(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateTeamDto) {
    return this.write(ctx, meta, 'team', 'update', async (tx) => {
      const before = await tx.team.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!before) throw notFound('Team');
      await this.assertEmployee(tx, dto.leadEmployeeId, 'The team lead');
      if (dto.isActive === false) await this.assertNoPeople(tx, { teamId: id }, 'This team still has active employees');
      const res = await tx.team.updateMany({ where: { id, version: dto.version }, data: { name: dto.name, leadEmployeeId: dto.leadEmployeeId, isActive: dto.isActive, version: { increment: 1 } } });
      if (res.count === 0) throw versionMismatch();
      return { before: this.team(before), after: this.team(await tx.team.findUniqueOrThrow({ where: { id } })) };
    });
  }
}
