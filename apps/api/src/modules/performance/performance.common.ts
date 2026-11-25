import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { RequestContext } from '../../common/auth/request-context';
import { Prisma } from '../../generated/prisma/client';
import { DEFAULT_RATING_SCALE } from './performance.logic';

export type Tx = Prisma.TransactionClient;
export const D = (n: number | string | Prisma.Decimal) => new Prisma.Decimal(n);
export const LIVE = ['active', 'suspended'];
export const NO_ID = '00000000-0000-0000-0000-000000000000';

export const iso = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);
export const fullName = (e: { firstName: string; lastName: string }) => `${e.firstName} ${e.lastName}`;
export const forbidden = (message = 'Access denied') => new ForbiddenException({ code: 'FORBIDDEN', message });
export const invalid = (field: string, message: string) =>
  new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Validation failed', details: [{ field, message }] });

/** Parses YYYY-MM-DD as a real calendar date (rejects 2026-02-30 and the like). */
export function parseDate(s: string, field: string): Date {
  const d = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) throw invalid(field, 'is not a real calendar date');
  return d;
}

/** "Today" in the company's time zone as YYYY-MM-DD. */
export async function companyToday(tx: Tx, companyId: string): Promise<string> {
  const c = await tx.company.findUniqueOrThrow({ where: { id: companyId }, select: { timezone: true } });
  return new Intl.DateTimeFormat('en-CA', { timeZone: c.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export const addDaysIso = (s: string, n: number): string => new Date(new Date(`${s}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);

export const ownEmployee = (tx: Tx, ctx: RequestContext) => tx.employee.findFirst({ where: { userId: ctx.userId, companyId: ctx.companyId } });

/** Serialises changes that must not race for one employee (goal weights). */
export async function lockEmployee(tx: Tx, id: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM employees WHERE id = ${id}::uuid FOR UPDATE`;
}

export const inBranchScope = (ctx: RequestContext, branchId: string): boolean => !ctx.branchIds || ctx.branchIds.includes(branchId);

/** The company's rating scale; the default five levels are written the first time it is needed. */
export async function ensureScale(tx: Tx, companyId: string) {
  let levels = await tx.perfRatingLevel.findMany({ orderBy: { value: 'asc' } });
  if (levels.length === 0) {
    await tx.perfRatingLevel.createMany({ data: DEFAULT_RATING_SCALE.map((l) => ({ companyId, value: l.value, label: l.label })), skipDuplicates: true });
    levels = await tx.perfRatingLevel.findMany({ orderBy: { value: 'asc' } });
  }
  return levels;
}
