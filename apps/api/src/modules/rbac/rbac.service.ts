import { Injectable } from '@nestjs/common';
import { cacheTtlMs, TtlCache } from '../../common/cache/ttl-cache';
import { PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';

export interface CompanyAccess {
  permissions: ReadonlySet<string>;
  /** null = all branches */
  branchIds: readonly string[] | null;
  assignmentCount: number;
}

/**
 * Resolves what a user may do in a company from role assignments. The only reader of the identity tables.
 *
 * `loadAccess` runs on EVERY authenticated request, so its result is cached per user and company for a short time
 * (RBAC_CACHE_TTL_SECONDS, default 30, 0 disables; off under NODE_ENV=test). Any committed write to roles, role
 * permissions, assignments or per-user overrides clears the cache in this process immediately (see PrismaService.onAccessChanged); other
 * API instances pick the change up within the TTL. Session revocation and user status are NOT cached: the AuthGuard
 * checks them on every request, so logout, "remove access" and deactivation still take effect at once.
 */
@Injectable()
export class RbacService {
  private readonly cache = new TtlCache<CompanyAccess>(cacheTtlMs('RBAC_CACHE_TTL_SECONDS', 30), 5000);

  constructor(private readonly prisma: PrismaService) {
    this.prisma.onAccessChanged(() => this.cache.clear());
  }

  loadAccess(userId: string, companyId: string): Promise<CompanyAccess> {
    return this.cache.getOrLoad(`${userId}:${companyId}`, () => this.queryAccess(userId, companyId));
  }

  /** Drops every cached access entry (e.g. after an out-of-band change). */
  invalidateAll(): void {
    this.cache.clear();
  }

  private async queryAccess(userId: string, companyId: string): Promise<CompanyAccess> {
    // roles are tenant scoped (system roles are visible to everyone); read-only, so no transaction is needed.
    const [assignments, overrides] = await this.prisma.withTenantRead({ companyId }, (db) =>
      Promise.all([
        db.userRoleAssignment.findMany({
          where: { userId, companyId },
          select: {
            branchId: true,
            role: { select: { permissions: { select: { permission: { select: { key: true } } } } } },
          },
        }),
        db.userPermissionOverride.findMany({ where: { userId }, select: { effect: true, permission: { select: { key: true } } } }),
      ]),
    );
    const permissions = new Set<string>();
    let allBranches = false;
    const branches = new Set<string>();
    for (const a of assignments) {
      for (const rp of a.role.permissions) permissions.add(rp.permission.key);
      if (a.branchId === null) allBranches = true;
      else branches.add(a.branchId);
    }
    // Per-user exceptions refine the roles; without any role the user has no access to the company at all.
    if (assignments.length > 0) {
      for (const o of overrides) {
        if (o.effect === 'grant') permissions.add(o.permission.key);
        else permissions.delete(o.permission.key);
      }
    }
    // Shared between requests while cached: freeze so no caller can mutate another request's access.
    return Object.freeze({
      permissions,
      branchIds: allBranches ? null : Object.freeze([...branches]),
      assignmentCount: assignments.length,
    });
  }

  /** Companies the user has at least one role in. */
  async listCompanies(userId: string): Promise<{ id: string; name: string }[]> {
    const rows = await this.prisma.userRoleAssignment.findMany({
      where: { userId },
      distinct: ['companyId'],
      include: { company: true },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => ({ id: r.company.id, name: r.company.name }));
  }

  async hasCompanyAccess(userId: string, companyId: string): Promise<boolean> {
    return (await this.prisma.userRoleAssignment.count({ where: { userId, companyId } })) > 0;
  }

  /**
   * Removes ALL of a user's roles in one company and ends their sessions there (used when an employee leaves).
   * Runs in the caller's transaction. Other companies are untouched. Returns how many assignments were removed.
   */
  async revokeCompanyAccess(tx: Prisma.TransactionClient, userId: string, companyId: string): Promise<number> {
    const removed = await tx.userRoleAssignment.deleteMany({ where: { userId, companyId } });
    await tx.userPermissionOverride.deleteMany({ where: { userId, companyId } });
    await tx.userSession.updateMany({ where: { userId, companyId, revokedAt: null }, data: { revokedAt: new Date() } });
    return removed.count;
  }
}
