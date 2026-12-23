import { companyToday } from '../finance/finance.shared';
import { OutboxService } from '../outbox/outbox.service';
import { DecimalInput, fmtCost, isInterBranchTransfer, splitTransferMargin } from './inventory.logic';
import { Tx } from './inventory.shared';

/**
 * Finance events for stock moving between branches. Both stock transfers and manufacturing transfers publish
 * them, so one pair of posting rules covers both. They are published only when source and destination
 * branches differ, so moves inside one branch never create journals.
 *
 * Recommended posting rules (see docs/modules/inventory.md, "Inter-branch transfer accounting"):
 *
 * branch_transfer.dispatched  (source branch books the "sale" to the other branch)
 *   DR Inter-branch current account   totalTransferValue  branchField=fromBranchId
 *   DR Inter-branch transfer loss     marginLoss          branchField=fromBranchId  optional
 *   CR Inventory                      totalCost           branchField=fromBranchId
 *   CR Inter-branch margin income     marginGain          branchField=fromBranchId  optional
 *
 * branch_transfer.received  (destination branch books the stock and what it owes)
 *   DR Inventory                      totalTransferValue  branchField=toBranchId
 *   CR Inter-branch current account   totalTransferValue  branchField=toBranchId
 */
export const BRANCH_TRANSFER_DISPATCHED = 'branch_transfer.dispatched';
export const BRANCH_TRANSFER_RECEIVED = 'branch_transfer.received';

export type BranchTransferDocType = 'stock_transfer' | 'manufacturing_transfer';

export interface BranchTransferRef {
  companyId: string;
  docType: BranchTransferDocType;
  transferId: string;
  transferNo: string;
  fromBranchId: string | null;
  toBranchId: string | null;
  fromWarehouseId: string;
  toWarehouseId: string;
}

export async function publishBranchTransferDispatched(
  tx: Tx,
  outbox: OutboxService,
  ref: BranchTransferRef,
  totals: { totalCost: DecimalInput; totalTransferValue: DecimalInput },
): Promise<void> {
  if (!isInterBranchTransfer(ref.fromBranchId, ref.toBranchId)) return;
  const { marginGain, marginLoss } = splitTransferMargin(totals.totalCost, totals.totalTransferValue);
  await outbox.publishInTx(tx, {
    companyId: ref.companyId,
    type: BRANCH_TRANSFER_DISPATCHED,
    payload: {
      ...basePayload(ref),
      entryDate: await companyToday(tx, ref.companyId),
      totalCost: fmtCost(totals.totalCost),
      totalTransferValue: fmtCost(totals.totalTransferValue),
      marginGain: fmtCost(marginGain),
      marginLoss: fmtCost(marginLoss),
    },
  });
}

export async function publishBranchTransferReceived(
  tx: Tx,
  outbox: OutboxService,
  ref: BranchTransferRef,
  totals: { totalTransferValue: DecimalInput },
): Promise<void> {
  if (!isInterBranchTransfer(ref.fromBranchId, ref.toBranchId)) return;
  await outbox.publishInTx(tx, {
    companyId: ref.companyId,
    type: BRANCH_TRANSFER_RECEIVED,
    payload: {
      ...basePayload(ref),
      entryDate: await companyToday(tx, ref.companyId),
      totalTransferValue: fmtCost(totals.totalTransferValue),
    },
  });
}

function basePayload(ref: BranchTransferRef) {
  return {
    id: ref.transferId,
    sourceId: ref.transferId,
    docType: ref.docType,
    transferId: ref.transferId,
    transferNo: ref.transferNo,
    fromBranchId: ref.fromBranchId,
    toBranchId: ref.toBranchId,
    fromWarehouseId: ref.fromWarehouseId,
    toWarehouseId: ref.toWarehouseId,
  };
}
