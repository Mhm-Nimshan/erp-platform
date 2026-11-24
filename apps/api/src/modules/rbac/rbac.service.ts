import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';

export interface CompanyAccess {
  permissions: ReadonlySet<string>;
  /** null = all branches */
  branchIds: readonly string[] | null;
  assignmentCount: number;
}

/** Resolves what a user may do in a company from role assignments. The only reader of the identity tables. */
@Injectable()
export class RbacService {
  constructor(private readonly prisma: PrismaService) {}

  async loadAccess(userId: string, companyId: string): Promise<CompanyAccess> {
    // roles are RLS-protected, so read inside the tenant transaction (system roles are visible to everyone).
    const assignments = await this.prisma.withTenant({ companyId }, (tx) =>
      tx.userRoleAssignment.findMany({
        where: { userId, companyId },
        include: { role: { include: { permissions: { include: { permission: true } } } } },
      }),
    );
    const permissions = new Set<string>();
    let allBranches = false;
    const branches = new Set<string>();
    for (const a of assignments) {
      for (const rp of a.role.permissions) permissions.add(rp.permission.key);
      if (a.branchId === null) allBranches = true;
      else branches.add(a.branchId);
    }
    return { permissions, branchIds: allBranches ? null : [...branches], assignmentCount: assignments.length };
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
    await tx.userSession.updateMany({ where: { userId, companyId, revokedAt: null }, data: { revokedAt: new Date() } });
    return removed.count;
  }
}
