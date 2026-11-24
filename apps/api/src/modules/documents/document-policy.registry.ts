import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';

/** Permissions required to act on documents attached to one kind of business entity. */
export interface OwnerPolicy {
  view: string;
  upload: string;
  delete: string;
}

/** Confirms the owner exists in the company (runs under RLS), so files cannot be attached to ghosts or other tenants' records. */
export type OwnerExists = (tx: Prisma.TransactionClient, companyId: string, ownerId: string) => Promise<boolean>;

/**
 * Documents attach to an owner (ownerType + ownerId). Each owner type declares who may view, upload and delete, so
 * an employee's contract is governed by HR permissions while a general file needs only the generic document ones.
 * Modules register their own types (e.g. "employee", "customer", "purchase_order"); unknown types are refused.
 */
@Injectable()
export class DocumentPolicyRegistry {
  private readonly policies = new Map<string, OwnerPolicy>([
    ['general', { view: 'documents.view', upload: 'documents.upload', delete: 'documents.delete' }],
  ]);

  private readonly validators = new Map<string, OwnerExists>();

  register(ownerType: string, policy: OwnerPolicy, exists?: OwnerExists): void {
    if (this.policies.has(ownerType)) throw new Error(`Document owner type "${ownerType}" is already registered`);
    this.policies.set(ownerType, policy);
    if (exists) this.validators.set(ownerType, exists);
  }

  ownerExists(ownerType: string): OwnerExists | undefined {
    return this.validators.get(ownerType);
  }

  get(ownerType: string): OwnerPolicy | undefined {
    return this.policies.get(ownerType);
  }

  types(): string[] {
    return [...this.policies.keys()];
  }
}
