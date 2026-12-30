import { Injectable } from '@nestjs/common';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { assertGrantable, notFound } from '../rbac/guards';
import { ROLE_TEMPLATES, SUPER_ADMIN_ROLE } from '../rbac/permissions.catalogue';
import { CreateRoleDto, ListRolesDto, UpdateRoleDto } from './dto/role.dto';

type RoleWithPerms = Prisma.RoleGetPayload<{ include: { permissions: { include: { permission: true } } } }>;

const isSystemRole = (r: { isSystem: boolean; companyId: string | null }) => r.isSystem || r.companyId === null;
const isSuperAdminRole = (r: { isSystem: boolean; companyId: string | null; name: string }) => isSystemRole(r) && r.name === SUPER_ADMIN_ROLE;

const view = (r: RoleWithPerms) => ({
  id: r.id,
  name: r.name,
  isSystem: r.isSystem,
  /** A system role whose permissions a Super Admin changed; releases no longer update it. */
  isCustomized: r.customizedAt !== null,
  /** Super Admin: nobody can edit it. */
  isLocked: isSuperAdminRole(r),
  companyId: r.companyId,
  permissionKeys: r.permissions.map((p) => p.permission.key).sort(),
});
const include = { permissions: { include: { permission: true } } } as const;

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(ctx: RequestContext, q: ListRolesDto) {
    const where: Prisma.RoleWhereInput = q.q ? { name: { contains: q.q } } : {};
    const orderBy = buildOrderBy(q.sort, ['name'], 'name');
    // RLS already limits rows to system roles + this company's roles.
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const items = await tx.role.findMany({ where, orderBy, include, ...pageArgs(q) });
      const total = await tx.role.count({ where });
      return toPage(items.map(view), total, q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    const r = await this.prisma.withTenant(toTenant(ctx), (tx) => tx.role.findUnique({ where: { id }, include }));
    if (!r) throw notFound('Role');
    return view(r);
  }

  /** Resolves permission keys to ids, rejecting unknown ones. */
  private async permissionIds(tx: Prisma.TransactionClient, keys: string[]): Promise<string[]> {
    const rows = await tx.permission.findMany({ where: { key: { in: keys } } });
    const unknown = keys.filter((k) => !rows.some((r) => r.key === k));
    if (unknown.length > 0) {
      throw new BusinessRuleException('UNKNOWN_PERMISSION', `Unknown permission(s): ${unknown.join(', ')}`, 422);
    }
    return rows.map((r) => r.id);
  }

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateRoleDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const ids = await this.permissionIds(tx, dto.permissionKeys); // unknown keys -> 422 before any grant check
      assertGrantable(ctx.permissions, dto.permissionKeys);
      const role = await tx.role.create({ data: { companyId: ctx.companyId, name: dto.name, isSystem: false } });
      await tx.rolePermission.createMany({ data: ids.map((permissionId) => ({ roleId: role.id, permissionId })) });
      const created = await tx.role.findUniqueOrThrow({ where: { id: role.id }, include });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'roles', action: 'create', entityType: 'role', entityId: role.id, after: view(created) }));
      return view(created);
    });
  }

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateRoleDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.role.findUnique({ where: { id }, include });
      if (!before) throw notFound('Role');
      this.assertEditable(ctx, before);
      if (isSystemRole(before) && dto.name !== undefined && dto.name !== before.name) {
        // The release sync and company creation find system roles by name.
        throw new BusinessRuleException('SYSTEM_ROLE_NAME_FIXED', 'System roles cannot be renamed', 422);
      }
      await this.assertNotHolder(ctx, tx, id);

      if (dto.permissionKeys) {
        const current = new Set(before.permissions.map((p) => p.permission.key));
        const ids = await this.permissionIds(tx, dto.permissionKeys);
        assertGrantable(ctx.permissions, dto.permissionKeys.filter((k) => !current.has(k))); // only additions need to be covered
        await tx.rolePermission.deleteMany({ where: { roleId: id } });
        await tx.rolePermission.createMany({ data: ids.map((permissionId) => ({ roleId: id, permissionId })) });
        if (isSystemRole(before)) await this.markCustomized(tx, id, true);
      }
      if (dto.name !== undefined && !isSystemRole(before)) await tx.role.update({ where: { id }, data: { name: dto.name } });

      const after = await tx.role.findUniqueOrThrow({ where: { id }, include });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, {
        module: 'roles', action: 'update', entityType: 'role', entityId: id, before: view(before), after: view(after),
      }));
      return view(after);
    });
  }

  /** Puts a customised system role back to the permissions shipped with this release. */
  async reset(ctx: RequestContext, meta: RequestMetadata, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.role.findUnique({ where: { id }, include });
      if (!before) throw notFound('Role');
      this.assertEditable(ctx, before);
      const template = isSystemRole(before) ? ROLE_TEMPLATES[before.name] : undefined;
      if (!template) throw new BusinessRuleException('NO_DEFAULT_PERMISSIONS', 'Only system roles have default permissions', 422);
      await this.assertNotHolder(ctx, tx, id);

      const current = new Set(before.permissions.map((p) => p.permission.key));
      const keys = [...new Set<string>(template)];
      assertGrantable(ctx.permissions, keys.filter((k) => !current.has(k)));
      const ids = await this.permissionIds(tx, keys);
      await tx.rolePermission.deleteMany({ where: { roleId: id } });
      await tx.rolePermission.createMany({ data: ids.map((permissionId) => ({ roleId: id, permissionId })) });
      await this.markCustomized(tx, id, false);

      const after = await tx.role.findUniqueOrThrow({ where: { id }, include });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, {
        module: 'roles', action: 'reset', entityType: 'role', entityId: id, before: view(before), after: view(after),
      }));
      return view(after);
    });
  }

  async remove(ctx: RequestContext, meta: RequestMetadata, id: string): Promise<void> {
    await this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.role.findUnique({ where: { id }, include });
      if (!before) throw notFound('Role');
      if (isSystemRole(before)) throw new BusinessRuleException('SYSTEM_ROLE_READONLY', 'System roles cannot be deleted', 422);
      const inUse = await tx.userRoleAssignment.count({ where: { roleId: id } });
      if (inUse > 0) throw new BusinessRuleException('ROLE_IN_USE', 'Remove the role from all users before deleting it', 422);
      await tx.role.delete({ where: { id } }); // role_permissions cascade
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'roles', action: 'delete', entityType: 'role', entityId: id, before: view(before) }));
    });
  }

  /** System roles are shared by every company, so only platform administrators may edit them; Super Admin is never editable. */
  private assertEditable(ctx: RequestContext, role: { isSystem: boolean; companyId: string | null; name: string }): void {
    if (!isSystemRole(role)) return;
    if (isSuperAdminRole(role)) {
      throw new BusinessRuleException('SUPER_ADMIN_LOCKED', 'The Super Admin role always has every permission and cannot be changed', 422);
    }
    if (!ctx.permissions.has('platform.access.manage')) {
      throw new BusinessRuleException('SYSTEM_ROLE_READONLY', 'Only a Super Admin can change system roles; create a company role instead', 422);
    }
  }

  /**
   * Nobody may edit a role they hold: that would let them rewrite their own access. A Super Admin already has every
   * permission through the locked role, so editing another role they also hold (e.g. Company Admin) gains them nothing.
   */
  private async assertNotHolder(ctx: RequestContext, tx: Prisma.TransactionClient, roleId: string): Promise<void> {
    const held = await tx.userRoleAssignment.findMany({ where: { userId: ctx.userId, companyId: ctx.companyId }, include: { role: true } });
    if (held.some((a) => a.roleId === roleId) && !held.some((a) => isSuperAdminRole(a.role))) throw new BusinessRuleException('SELF_MODIFICATION', 'You cannot edit a role assigned to you', 422);
  }

  /** Raw SQL on purpose: the tenant scope refuses model writes to rows without a company (system roles). */
  private async markCustomized(tx: Prisma.TransactionClient, roleId: string, customized: boolean): Promise<void> {
    const at = customized ? new Date() : null;
    await tx.$executeRaw`UPDATE roles SET customized_at = ${at}, updated_at = ${new Date()} WHERE id = ${roleId} AND company_id IS NULL`;
  }

  async listPermissions() {
    const rows = await this.prisma.permission.findMany({ orderBy: { key: 'asc' } });
    return rows.map((p) => ({ key: p.key, description: p.description }));
  }
}
