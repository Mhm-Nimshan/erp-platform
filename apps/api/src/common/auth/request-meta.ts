import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { AuditEntry } from '../../modules/audit/audit.service';
import type { RequestContext } from './request-context';

export interface RequestMetadata {
  ip?: string;
  correlationId?: string;
}

/** Injects client IP and correlation id, used to enrich audit rows. */
export const RequestMeta = createParamDecorator((_: unknown, host: ExecutionContext): RequestMetadata => {
  const req = host.switchToHttp().getRequest<Request>();
  return { ip: req.ip, correlationId: req.id !== undefined ? String(req.id) : undefined };
});

/** Builds a tenant audit entry from the request context so call sites state only what changed. */
export const auditEntry = (
  ctx: RequestContext,
  meta: RequestMetadata,
  e: Pick<AuditEntry, 'module' | 'action' | 'entityType' | 'entityId' | 'before' | 'after'>,
): AuditEntry & { companyId: string } => ({
  ...e,
  companyId: ctx.companyId,
  userId: ctx.userId,
  ip: meta.ip,
  correlationId: meta.correlationId,
});
