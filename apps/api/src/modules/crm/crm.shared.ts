import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { RequestContext } from '../../common/auth/request-context';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { Prisma } from '../../generated/prisma/client';
import { parseIsoDate } from './crm.logic';

export type Tx = Prisma.TransactionClient;

export const VIEW_ALL = 'crm.records.view_all';

export const invalid = (field: string, message: string) =>
  new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Validation failed', details: [{ field, message }] });

export function parseDate(s: string, field: string): Date {
  const d = parseIsoDate(s);
  if (!d) throw invalid(field, 'is not a real calendar date');
  return d;
}

export const isoDate = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);

/** Branch rule: records without a branch are company-wide; records with one are limited to the caller's branches. */
export function branchScope(ctx: RequestContext): { OR: [{ branchId: null }, { branchId: { in: string[] } }] } | Record<string, never> {
  return ctx.branchIds ? { OR: [{ branchId: null }, { branchId: { in: [...ctx.branchIds] } }] } : {};
}

/** Own-record rule for people without crm.records.view_all: they see what they own, are assigned, or created. */
export function ownerScope(ctx: RequestContext, fields: readonly string[]): { OR: Record<string, string>[] } | Record<string, never> {
  if (ctx.permissions.has(VIEW_ALL)) return {};
  return { OR: [...fields, 'createdBy'].map((f) => ({ [f]: ctx.userId })) };
}

export function assertBranchAllowed(ctx: RequestContext, branchId: string | null | undefined): void {
  if (branchId && ctx.branchIds && !ctx.branchIds.includes(branchId)) {
    throw new ForbiddenException({ code: 'FORBIDDEN', message: 'That branch is outside your access' });
  }
}

/** The branch must exist in the company and be active. */
export async function assertBranch(tx: Tx, ctx: RequestContext, branchId: string | null | undefined): Promise<void> {
  if (!branchId) return;
  assertBranchAllowed(ctx, branchId);
  const b = await tx.branch.findFirst({ where: { id: branchId, companyId: ctx.companyId, isActive: true }, select: { id: true } });
  if (!b) throw new BusinessRuleException('BRANCH_NOT_FOUND', 'Branch not found or inactive', 422);
}

/** Owners and assignees must be active users with access to this company (identity tables are global, so we filter). */
export async function assertCompanyUser(tx: Tx, companyId: string, userId: string | null | undefined, what = 'User'): Promise<void> {
  if (!userId) return;
  const u = await tx.user.findFirst({ where: { id: userId, status: 'active', assignments: { some: { companyId } } }, select: { id: true } });
  if (!u) throw new BusinessRuleException('USER_NOT_FOUND', `${what} not found or has no access to this company`, 422);
}

export async function userName(tx: Tx, userId: string): Promise<string> {
  const u = await tx.user.findUnique({ where: { id: userId }, select: { fullName: true } });
  return u?.fullName ?? 'Someone';
}

export async function companyToday(tx: Tx, companyId: string): Promise<string> {
  const c = await tx.company.findUniqueOrThrow({ where: { id: companyId }, select: { timezone: true } });
  return new Intl.DateTimeFormat('en-CA', { timeZone: c.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export async function companyCurrency(tx: Tx, companyId: string): Promise<string> {
  return (await tx.company.findUniqueOrThrow({ where: { id: companyId }, select: { baseCurrency: true } })).baseCurrency;
}

export const DECIMAL_MONEY = /^\d{1,15}(\.\d{1,2})?$/;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const PHONE_RE = /^\+?[0-9 ()-]{7,20}$/;
