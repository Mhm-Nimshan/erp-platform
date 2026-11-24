import 'dotenv/config';
import path from 'node:path';
import { defineConfig } from 'prisma/config';

// Migrations run as the table owner (erp_migrator); runtime uses erp_app (see src/database).
export default defineConfig({
  schema: path.join('prisma', 'schema.prisma'),
  migrations: { path: path.join('prisma', 'migrations') },
  datasource: { url: process.env.DATABASE_MIGRATOR_URL ?? '' },
});
