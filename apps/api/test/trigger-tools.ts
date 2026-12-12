/**
 * Test-only helper. PostgreSQL could `ALTER TABLE ... DISABLE TRIGGER`; MySQL/MariaDB cannot, so a test that must defeat an
 * append-only trigger (fixture teardown, tamper checks) drops the table's triggers and recreates them from the migration
 * SQL afterwards. Never use this outside tests.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../src/generated/prisma/client';
import { parseDatabaseUrl } from '../src/database/prisma.service';

interface TriggerDef { name: string; table: string; sql: string }

let cache: TriggerDef[] | undefined;

function definitions(): TriggerDef[] {
  if (cache) return cache;
  const dir = path.join(__dirname, '..', 'prisma', 'migrations');
  const defs: TriggerDef[] = [];
  for (const m of fs.readdirSync(dir).sort()) {
    const file = path.join(dir, m, 'migration.sql');
    if (!fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    // every trigger is "CREATE TRIGGER `name` <timing> <event> ON `table` FOR EACH ROW BEGIN ... END;"
    const re = /CREATE TRIGGER `([^`]+)` (?:BEFORE|AFTER) (?:INSERT|UPDATE|DELETE) ON `([^`]+)` FOR EACH ROW\s*BEGIN[\s\S]*?\nEND;/g;
    for (const match of text.matchAll(re)) defs.push({ name: match[1]!, table: match[2]!, sql: match[0].replace(/;\s*$/, '') });
  }
  cache = defs;
  return defs;
}

/** Drops every trigger on the given tables and returns a function that puts them back. Always call it (use finally). */
export async function triggersOff(tables: string[]): Promise<() => Promise<void>> {
  // CREATE/DROP TRIGGER are refused by the prepared-statement protocol, so DDL goes through a text-protocol connection.
  const url = process.env.DATABASE_MIGRATOR_URL || process.env.DATABASE_URL || '';
  const db = new PrismaClient({ adapter: new PrismaMariaDb(parseDatabaseUrl(url), { useTextProtocol: true }) });
  const defs = definitions().filter((d) => tables.includes(d.table));
  if (defs.length === 0) throw new Error(`no triggers found for ${tables.join(', ')}`);
  for (const d of defs) await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS \`${d.name}\``);
  return async () => {
    try {
      for (const d of defs) {
        await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS \`${d.name}\``);
        await db.$executeRawUnsafe(d.sql);
      }
    } finally {
      await db.$disconnect();
    }
  };
}

/** Runs `fn` (typically a teardown delete on an append-only table) with that table's triggers dropped, then restores them. */
export async function asOwner<T>(table: string, fn: () => Promise<T>): Promise<T> {
  const restore = await triggersOff([table]);
  try {
    return await fn();
  } finally {
    await restore();
  }
}
