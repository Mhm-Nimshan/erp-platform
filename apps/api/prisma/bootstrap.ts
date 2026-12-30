/**
 * Production bootstrap (idempotent, safe to run on every deploy).
 *
 *  1. Syncs the permission catalogue and the system role templates (Super Admin, Company Admin, HR Manager, ...).
 *  2. Optionally creates the first company, its head-office branch and a Company Admin user:
 *
 *       BOOTSTRAP_COMPANY="Acme (Pvt) Ltd" BOOTSTRAP_ADMIN_EMAIL=owner@acme.com BOOTSTRAP_ADMIN_NAME="Owner" \
 *         pnpm --filter @erp/api bootstrap
 *
 *     The admin password is random and printed ONCE (an existing user keeps their password). Change it after the first login.
 *
 *  3. Optionally makes an EXISTING user Super Admin of every company:
 *
 *       BOOTSTRAP_SUPER_ADMIN_EMAIL=owner@acme.com pnpm --filter @erp/api bootstrap
 *
 *     Nobody can do this from the app until a first Super Admin exists: users cannot grant more than they hold.
 *
 * Connects with DATABASE_MIGRATOR_URL, falling back to DATABASE_URL. Unlike prisma/seed.ts it creates no demo data.
 */
import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { createOwnerClient } from '../src/database/owner-client';
import { PasswordService } from '../src/modules/auth/password.service';
import { SUPER_ADMIN_ROLE } from '../src/modules/rbac/permissions.catalogue';
import { seedPermissionsAndRoles } from '../src/modules/rbac/seed';

const db = createOwnerClient();

async function main() {
  const roles = await seedPermissionsAndRoles(db);
  console.log(`Permissions and ${roles.size} system roles are up to date.`);

  const companyName = process.env.BOOTSTRAP_COMPANY?.trim();
  if (companyName) await bootstrapCompany(companyName, roles);

  const superEmail = process.env.BOOTSTRAP_SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  if (superEmail) await makeSuperAdmin(superEmail, roles.get(SUPER_ADMIN_ROLE)!);
}

async function makeSuperAdmin(email: string, roleId: string) {
  const user = await db.user.findUnique({ where: { email } });
  if (!user) throw new Error(`BOOTSTRAP_SUPER_ADMIN_EMAIL: no user with email ${email}`);
  for (const company of await db.company.findMany()) {
    const key = { userId: user.id, roleId, companyId: company.id, branchId: null };
    if (!(await db.userRoleAssignment.findFirst({ where: key }))) await db.userRoleAssignment.create({ data: key });
    console.log(`${email} is Super Admin of "${company.name}".`);
  }
}

async function bootstrapCompany(companyName: string, roles: Map<string, string>) {
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  if (!email) throw new Error('BOOTSTRAP_ADMIN_EMAIL is required together with BOOTSTRAP_COMPANY');
  const fullName = process.env.BOOTSTRAP_ADMIN_NAME?.trim() || 'Administrator';

  const company = (await db.company.findFirst({ where: { name: companyName } })) ?? (await db.company.create({ data: { name: companyName } }));
  await db.branch.upsert({
    where: { companyId_code: { companyId: company.id, code: 'HO' } },
    update: {},
    create: { companyId: company.id, code: 'HO', name: 'Head Office' },
  });

  let user = await db.user.findUnique({ where: { email } });
  if (!user) {
    const password = process.env.BOOTSTRAP_ADMIN_PASSWORD || randomBytes(15).toString('base64url');
    user = await db.user.create({ data: { email, fullName, passwordHash: await new PasswordService().hash(password) } });
    console.log(`Created ${email}  password: ${password}   (shown once; change it after logging in)`);
  } else {
    console.log(`${email} already exists, password unchanged.`);
  }

  const roleId = roles.get('Company Admin')!;
  const assigned = await db.userRoleAssignment.findFirst({ where: { userId: user.id, roleId, companyId: company.id, branchId: null } });
  if (!assigned) await db.userRoleAssignment.create({ data: { userId: user.id, roleId, companyId: company.id, branchId: null } });
  console.log(`${email} is Company Admin of "${company.name}".`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
