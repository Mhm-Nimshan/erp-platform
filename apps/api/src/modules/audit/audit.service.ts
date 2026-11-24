import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';

export interface AuditEntry {
  companyId: string | null;
  userId?: string | null;
  module: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
  correlationId?: string | null;
}

/** Deterministic JSON (sorted keys) so hashes survive a round trip through JSONB. */
export function canonicalJson(value: unknown): string {
  if (value === undefined || value === null) return 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value === 'object') {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort() // default code-unit order on purpose: locale-independent, so hashes are stable across machines
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

interface HashInput {
  prevHash: string | null;
  seq: number | null;
  companyId: string | null;
  userId: string | null;
  module: string;
  action: string;
  entityType: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
  createdAt: Date;
  correlationId: string | null;
  ip: string | null;
}

export function computeAuditHash(i: HashInput): string {
  const payload = JSON.stringify([
    i.prevHash, i.seq, i.companyId, i.userId, i.module, i.action, i.entityType, i.entityId,
    canonicalJson(i.before), canonicalJson(i.after), i.createdAt.toISOString(), i.correlationId, i.ip,
  ]);
  return createHash('sha256').update(payload).digest('hex');
}

/**
 * Normalises a snapshot to what JSONB will actually store (Date -> ISO string, undefined dropped, ...), so the
 * hash computed at write time equals the hash recomputed from the database at verification time.
 */
export function jsonSafe(v: unknown): unknown {
  return v === undefined || v === null ? null : (JSON.parse(JSON.stringify(v)) as unknown);
}

const json = (v: unknown) => (v === undefined || v === null ? undefined : (v as Prisma.InputJsonValue));

/**
 * Writes append-only audit rows. Tenant rows form a per-company hash chain (D12): each row stores the
 * previous row's hash, so removal or alteration of history is detectable by verifyChain().
 * Rows are inserted with createMany (no RETURNING) because platform-level rows are not readable by tenants.
 */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /** Records an entry in its own transaction. */
  async record(entry: AuditEntry): Promise<void> {
    const companyId = entry.companyId;
    if (!companyId) return this.recordPlatform(entry);
    await this.prisma.withTenant({ companyId }, (tx) => this.recordInTx(tx, { ...entry, companyId }));
  }

  /** Records a tenant entry inside the caller's transaction (commits or rolls back with the business change). */
  async recordInTx(tx: Prisma.TransactionClient, entry: AuditEntry & { companyId: string }): Promise<void> {
    const cid = entry.companyId;
    await tx.$executeRaw`INSERT INTO audit_chain_heads (company_id, last_seq) VALUES (${cid}::uuid, 0) ON CONFLICT (company_id) DO NOTHING`;
    const heads = await tx.$queryRaw<{ last_seq: number; last_hash: string | null }[]>`
      SELECT last_seq, last_hash FROM audit_chain_heads WHERE company_id = ${cid}::uuid FOR UPDATE`;
    const head = heads[0];
    if (!head) throw new Error('Audit chain head missing');

    const seq = head.last_seq + 1;
    const createdAt = new Date();
    const row = this.normalize(entry);
    const hash = computeAuditHash({ ...row, prevHash: head.last_hash, seq, createdAt });
    await tx.auditLog.createMany({
      data: [{ ...row, before: json(row.before), after: json(row.after), seq, prevHash: head.last_hash, hash, createdAt }],
    });
    await tx.$executeRaw`UPDATE audit_chain_heads SET last_seq = ${seq}, last_hash = ${hash} WHERE company_id = ${cid}::uuid`;
  }

  private async recordPlatform(entry: AuditEntry): Promise<void> {
    const row = this.normalize({ ...entry, companyId: null });
    const createdAt = new Date();
    const hash = computeAuditHash({ ...row, prevHash: null, seq: null, createdAt });
    await this.prisma.auditLog.createMany({
      data: [{ ...row, before: json(row.before), after: json(row.after), seq: null, prevHash: null, hash, createdAt }],
    });
  }

  private normalize(e: AuditEntry) {
    return {
      companyId: e.companyId,
      userId: e.userId ?? null,
      module: e.module,
      action: e.action,
      entityType: e.entityType,
      entityId: e.entityId ?? null,
      before: jsonSafe(e.before),
      after: jsonSafe(e.after),
      ip: e.ip ?? null,
      correlationId: e.correlationId ?? null,
    };
  }

  /** Recomputes the whole chain for a tenant. Returns the first broken sequence number, if any. */
  async verifyChain(companyId: string): Promise<{ ok: boolean; checked: number; brokenAtSeq?: number }> {
    return this.prisma.withTenant({ companyId }, async (tx) => {
      let prev: string | null = null;
      let expectedSeq = 1;
      let checked = 0;
      let cursor = 0;
      for (;;) {
        const rows = await tx.auditLog.findMany({
          where: { companyId, seq: { gt: cursor } },
          orderBy: { seq: 'asc' },
          take: 500,
        });
        if (rows.length === 0) break;
        for (const r of rows) {
          const seq = r.seq as number;
          const expected = computeAuditHash({
            prevHash: prev, seq, companyId: r.companyId, userId: r.userId, module: r.module, action: r.action,
            entityType: r.entityType, entityId: r.entityId, before: r.before, after: r.after,
            createdAt: r.createdAt, correlationId: r.correlationId, ip: r.ip,
          });
          if (seq !== expectedSeq || r.prevHash !== prev || r.hash !== expected) {
            return { ok: false, checked, brokenAtSeq: seq };
          }
          prev = r.hash;
          expectedSeq++;
          checked++;
          cursor = seq;
        }
      }
      return { ok: true, checked };
    });
  }
}
