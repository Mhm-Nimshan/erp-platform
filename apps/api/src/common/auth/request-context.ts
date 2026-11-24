import type { Request } from 'express';
import type { TenantContext } from '../../database/tenant-context';

/**
 * Per-request identity and scope. Built by the AuthGuard from the verified session and the user's
 * role assignments. NEVER built from request bodies, params or headers supplied by the client.
 */
export interface RequestContext {
  userId: string;
  sessionId: string;
  /** Active company, validated against the user's assignments. */
  companyId: string;
  /** Branch IDs the user may access in the active company; null means all branches. */
  branchIds: readonly string[] | null;
  permissions: ReadonlySet<string>;
}

export const toTenant = (ctx: RequestContext): TenantContext => ({ companyId: ctx.companyId });

/** Express request carrying the authenticated context (set by the AuthGuard). */
export type RequestWithContext = Request & { ctx?: RequestContext };
