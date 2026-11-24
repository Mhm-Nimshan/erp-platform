import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { CursorPage } from '../../common/http/api-response';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from './audit.service';

class ListAuditDto {
  @IsOptional() @IsString() @MaxLength(50) module?: string;
  @IsOptional() @IsString() @MaxLength(50) action?: string;
  @IsOptional() @IsString() @MaxLength(50) entityType?: string;
  @IsOptional() @IsString() @MaxLength(100) entityId?: string;
  @IsOptional() @IsUUID() userId?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  /** Return rows older than this sequence number (value of meta.nextCursor). */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) cursor?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit: number = 50;
}

@ApiTags('audit')
@Controller('audit-logs')
export class AuditController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Newest first, cursor paginated. Only the active company's chain is visible (RLS). */
  @Get() @RequirePermissions('audit.view')
  async list(@CurrentContext() ctx: RequestContext, @Query() q: ListAuditDto) {
    const where: Prisma.AuditLogWhereInput = {
      companyId: ctx.companyId,
      seq: q.cursor ? { lt: q.cursor } : { not: null },
      ...(q.module ? { module: q.module } : {}),
      ...(q.action ? { action: q.action } : {}),
      ...(q.entityType ? { entityType: q.entityType } : {}),
      ...(q.entityId ? { entityId: q.entityId } : {}),
      ...(q.userId ? { userId: q.userId } : {}),
      ...((q.from || q.to) ? { createdAt: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) } } : {}),
    };
    const rows = await this.prisma.withTenant(toTenant(ctx), (tx) =>
      tx.auditLog.findMany({ where, orderBy: { seq: 'desc' }, take: q.limit + 1 }),
    );
    const page = rows.slice(0, q.limit);
    const next = rows.length > q.limit ? String(page[page.length - 1]?.seq) : null;
    return new CursorPage(
      page.map((r) => ({
        id: r.id, seq: r.seq, userId: r.userId, module: r.module, action: r.action, entityType: r.entityType,
        entityId: r.entityId, before: r.before, after: r.after, ip: r.ip, correlationId: r.correlationId,
        hash: r.hash, createdAt: r.createdAt,
      })),
      next,
      q.limit,
    );
  }

  /** Recomputes the hash chain; `ok: false` with `brokenAtSeq` means history was altered. */
  @Get('verify') @RequirePermissions('audit.view')
  verify(@CurrentContext() ctx: RequestContext) {
    return this.audit.verifyChain(ctx.companyId);
  }
}
