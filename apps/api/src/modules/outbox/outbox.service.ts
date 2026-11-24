import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';

export interface OutboxEventInput {
  companyId: string;
  /** Dotted event name owned by the publishing module, e.g. "pos.sale.completed". */
  type: string;
  payload: Record<string, unknown>;
}

export interface OutboxEventRecord {
  id: string;
  companyId: string;
  type: string;
  payload: unknown;
}

/** Runs inside the TENANT transaction that also records the handler as done, so effect and marker are atomic. */
export type OutboxHandlerFn = (tx: Prisma.TransactionClient, event: OutboxEventRecord) => Promise<void>;

/** Modules register handlers by event type. Each handler needs a stable unique name (its idempotency key). */
@Injectable()
export class OutboxRegistry {
  private readonly handlers = new Map<string, { name: string; fn: OutboxHandlerFn }[]>();

  on(type: string, name: string, fn: OutboxHandlerFn): void {
    const list = this.handlers.get(type) ?? [];
    if (list.some((h) => h.name === name)) throw new Error(`Outbox handler "${name}" for "${type}" is already registered`);
    this.handlers.set(type, [...list, { name, fn }]);
  }

  forType(type: string): { name: string; fn: OutboxHandlerFn }[] {
    return this.handlers.get(type) ?? [];
  }

  /** Test helper. */
  clear(): void {
    this.handlers.clear();
  }
}

@Injectable()
export class OutboxService {
  private readonly logger = new Logger(OutboxService.name);

  /**
   * Records an event in the caller's transaction: it exists if and only if the business change commits.
   * Delivery happens afterwards, at least once, by the dispatcher.
   */
  async publishInTx(tx: Prisma.TransactionClient, event: OutboxEventInput): Promise<string> {
    const row = await tx.outboxEvent.create({ data: { companyId: event.companyId, type: event.type, payload: event.payload as Prisma.InputJsonValue } });
    this.logger.debug(`outbox event ${event.type} ${row.id}`);
    return row.id;
  }
}

