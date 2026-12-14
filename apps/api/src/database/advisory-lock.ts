import { createHash } from 'node:crypto';
import type { Prisma } from '../generated/prisma/client';

/** Number of lock slots. Distinct names may share a slot (they then merely serialise); that is harmless. */
const SLOTS = 1024;

export function lockSlot(name: string): number {
  return createHash('sha256').update(name).digest().readUInt32BE(0) % SLOTS;
}

/**
 * Transaction-scoped mutex by name (the MySQL stand-in for PostgreSQL's pg_advisory_xact_lock).
 *
 * Each name maps to a row in `advisory_locks`; `INSERT ... ON DUPLICATE KEY UPDATE` takes that row's exclusive lock,
 * which InnoDB holds until the surrounding transaction commits or rolls back. Slots are always taken in ascending
 * order, so two transactions locking overlapping name sets cannot deadlock each other.
 */
export async function advisoryLocks(tx: Prisma.TransactionClient, names: string[]): Promise<void> {
  const slots = [...new Set(names.map(lockSlot))].sort((a, b) => a - b);
  for (const slot of slots) {
    await tx.$executeRaw`INSERT INTO advisory_locks (slot) VALUES (${slot}) ON DUPLICATE KEY UPDATE slot = slot`;
  }
}
