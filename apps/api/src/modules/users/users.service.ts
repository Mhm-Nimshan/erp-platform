import { BadRequestException, Injectable } from '@nestjs/common';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { PasswordService } from '../auth/password.service';
import { passwordPolicyViolation } from '../auth/password-policy';
import { assertGrantable, assertNotSelf, notFound, versionMismatch } from '../rbac/guards';
import { AssignRoleDto, CreateUserDto, ListUsersDto, SetUserPermissionsDto, UpdateUserDto } from './dto/user.dto';

const includeFor = (companyId: string) =>
  ({
    assignments: { where: { companyId }, include: { role: true } },
    permissionOverrides: { where: { companyId }, include: { permission: true } },
  }) satisfies Prisma.UserInclude;
type UserRow = Prisma.UserGetPayload<{ include: ReturnType<typeof includeFor> }>;

/** Never includes password hashes or MFA secrets. */
const view = (u: UserRow) => ({
  id: u.id, email: u.email, fullName: u.fullName, status: u.status, mfaEnabled: u.mfaEnabled, version: u.version, createdAt: u.createdAt,
  roles: u.assignments.map((a) => ({ assignmentId: a.id, roleId: a.roleId, roleName: a.role.name, branchId: a.branchId })),
  customPermissions: u.permissionOverrides.length,
});

const overrideKeys = (u: UserRow, effect: 'grant' | 'deny') =>
  u.permissionOverrides.filter((o) => o.effect === effect).map((o) => o.permission.key).sort();

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly passwords: PasswordService,
  ) {}

  /** A user belongs to a company when they hold at least one role there. */
  private inCompany(ctx: RequestContext): Prisma.UserWhereInput {
    return { assignments: { some: { companyId: ctx.companyId } } };
  }

  async list(ctx: RequestContext, q: ListUsersDto) {
    const where: Prisma.UserWhereInput = {
      ...this.inCompany(ctx),
      ...(q.status ? { status: q.status } : {}),
      ...(q.roleId ? { assignments: { some: { companyId: ctx.companyId, roleId: q.roleId } } } : {}),
      ...(q.q ? { OR: [{ email: { contains: q.q } }, { fullName: { contains: q.q } }] } : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['email', 'fullName', 'createdAt'], 'fullName');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const items = await tx.user.findMany({ where, orderBy, include: includeFor(ctx.companyId), ...pageArgs(q) });
      const total = await tx.user.count({ where });
      return toPage(items.map(view), total, q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    const u = await this.prisma.withTenant(toTenant(ctx), (tx) =>
      tx.user.findFirst({ where: { id, ...this.inCompany(ctx) }, include: includeFor(ctx.companyId) }),
    );
    if (!u) throw notFound('User');
    return view(u);
  }

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateUserDto) {
    const email = dto.email.trim().toLowerCase();
    const problem = passwordPolicyViolation(dto.password, email);
    if (problem) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Validation failed', details: [{ field: 'password', message: problem }] });
    }
    const passwordHash = await this.passwords.hash(dto.password); // slow by design; do it outside the transaction

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await this.loadGrantableRole(ctx, tx, dto.roleId);
      await this.assertBranch(tx, ctx, dto.branchId);
      // A duplicate email surfaces as 409 CONFLICT via the global filter (P2002).
      const user = await tx.user.create({ data: { email, fullName: dto.fullName, passwordHash } });
      await tx.userRoleAssignment.create({ data: { userId: user.id, roleId: dto.roleId, companyId: ctx.companyId, branchId: dto.branchId ?? null } });
      const created = await tx.user.findUniqueOrThrow({ where: { id: user.id }, include: includeFor(ctx.companyId) });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'users', action: 'create', entityType: 'user', entityId: user.id, after: view(created) }));
      return view(created);
    });
  }

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateUserDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.user.findFirst({ where: { id, ...this.inCompany(ctx) }, include: includeFor(ctx.companyId) });
      if (!before) throw notFound('User');
      const res = await tx.user.updateMany({ where: { id, version: dto.version }, data: { fullName: dto.fullName, version: { increment: 1 } } });
      if (res.count === 0) throw versionMismatch();
      const after = await tx.user.findUniqueOrThrow({ where: { id }, include: includeFor(ctx.companyId) });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'users', action: 'update', entityType: 'user', entityId: id, before: view(before), after: view(after) }));
      return view(after);
    });
  }

  /**
   * Removes the user's access to THIS company only (users are global and may belong to others) and
   * ends their sessions here. Cannot be used on yourself or on someone more privileged than you.
   */
  async removeAccess(ctx: RequestContext, meta: RequestMetadata, id: string): Promise<void> {
    assertNotSelf(ctx, id);
    await this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const target = await tx.user.findFirst({ where: { id, ...this.inCompany(ctx) }, include: includeFor(ctx.companyId) });
      if (!target) throw notFound('User');
      for (const a of target.assignments) assertGrantable(ctx.permissions, await this.rolePermissionKeys(tx, a.roleId));
      assertGrantable(ctx.permissions, overrideKeys(target, 'grant'));
      await tx.userRoleAssignment.deleteMany({ where: { userId: id, companyId: ctx.companyId } });
      await tx.userPermissionOverride.deleteMany({ where: { userId: id } });
      await tx.userSession.updateMany({ where: { userId: id, companyId: ctx.companyId, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'users', action: 'remove_access', entityType: 'user', entityId: id, before: view(target) }));
    });
  }

  async addAssignment(ctx: RequestContext, meta: RequestMetadata, id: string, dto: AssignRoleDto) {
    assertNotSelf(ctx, id);
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      if (!(await tx.user.findFirst({ where: { id, ...this.inCompany(ctx) }, select: { id: true } }))) throw notFound('User');
      await this.loadGrantableRole(ctx, tx, dto.roleId);
      await this.assertBranch(tx, ctx, dto.branchId);
      const a = await tx.userRoleAssignment.create({ data: { userId: id, roleId: dto.roleId, companyId: ctx.companyId, branchId: dto.branchId ?? null } });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, {
        module: 'users', action: 'assign_role', entityType: 'user', entityId: id, after: { assignmentId: a.id, roleId: a.roleId, branchId: a.branchId },
      }));
      const updated = await tx.user.findUniqueOrThrow({ where: { id }, include: includeFor(ctx.companyId) });
      return view(updated);
    });
  }

  async removeAssignment(ctx: RequestContext, meta: RequestMetadata, id: string, assignmentId: string) {
    assertNotSelf(ctx, id);
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const a = await tx.userRoleAssignment.findFirst({ where: { id: assignmentId, userId: id, companyId: ctx.companyId } });
      if (!a) throw notFound('Assignment');
      assertGrantable(ctx.permissions, await this.rolePermissionKeys(tx, a.roleId)); // cannot demote someone above you
      await tx.userRoleAssignment.delete({ where: { id: a.id } });
      if ((await tx.userRoleAssignment.count({ where: { userId: id, companyId: ctx.companyId } })) === 0) {
        // Last role gone = no access here. Drop the exceptions so they do not silently return with a future role.
        const target = await tx.user.findUniqueOrThrow({ where: { id }, include: includeFor(ctx.companyId) });
        assertGrantable(ctx.permissions, overrideKeys(target, 'grant'));
        await tx.userPermissionOverride.deleteMany({ where: { userId: id } });
      }
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, {
        module: 'users', action: 'unassign_role', entityType: 'user', entityId: id, before: { assignmentId: a.id, roleId: a.roleId, branchId: a.branchId },
      }));
      const updated = await tx.user.findUniqueOrThrow({ where: { id }, include: includeFor(ctx.companyId) });
      return view(updated);
    });
  }

  /** What the user's roles give them in this company, plus their individual exceptions. */
  async getPermissions(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), (tx) => this.permissionsView(tx, ctx, id));
  }

  /** Replaces the user's individual exceptions. Roles are untouched; sessions pick the change up on the next request. */
  async setPermissions(ctx: RequestContext, meta: RequestMetadata, id: string, dto: SetUserPermissionsDto) {
    assertNotSelf(ctx, id);
    const both = dto.grant.filter((k) => dto.deny.includes(k));
    if (both.length > 0) {
      throw new BusinessRuleException('CONFLICTING_PERMISSIONS', `A permission cannot be both added and removed: ${both.join(', ')}`, 422);
    }
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await this.permissionsView(tx, ctx, id);
      const wanted = [...dto.grant, ...dto.deny];
      const rows = await tx.permission.findMany({ where: { key: { in: wanted } } });
      const idByKey = new Map(rows.map((r) => [r.key, r.id]));
      const unknown = wanted.filter((k) => !idByKey.has(k));
      if (unknown.length > 0) throw new BusinessRuleException('UNKNOWN_PERMISSION', `Unknown permission(s): ${unknown.join(', ')}`, 422);

      // Only what actually changes has to be covered by the actor's own permissions.
      const changed = (was: string[], now: string[]) => [...was.filter((k) => !now.includes(k)), ...now.filter((k) => !was.includes(k))];
      assertGrantable(ctx.permissions, [...changed(before.grant, dto.grant), ...changed(before.deny, dto.deny)]);

      const res = await tx.user.updateMany({ where: { id, version: dto.version }, data: { version: { increment: 1 } } });
      if (res.count === 0) throw versionMismatch();
      const row = (effect: 'grant' | 'deny') => (key: string) => ({ companyId: ctx.companyId, userId: id, permissionId: idByKey.get(key)!, effect });
      await tx.userPermissionOverride.deleteMany({ where: { userId: id } });
      await tx.userPermissionOverride.createMany({ data: [...dto.grant.map(row('grant')), ...dto.deny.map(row('deny'))] });

      const after = await this.permissionsView(tx, ctx, id);
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, {
        module: 'users', action: 'set_permissions', entityType: 'user', entityId: id,
        before: { grant: before.grant, deny: before.deny }, after: { grant: after.grant, deny: after.deny },
      }));
      return after;
    });
  }

  // ---- helpers ----

  private async permissionsView(tx: Prisma.TransactionClient, ctx: RequestContext, id: string) {
    const u = await tx.user.findFirst({ where: { id, ...this.inCompany(ctx) }, include: includeFor(ctx.companyId) });
    if (!u) throw notFound('User');
    const rows = await tx.rolePermission.findMany({ where: { roleId: { in: u.assignments.map((a) => a.roleId) } }, include: { permission: true } });
    return {
      userId: u.id, version: u.version,
      rolePermissionKeys: [...new Set(rows.map((r) => r.permission.key))].sort(),
      grant: overrideKeys(u, 'grant'), deny: overrideKeys(u, 'deny'),
    };
  }

  private async rolePermissionKeys(tx: Prisma.TransactionClient, roleId: string): Promise<string[]> {
    const rows = await tx.rolePermission.findMany({ where: { roleId }, include: { permission: true } });
    return rows.map((r) => r.permission.key);
  }

  /** Role must be visible in this company (system or own) and no more powerful than the actor. */
  private async loadGrantableRole(ctx: RequestContext, tx: Prisma.TransactionClient, roleId: string): Promise<void> {
    const role = await tx.role.findUnique({ where: { id: roleId } }); // RLS hides other companies' roles
    if (!role) throw new BusinessRuleException('ROLE_NOT_FOUND', 'Role not found', 422);
    assertGrantable(ctx.permissions, await this.rolePermissionKeys(tx, roleId));
  }

  private async assertBranch(tx: Prisma.TransactionClient, ctx: RequestContext, branchId?: string): Promise<void> {
    if (!branchId) return;
    const b = await tx.branch.findFirst({ where: { id: branchId, companyId: ctx.companyId } });
    if (!b) throw new BusinessRuleException('BRANCH_NOT_FOUND', 'Branch not found', 422);
  }
}
