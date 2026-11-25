import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { RequestContext } from '../../common/auth/request-context';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { Prisma } from '../../generated/prisma/client';
import { notFound } from '../rbac/guards';
import { DecimalInput, parseIsoDate, toIsoDate } from './projects.logic';

export type Tx = Prisma.TransactionClient;

export const D = (n: DecimalInput) => new Prisma.Decimal(n);
export const money = (n: DecimalInput): string => new Prisma.Decimal(n).toFixed(2);
export const rateStr = (n: DecimalInput): string => new Prisma.Decimal(n).toFixed(4);
export const hoursStr = (n: DecimalInput): string => new Prisma.Decimal(n).toFixed(2);

export const LIVE_EMPLOYEE_STATUSES = ['active', 'suspended'] as const;
export const NIL_UUID = '00000000-0000-0000-0000-000000000000';

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const DECIMAL_MONEY = /^\d{1,15}(\.\d{1,4})?$/;
export const DECIMAL_HOURS = /^\d{1,8}(\.\d{1,2})?$/;
export const DECIMAL_PCT = /^\d{1,3}(\.\d{1,2})?$/;

export const invalid = (field: string, message: string) =>
  new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Validation failed', details: [{ field, message }] });

export function parseDate(s: string, field: string): Date {
  const d = parseIsoDate(s);
  if (!d) throw invalid(field, 'is not a real calendar date');
  return d;
}

export const isoDate = (d: Date | null | undefined): string | null => toIsoDate(d);

/** Users with projects.view or projects.manage see all projects within their branch scope. */
export function canViewAllProjects(ctx: RequestContext): boolean {
  return ctx.permissions.has('projects.view') || ctx.permissions.has('projects.manage');
}

/** Branch rule: company-wide records (branchId null) or records in one of the caller's branches. */
export function branchScope(ctx: RequestContext): { OR: [{ branchId: null }, { branchId: { in: string[] } }] } | Record<string, never> {
  return ctx.branchIds ? { OR: [{ branchId: null }, { branchId: { in: [...ctx.branchIds] } }] } : {};
}

export function isBranchInScope(ctx: RequestContext, branchId: string | null | undefined): boolean {
  if (!ctx.branchIds || !branchId) return true;
  return ctx.branchIds.includes(branchId);
}

export function assertBranchAllowed(ctx: RequestContext, branchId: string | null | undefined): void {
  if (branchId && ctx.branchIds && !ctx.branchIds.includes(branchId)) {
    throw new ForbiddenException({ code: 'FORBIDDEN', message: 'That branch is outside your access' });
  }
}

export async function assertBranch(tx: Tx, ctx: RequestContext, branchId: string | null | undefined): Promise<void> {
  if (!branchId) return;
  assertBranchAllowed(ctx, branchId);
  const b = await tx.branch.findFirst({ where: { id: branchId, companyId: ctx.companyId, isActive: true }, select: { id: true } });
  if (!b) throw new BusinessRuleException('BRANCH_NOT_FOUND', 'Branch not found or inactive', 422);
}

export async function ownEmployee(tx: Tx, ctx: RequestContext) {
  return tx.employee.findFirst({
    where: { userId: ctx.userId, companyId: ctx.companyId },
    select: { id: true, employeeNo: true, firstName: true, lastName: true, branchId: true, status: true, userId: true },
  });
}

export async function assertLiveEmployee(
  tx: Tx,
  ctx: RequestContext,
  employeeId: string,
  opts?: { enforceBranch?: boolean; label?: string },
) {
  const emp = await tx.employee.findFirst({
    where: {
      id: employeeId,
      companyId: ctx.companyId,
      ...(opts?.enforceBranch && ctx.branchIds ? { branchId: { in: [...ctx.branchIds] } } : {}),
    },
    select: { id: true, employeeNo: true, firstName: true, lastName: true, branchId: true, status: true, userId: true },
  });
  if (!emp) throw new BusinessRuleException('EMPLOYEE_NOT_FOUND', `${opts?.label ?? 'Employee'} not found`, 422);
  if (!(LIVE_EMPLOYEE_STATUSES as readonly string[]).includes(emp.status)) {
    throw new BusinessRuleException('EMPLOYEE_INACTIVE', `${opts?.label ?? 'Employee'} is not active`, 422);
  }
  return emp;
}

export async function lockProject(tx: Tx, projectId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM projects WHERE id = ${projectId}::uuid FOR UPDATE`;
}

/**
 * Loads a project if visible to the caller, else throws 404 (never leaking existence across companies/branches/membership).
 * - With `projects.view` or `projects.manage`: visible if in branch scope.
 * - Without either: visible only if the caller's linked employee is an active member or manager of the project.
 */
export async function loadVisibleProject(tx: Tx, ctx: RequestContext, projectId: string) {
  const project = await tx.project.findFirst({
    where: { id: projectId, companyId: ctx.companyId },
    include: {
      manager: { select: { id: true, employeeNo: true, firstName: true, lastName: true } },
      branch: { select: { id: true, code: true, name: true } },
    },
  });
  if (!project) throw notFound('Project');

  if (canViewAllProjects(ctx)) {
    if (!isBranchInScope(ctx, project.branchId)) throw notFound('Project');
    return project;
  }

  const own = await ownEmployee(tx, ctx);
  if (!own) throw notFound('Project');
  if (project.managerId === own.id) return project;
  const member = await tx.projectMember.findFirst({
    where: { projectId: project.id, companyId: ctx.companyId, employeeId: own.id, isActive: true },
    select: { id: true },
  });
  if (!member) throw notFound('Project');
  return project;
}

/** Loads a project that must be in the caller's branch scope (used by management/cost operations). */
export async function loadManagedProject(tx: Tx, ctx: RequestContext, projectId: string) {
  const project = await tx.project.findFirst({
    where: { id: projectId, companyId: ctx.companyId },
    include: {
      manager: { select: { id: true, employeeNo: true, firstName: true, lastName: true } },
      branch: { select: { id: true, code: true, name: true } },
    },
  });
  if (!project || !isBranchInScope(ctx, project.branchId)) throw notFound('Project');
  return project;
}

export function employeeSummary(e: { id: string; employeeNo: string; firstName: string; lastName: string } | null) {
  return e ? { id: e.id, employeeNo: e.employeeNo, fullName: `${e.firstName} ${e.lastName}` } : null;
}

export function isPrismaUniqueError(err: unknown, hint?: string): boolean {
  const code = (err as { code?: string })?.code;
  if (code !== 'P2002') return false;
  if (!hint) return true;
  return String((err as Error)?.message ?? err).includes(hint);
}
