import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../generated/prisma/client';
import { ADAPTER_OPTIONS, parseDatabaseUrl } from './prisma.service';

/**
 * A plain, unscoped Prisma client for seeding, maintenance scripts and test fixtures.
 * Unlike `PrismaService.withTenant` it applies no tenant filter, so never use it in request handling.
 */
export function createOwnerClient(connectionString: string = process.env.DATABASE_MIGRATOR_URL || process.env.DATABASE_URL || ''): PrismaClient {
  return new PrismaClient({ adapter: new PrismaMariaDb(parseDatabaseUrl(connectionString), ADAPTER_OPTIONS) });
}
