/**
 * Development seed (idempotent). Creates permissions, system roles, two demo companies with branches and a few
 * demo users. Passwords are random and printed ONCE; existing users keep their password. Run as the migrator
 * connection. Never run in production: demo users are for local development only.
 */
import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { createOwnerClient } from '../src/database/owner-client';
import { PasswordService } from '../src/modules/auth/password.service';
import { seedPermissionsAndRoles } from '../src/modules/rbac/seed';

const db = createOwnerClient();

async function company(name: string) {
  return (await db.company.findFirst({ where: { name } })) ?? (await db.company.create({ data: { name } }));
}

async function branch(companyId: string, code: string, name: string) {
  return db.branch.upsert({
    where: { companyId_code: { companyId, code } },
    update: {},
    create: { companyId, code, name },
  });
}

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to seed demo data in production');
  const passwords = new PasswordService();
  const roles = await seedPermissionsAndRoles(db);

  const retail = await company('Demo Retail Ltd');
  const services = await company('Demo Services (Pvt) Ltd');
  await branch(retail.id, 'HO', 'Head Office');
  const b1 = await branch(retail.id, 'B1', 'Colombo Branch');
  await branch(services.id, 'HO', 'Head Office');

  const users: { email: string; name: string; grants: { company: string; role: string; branchId?: string }[] }[] = [
    { email: 'super@demo.invalid', name: 'Demo Super Admin', grants: [
      { company: retail.id, role: 'Super Admin' }, { company: services.id, role: 'Super Admin' } ] },
    { email: 'admin@demo.invalid', name: 'Demo Admin', grants: [
      { company: retail.id, role: 'Company Admin' }, { company: services.id, role: 'Company Admin' } ] },
    { email: 'hr@demo.invalid', name: 'Demo HR Manager', grants: [{ company: retail.id, role: 'HR Manager' }] },
    { email: 'cashier@demo.invalid', name: 'Demo Cashier', grants: [{ company: retail.id, role: 'Cashier', branchId: b1.id }] },
  ];

  console.log('\nDemo users (password shown only when newly created):');
  for (const u of users) {
    let user = await db.user.findUnique({ where: { email: u.email } });
    if (!user) {
      const password = randomBytes(12).toString('base64url');
      user = await db.user.create({
        data: { email: u.email, fullName: u.name, passwordHash: await passwords.hash(password) },
      });
      console.log(`  ${u.email}  password: ${password}`);
    } else {
      console.log(`  ${u.email}  (exists, password unchanged)`);
    }
    for (const g of u.grants) {
      const roleId = roles.get(g.role)!;
      const exists = await db.userRoleAssignment.findFirst({
        where: { userId: user.id, roleId, companyId: g.company, branchId: g.branchId ?? null },
      });
      if (!exists) {
        await db.userRoleAssignment.create({
          data: { userId: user.id, roleId, companyId: g.company, branchId: g.branchId ?? null },
        });
      }
    }
  }
  console.log('');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
