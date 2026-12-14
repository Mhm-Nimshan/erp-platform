import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { EmailTransport } from './email.transport';

interface PendingRow {
  id: string;
  to_address: string;
  subject: string;
  body_text: string;
  body_html: string;
  attempts: number;
}

export const MAX_DELIVERY_ATTEMPTS = 5;
const BASE_BACKOFF_SECONDS = 30;

/** Delivers queued emails. Safe to run from several processes at once (FOR UPDATE SKIP LOCKED). */
@Injectable()
export class EmailDispatcher {
  private readonly logger = new Logger(EmailDispatcher.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly transport: EmailTransport,
  ) {}

  /**
   * Claims a batch of due deliveries, sends each, and records the outcome. Failures back off exponentially
   * (30s, 60s, 120s, ...) and become `failed` after MAX_DELIVERY_ATTEMPTS. `now` is injectable for tests.
   */
  async processPending(limit = 20, now = new Date()): Promise<{ sent: number; retried: number; failed: number }> {
    const result = { sent: 0, retried: 0, failed: 0 };
    await this.prisma.$transaction(
      async (tx) => {
        const rows = await tx.$queryRaw<PendingRow[]>`
          SELECT id, to_address, subject, body_text, body_html, attempts
          FROM notification_deliveries
          WHERE status = 'pending' AND next_attempt_at <= ${now}
          ORDER BY next_attempt_at, id -- follows the (status, next_attempt_at) index, so SKIP LOCKED locks only the rows it returns
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED`;
        for (const r of rows) {
          try {
            await this.transport.send({ to: r.to_address, subject: r.subject, text: r.body_text, html: r.body_html });
            await tx.notificationDelivery.update({ where: { id: r.id }, data: { status: 'sent', sentAt: new Date(), attempts: r.attempts + 1, lastError: null } });
            result.sent++;
          } catch (e) {
            const attempts = r.attempts + 1;
            const exhausted = attempts >= MAX_DELIVERY_ATTEMPTS;
            const delaySeconds = BASE_BACKOFF_SECONDS * 2 ** (attempts - 1);
            await tx.notificationDelivery.update({
              where: { id: r.id },
              data: {
                attempts, lastError: String((e as Error).message ?? e).slice(0, 500),
                status: exhausted ? 'failed' : 'pending',
                nextAttemptAt: new Date(now.getTime() + delaySeconds * 1000),
              },
            });
            if (exhausted) result.failed++;
            else result.retried++;
            this.logger.warn(`Email delivery ${r.id} attempt ${attempts} failed${exhausted ? ' (giving up)' : ''}`);
          }
        }
      },
      { timeout: 60_000 },
    );
    return result;
  }
}
