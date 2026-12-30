import type { PrismaClient } from '../../generated/prisma/client';
import { PERMISSIONS, ROLE_TEMPLATES, SUPER_ADMIN_ROLE } from './permissions.catalogue';

/**
 * Idempotent: upserts the permission catalogue and the system role templates (company_id NULL) and
 * returns role name -> id. System roles customised by a Super Admin keep their permissions; Super Admin itself is
 * always synced to the full catalogue. Must run as a role that bypasses RLS or owns the tables (the migrator).
 */
export async function seedPermissionsAndRoles(db: PrismaClient): Promise<Map<string, string>> {
  for (const [key, description] of Object.entries(PERMISSIONS)) {
    await db.permission.upsert({ where: { key }, update: { description }, create: { key, description } });
  }
  const permissionIds = new Map((await db.permission.findMany()).map((p) => [p.key, p.id]));

  const roleIds = new Map<string, string>();
  for (const [name, keys] of Object.entries(ROLE_TEMPLATES)) {
    const existing = await db.role.findFirst({ where: { companyId: null, name } });
    const role = existing ?? (await db.role.create({ data: { companyId: null, name, isSystem: true } }));
    roleIds.set(name, role.id);
    if (role.customizedAt && name !== SUPER_ADMIN_ROLE) continue;
    await db.rolePermission.deleteMany({ where: { roleId: role.id } });
    await db.rolePermission.createMany({
      data: [...new Set(keys)].map((k) => ({ roleId: role.id, permissionId: permissionIds.get(k)! })),
    });
  }
  return roleIds;
}
