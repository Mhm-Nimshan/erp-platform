import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';

export interface WorkflowOutcome {
  instanceId: string;
  companyId: string;
  entityType: string;
  entityId: string;
  requesterId: string;
  context: unknown;
}

/**
 * A domain module (leave, purchasing, discounts ...) registers one handler per entity type. Handlers run INSIDE the
 * transaction that completes the approval, so the domain state change and the approval commit or roll back together.
 * Throwing from a handler aborts the approval (nothing is half-done).
 */
export interface WorkflowHandler {
  onApproved?(tx: Prisma.TransactionClient, outcome: WorkflowOutcome): Promise<void>;
  onRejected?(tx: Prisma.TransactionClient, outcome: WorkflowOutcome): Promise<void>;
  onCancelled?(tx: Prisma.TransactionClient, outcome: WorkflowOutcome): Promise<void>;
}

@Injectable()
export class WorkflowRegistry {
  private readonly handlers = new Map<string, WorkflowHandler>();

  register(entityType: string, handler: WorkflowHandler): void {
    if (this.handlers.has(entityType)) throw new Error(`Workflow handler for "${entityType}" is already registered`);
    this.handlers.set(entityType, handler);
  }

  /** Test helper and hot-reload support. */
  unregister(entityType: string): void {
    this.handlers.delete(entityType);
  }

  get(entityType: string): WorkflowHandler | undefined {
    return this.handlers.get(entityType);
  }
}

export interface ApproverContext {
  companyId: string;
  requesterId: string;
  entityType: string;
  entityId: string;
  /** The instance context; "_subjectEmployeeId" names the employee the request is about when someone files it for them. */
  context: unknown;
}

/**
 * Resolves a dynamic approver type (e.g. "manager" = the requester's line manager) to user ids at the moment a step
 * activates. The workflow engine knows nothing about employees; the module that owns the data registers the resolver.
 */
export type ApproverResolver = (tx: Prisma.TransactionClient, ctx: ApproverContext) => Promise<string[]>;

@Injectable()
export class WorkflowApproverResolvers {
  private readonly resolvers = new Map<string, ApproverResolver>();

  register(type: string, fn: ApproverResolver): void {
    if (this.resolvers.has(type)) throw new Error(`Approver resolver "${type}" is already registered`);
    this.resolvers.set(type, fn);
  }

  get(type: string): ApproverResolver | undefined {
    return this.resolvers.get(type);
  }
}
