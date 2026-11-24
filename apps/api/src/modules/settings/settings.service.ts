import { BadRequestException, Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { RequestMetadata } from '../../common/auth/request-meta';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound } from '../rbac/guards';
import { SETTING_DEFINITIONS, SETTING_KEYS } from './settings.definitions';

@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Typed read for other modules, inside their transaction. Falls back to the declared default. */
  async getInTx<T = unknown>(tx: Prisma.TransactionClient, companyId: string, key: string): Promise<T> {
    const def = SETTING_DEFINITIONS[key];
    if (!def) throw new Error(`Unknown setting "${key}"`);
    const row = await tx.setting.findUnique({ where: { companyId_key: { companyId, key } } });
    return (row ? row.value : def.default) as T;
  }

  async list(ctx: RequestContext) {
    const rows = await this.prisma.withTenant(toTenant(ctx), (tx) => tx.setting.findMany({ where: { companyId: ctx.companyId } }));
    return SETTING_KEYS.map((key) => {
      const def = SETTING_DEFINITIONS[key]!;
      const row = rows.find((r) => r.key === key);
      return { key, value: row ? row.value : def.default, default: def.default, customized: !!row, description: def.description };
    });
  }

  async set(ctx: RequestContext, meta: RequestMetadata, key: string, value: unknown) {
    const def = SETTING_DEFINITIONS[key];
    if (!def) throw notFound('Setting');
    const parsed = def.schema.safeParse(value);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR', message: 'Validation failed',
        details: [{ field: 'value', message: parsed.error.issues.map((i) => i.message).join('; ') }],
      });
    }
    await this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.setting.findUnique({ where: { companyId_key: { companyId: ctx.companyId, key } } });
      await tx.setting.upsert({
        where: { companyId_key: { companyId: ctx.companyId, key } },
        update: { value: parsed.data as Prisma.InputJsonValue, updatedBy: ctx.userId },
        create: { companyId: ctx.companyId, key, value: parsed.data as Prisma.InputJsonValue, updatedBy: ctx.userId },
      });
      await this.audit.recordInTx(tx, {
        companyId: ctx.companyId, userId: ctx.userId, module: 'settings', action: 'update', entityType: 'setting', entityId: key,
        before: before ? { value: before.value } : { value: def.default, isDefault: true }, after: { value: parsed.data },
        ip: meta.ip, correlationId: meta.correlationId,
      });
    });
    return (await this.list(ctx)).find((s) => s.key === key)!;
  }

  async reset(ctx: RequestContext, meta: RequestMetadata, key: string) {
    if (!SETTING_DEFINITIONS[key]) throw notFound('Setting');
    await this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.setting.findUnique({ where: { companyId_key: { companyId: ctx.companyId, key } } });
      await tx.setting.deleteMany({ where: { companyId: ctx.companyId, key } });
      if (before) {
        await this.audit.recordInTx(tx, {
          companyId: ctx.companyId, userId: ctx.userId, module: 'settings', action: 'reset', entityType: 'setting', entityId: key,
          before: { value: before.value }, ip: meta.ip, correlationId: meta.correlationId,
        });
      }
    });
    return (await this.list(ctx)).find((s) => s.key === key)!;
  }
}
