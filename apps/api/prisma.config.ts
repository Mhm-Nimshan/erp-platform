import 'dotenv/config';
import path from 'node:path';
import { defineConfig } from 'prisma/config';

// Migrations use DATABASE_MIGRATOR_URL when set (a user that may CREATE/ALTER/TRIGGER), otherwise DATABASE_URL.
// On cPanel a single database user normally does both.
export default defineConfig({
  schema: path.join('prisma', 'schema.prisma'),
  migrations: { path: path.join('prisma', 'migrations') },
  datasource: { url: process.env.DATABASE_MIGRATOR_URL || process.env.DATABASE_URL || '' },
});
