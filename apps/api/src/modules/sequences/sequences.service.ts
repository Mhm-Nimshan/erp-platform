import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { RequestMetadata } from '../../common/auth/request-meta';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound } from '../rbac/guards';
import { SEQUENCE_DEFAULTS, SEQUENCE_KEYS } from './sequence.keys';

export interface IssuedNumber {
  value: number;
  /** e.g. INV-2026-00042 */
  formatted: string;
}

export function formatNumber(prefix: string, period: string, padding: number, value: number): string {
  return `${prefix}${period ? `${period}-` : ''}${String(value).padStart(padding, '0')}`;
}

@Injectable()
export class SequencesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Allocates the next document number inside the CALLER's transaction. One atomic upsert increments the counter,
   * so concurrent allocations never collide. Because the increment commits or rolls back with the business
   * document, rolled-back documents do not burn numbers (the series stays gapless unless data is deleted).
   * Concurrent allocators for the same key queue on the counter row until the first commits.
   */
  async next(tx: Prisma.TransactionClient, companyId: string, key: string, at = new Date()): Promise<IssuedNumber> {
    const def = SEQUENCE_DEFAULTS[key];
    if (!def) throw new Error(`Unknown sequence key "${key}"`);
    const [cfg, company] = await Promise.all([
      tx.numberSequenceConfig.findUnique({ where: { companyId_key: { companyId, key } } }),
      tx.company.findUniqueOrThrow({ where: { id: companyId }, select: { timezone: true } }),
    ]);
    const prefix = cfg?.prefix ?? def.prefix;
    const padding = cfg?.padding ?? def.padding;
    const resetPeriod = cfg?.resetPeriod ?? def.resetPeriod;
    // The financial year boundary is the company's local New Year, not UTC's.
    const period = resetPeriod === 'yearly'
      ? new Intl.DateTimeFormat('en', { timeZone: company.timezone, year: 'numeric' }).format(at)
      : '';

    // MySQL has no INSERT ... RETURNING: make sure the counter row exists (taking its row lock), read it, bump it.
    // The lock is held until the caller's transaction ends, so concurrent allocators queue exactly as before.
    await tx.$executeRaw`
      INSERT INTO number_sequences (id, company_id, \`key\`, period, next_value)
      VALUES (${randomUUID()}, ${companyId}, ${key}, ${period}, 1)
      ON DUPLICATE KEY UPDATE next_value = next_value`;
    const rows = await tx.$queryRaw<{ next_value: number }[]>`
      SELECT next_value FROM number_sequences
      WHERE company_id = ${companyId} AND \`key\` = ${key} AND period = ${period} FOR UPDATE`;
    const value = Number(rows[0]!.next_value);
    await tx.$executeRaw`
      UPDATE number_sequences SET next_value = ${value + 1}
      WHERE company_id = ${companyId} AND \`key\` = ${key} AND period = ${period}`;
    return { value, formatted: formatNumber(prefix, period, padding, value) };
  }

  // ----------------------------------------------------------------------- admin

  async list(ctx: RequestContext) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [configs, counters] = await Promise.all([tx.numberSequenceConfig.findMany(), tx.numberSequence.findMany()]);
      return SEQUENCE_KEYS.map((key) => {
        const def = SEQUENCE_DEFAULTS[key]!;
        const cfg = configs.find((c) => c.key === key);
        const prefix = cfg?.prefix ?? def.prefix;
        const padding = cfg?.padding ?? def.padding;
        const resetPeriod = cfg?.resetPeriod ?? def.resetPeriod;
        const latest = counters.filter((c) => c.key === key).sort((a, b) => b.period.localeCompare(a.period))[0];
        return {
          key, description: def.description, prefix, padding, resetPeriod, customized: !!cfg,
          issued: latest ? latest.nextValue - 1 : 0,
          next: formatNumber(prefix, latest?.period ?? (resetPeriod === 'yearly' ? String(new Date().getUTCFullYear()) : ''), padding, (latest?.nextValue ?? 1)),
        };
      });
    });
  }

  async configure(ctx: RequestContext, meta: RequestMetadata, key: string, dto: { prefix: string; padding: number; resetPeriod: 'never' | 'yearly' }) {
    if (!SEQUENCE_DEFAULTS[key]) throw notFound('Sequence');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.numberSequenceConfig.findUnique({ where: { companyId_key: { companyId: ctx.companyId, key } } });
      const row = await tx.numberSequenceConfig.upsert({
        where: { companyId_key: { companyId: ctx.companyId, key } },
        update: dto,
        create: { companyId: ctx.companyId, key, ...dto },
      }).catch(() => {
        throw new BusinessRuleException('INVALID_SEQUENCE', 'Invalid sequence configuration', 422);
      });
      await this.audit.recordInTx(tx, {
        companyId: ctx.companyId, userId: ctx.userId, module: 'sequences', action: 'configure', entityType: 'number_sequence',
        entityId: key, before: before ? { prefix: before.prefix, padding: before.padding, resetPeriod: before.resetPeriod } : null,
        after: dto, ip: meta.ip, correlationId: meta.correlationId,
      });
      return row;
    }).then(() => this.list(ctx)).then((all) => all.find((s) => s.key === key)!);
  }
}
