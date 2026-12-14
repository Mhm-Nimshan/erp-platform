// Used only to run `prisma migrate deploy` ON the cPanel server (MIGRATION_MODE=server). It needs no dependencies:
// it reads ../.env (the production settings file next to the app) and points Prisma at the migrations shipped in the release.
const path = require('node:path');
try {
  process.loadEnvFile(path.join(__dirname, '..', '.env'));
} catch {
  // no .env file: rely on variables set in cPanel
}
module.exports = {
  schema: path.join('prisma', 'schema.prisma'),
  migrations: { path: path.join('prisma', 'migrations') },
  datasource: { url: process.env.DATABASE_MIGRATOR_URL || process.env.DATABASE_URL || '' },
};
