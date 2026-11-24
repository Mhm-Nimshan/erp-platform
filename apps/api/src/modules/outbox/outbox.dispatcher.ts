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

/**
 * Delivers outbox events to registered handlers.
 * - At-least-once delivery, but each (event, handler) pair takes effect once: the handler's work and its
 *   `outbox_handled` marker commit in the same tenant transaction.
 * - A failing handler never blocks others; the event is retried with exponential backoff and parked as `dead`
 *   after MAX_OUTBOX_ATTEMPTS for operator attention.
 * - Rows are claimed with FOR NO KEY UPDATE SKIP LOCKED (not FOR UPDATE, which would block the handler's own
 *   insert into outbox_handled), so several dispatchers can run side by side.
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
    await this.prisma.$transaction(
      async (claim) => {
        const rows = await claim.$queryRaw<ClaimedRow[]>`
          SELECT id, company_id, type, payload, attempts FROM outbox_events
          WHERE status = 'pending' AND available_at <= ${now}
          ORDER BY created_at, id
          LIMIT ${limit}
          FOR NO KEY UPDATE SKIP LOCKED`;

        for (const row of rows) {
          const handlers = this.registry.forType(row.type);
          const already = new Set((await claim.outboxHandled.findMany({ where: { eventId: row.id } })).map((h) => h.handler));
          let failure: string | null = null;

          for (const h of handlers.filter((x) => !already.has(x.name))) {
            try {
              await this.prisma.withTenant({ companyId: row.company_id }, async (tx) => {
                await h.fn(tx, { id: row.id, companyId: row.company_id, type: row.type, payload: row.payload });
                await tx.outboxHandled.create({ data: { eventId: row.id, handler: h.name } });
              });
            } catch (e) {
              failure = `${h.name}: ${String((e as Error).message ?? e)}`.slice(0, 500);
              this.logger.warn(`Outbox handler ${h.name} failed for ${row.type} ${row.id}`);
            }
          }

          if (!failure) {
            await claim.outboxEvent.update({ where: { id: row.id }, data: { status: 'done', processedAt: new Date(), attempts: row.attempts + 1, lastError: null } });
            out.done++;
            continue;
          }
          const attempts = row.attempts + 1;
          const dead = attempts >= MAX_OUTBOX_ATTEMPTS;
          await claim.outboxEvent.update({
            where: { id: row.id },
            data: {
              attempts, lastError: failure, status: dead ? 'dead' : 'pending',
              availableAt: new Date(now.getTime() + BASE_BACKOFF_SECONDS * 2 ** (attempts - 1) * 1000),
            },
          });
          if (dead) out.dead++;
          else out.retried++;
        }
      },
      { timeout: 120_000 },
    );
    return out;
  }
}
