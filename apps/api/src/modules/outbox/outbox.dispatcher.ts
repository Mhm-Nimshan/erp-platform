import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { OutboxRegistry } from './outbox.service';

interface ClaimedRow {
  id: string;
  company_id: string;
  type: string;
  payload: unknown;
  attempts: number;
}

export const MAX_OUTBOX_ATTEMPTS = 8;
const BASE_BACKOFF_SECONDS = 30;
const LEASE_MS = 5 * 60_000;

/**
 * Delivers outbox events to registered handlers.
 * - At-least-once delivery, but each (event, handler) pair takes effect once: the handler's work and its
 *   `outbox_handled` marker commit in the same tenant transaction.
 * - A failing handler never blocks others; the event is retried with exponential backoff and parked as `dead`
 *   after MAX_OUTBOX_ATTEMPTS for operator attention.
 * - Rows are claimed with a short transaction (FOR UPDATE SKIP LOCKED) that pushes `available_at` forward by a lease and
 *   commits BEFORE any handler runs. MySQL has no "key share" row lock: a claim transaction that stayed open would hold an
 *   exclusive lock on the event row and deadlock with the handler's own insert into outbox_handled (its foreign key needs
 *   a shared lock on that row). If a dispatcher dies mid-way the lease simply expires and the event is retried; handlers
 *   that already succeeded are skipped through outbox_handled. Several dispatchers can run side by side.
 */
@Injectable()
export class OutboxDispatcher {
  private readonly logger = new Logger(OutboxDispatcher.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: OutboxRegistry,
  ) {}

  async processPending(limit = 20, now = new Date()): Promise<{ done: number; retried: number; dead: number }> {
    const out = { done: 0, retried: 0, dead: 0 };
    const rows = await this.prisma.$transaction(async (claim) => {
      const claimed = await claim.$queryRaw<ClaimedRow[]>`
        SELECT id, company_id, type, payload, attempts FROM outbox_events
        WHERE status = 'pending' AND available_at <= ${now}
        ORDER BY created_at, id
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED`;
      if (claimed.length > 0) {
        await claim.outboxEvent.updateMany({
          where: { id: { in: claimed.map((r) => r.id) } },
          data: { availableAt: new Date(Date.now() + LEASE_MS) },
        });
      }
      return claimed;
    });

    for (const row of rows) {
      // a JSON column may come back from a raw query as text
      const payload = typeof row.payload === 'string' ? (JSON.parse(row.payload) as unknown) : row.payload;
      const handlers = this.registry.forType(row.type);
      const already = new Set((await this.prisma.outboxHandled.findMany({ where: { eventId: row.id } })).map((h) => h.handler));
      let failure: string | null = null;

      for (const h of handlers.filter((x) => !already.has(x.name))) {
        try {
          await this.prisma.withTenant({ companyId: row.company_id }, async (tx) => {
            await h.fn(tx, { id: row.id, companyId: row.company_id, type: row.type, payload });
            await tx.outboxHandled.create({ data: { eventId: row.id, handler: h.name } });
          });
        } catch (e) {
          failure = `${h.name}: ${String((e as Error).message ?? e)}`.slice(0, 500);
          this.logger.warn(`Outbox handler ${h.name} failed for ${row.type} ${row.id}`);
        }
      }

      if (!failure) {
        await this.prisma.outboxEvent.update({
          where: { id: row.id },
          data: { status: 'done', processedAt: new Date(), attempts: row.attempts + 1, lastError: null, availableAt: now },
        });
        out.done++;
        continue;
      }
      const attempts = row.attempts + 1;
      const dead = attempts >= MAX_OUTBOX_ATTEMPTS;
      await this.prisma.outboxEvent.update({
        where: { id: row.id },
        data: {
          attempts, lastError: failure, status: dead ? 'dead' : 'pending',
          availableAt: new Date(now.getTime() + BASE_BACKOFF_SECONDS * 2 ** (attempts - 1) * 1000),
        },
      });
      if (dead) out.dead++;
      else out.retried++;
    }
    return out;
  }
}
