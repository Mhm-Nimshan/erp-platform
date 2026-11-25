# Module: Procurement (PRO-01..04)

Status: **implemented** (`apps/api/src/modules/procurement`; unit tests `procurement.logic.spec.ts`, e2e suite `test/procurement.e2e-spec.ts`).
Not yet built: automatic RFQ email dispatch to external suppliers, supplier portal self-service, landed-cost allocation across GRN lines, UI.

## Purpose
End-to-end procure-to-pay lifecycle: supplier directory with contacts and document attachments (`SUP-`), purchase requisitions with workflow approval (`PR-`, Integration I12), requests for quotation with multi-supplier quotation comparison and award (`RFQ-`), purchase orders with revisions and approval workflows (`PO-`), atomic goods receipt posting directly into the Inventory stock ledger (`GRN-`, Integration I13), supplier invoices with automated 3-way matching and Finance posting events (`SINV-`, Integration I14), and purchase returns issuing stock back out (`PRET-`). Built on Inventory (`StockLedgerService`), Workflows, Documents, Sequences, Settings, Audit, and Outbox.

## Permissions
| Permission | Allows |
|---|---|
| `procurement.view` | View suppliers, requisitions, RFQs, quotation comparisons, purchase orders, GRNs, supplier invoices, and purchase returns (within branch scope) |
| `procurement.suppliers.manage` | Create, update, soft-delete suppliers, manage supplier contacts, upload/delete supplier documents |
| `procurement.requisitions.create` | Create, edit draft, submit, and cancel purchase requisitions |
| `procurement.requisitions.approve` | Directly approve or reject purchase requisitions when no approval workflow is configured |
| `procurement.po.manage` | Create/manage RFQs, record supplier quotations, award RFQs, create/edit/revise/submit/cancel/close purchase orders |
| `procurement.po.approve` | Directly approve or reject purchase orders when no approval workflow is configured |
| `procurement.grn.manage` | Create, edit draft, post, and cancel goods received notes |
| `procurement.invoices.manage` | Create, edit draft, re-match, approve (including 3-way match mismatch override), and void supplier invoices; create, edit, post, and cancel purchase returns |

`Procurement Manager` carries all `procurement.*` keys; `Inventory Manager` and `Warehouse Officer` carry `procurement.grn.manage`; `Company Admin` carries all company keys.

## Model
- `suppliers` & `supplier_contacts`: tenant-isolated supplier master (`SUP-00001`), currency, payment terms, soft delete (`deleted_at`), optimistic locking (`version`), and contacts with single-primary enforcement.
- `purchase_requisitions` & `purchase_requisition_lines`: branch-scoped internal purchase requests (`PR-00001`), estimated totals, workflow link (`workflow_instance_id`), statuses `draft | pending_approval | approved | rejected | ordered | cancelled`.
- `rfqs` & `supplier_quotations`: sourcing tenders (`RFQ-00001`, optional `requisition_id`), JSON requested items, statuses `open | closed | awarded | cancelled`; one quotation per `(rfq_id, supplier_id)` with `total_amount`, `lead_time_days`, `valid_until`, line breakdown, and `is_selected` winner flag.
- `purchase_orders` & `purchase_order_lines`: branch-scoped orders (`PO-00001`) with `revision`, supplier, warehouse, optional requisition link, `subtotal / tax_amount / total_amount`, per-line `qty_ordered / qty_received / qty_invoiced / unit_cost / tax_rate / line_total`, statuses `draft | pending_approval | approved | partially_received | received | closed | cancelled`.
- `goods_received_notes` & `goods_received_note_lines`: branch-scoped warehouse receipts (`GRN-00001`) linked to a PO & PO lines, optional `batch_no` and `expiry_date`, statuses `draft | posted | cancelled`.
- `supplier_invoices` & `supplier_invoice_lines`: branch-scoped AP bills (`SINV-00001`) with unique `(company_id, supplier_id, supplier_ref)`, optional `purchase_order_id` and `grn_id`, `match_status` (`matched | variance_warning | mismatch | not_applicable`), JSON `match_details`, statuses `draft | approved | paid | voided`.
- `purchase_returns` & `purchase_return_lines`: branch-scoped supplier returns (`PRET-00001`), optional `grn_id`, mandatory `reason`, statuses `draft | posted | cancelled`.

## Business rules
- **Money & quantities**: All quantities, unit costs, subtotals, taxes, and totals use `Prisma.Decimal` (`NUMERIC(19,4)`, rates `NUMERIC(9,6)`) with half-up rounding and decimal strings in the API. Line calculation (`procurement.logic.ts`): `subtotal = qty * unitCost`, `taxAmount = subtotal * (taxRate / 100)`, `lineTotal = subtotal + taxAmount`.
- **Supplier contacts & deletion**: At most one contact per supplier can be `isPrimary = true`; promoting a contact automatically clears any existing primary contact in the same transaction. Soft-deleting a supplier is blocked (`SUPPLIER_HAS_OPEN_POS`, 409) while open POs (`draft | pending_approval | approved | partially_received`) exist.
- **Requisition & PO approvals (Integration I12)**: Both `purchase_requisition` and `purchase_order` register handlers on `WorkflowRegistry` in `ProcurementModule.onModuleInit`. Submitting checks `WorkflowsService.hasActiveDefinition`: if active, submits into the workflow engine; otherwise, callers holding the direct approve permission auto-approve, or move to `pending_approval` for direct `/approve`. Because the `purchase_orders` CHECK constraint has no `rejected` state, rejecting a PO workflow returns it to `draft` (clearing `workflowInstanceId`) so it can be revised and resubmitted.
- **RFQ comparison & award**: `GET /procurement/rfqs/:id/compare` ranks quotations by lowest `totalAmount` ascending, breaking ties by shortest `leadTimeDays` ascending (null last), computing variance amount and percentage from the lowest quote plus fastest-delivery indicator. Awarding selects one quotation and sets the RFQ `status = 'awarded'`. Creating a PO with `rfqId` auto-populates supplier, currency, linked requisition, and lines from the awarded quotation and transitions the linked requisition to `ordered`.
- **PO revisions**: `POST /procurement/purchase-orders/:id/revise` increments `revision` on `draft` or `approved` POs only while zero goods have been received and no draft/posted GRNs exist (`PO_ALREADY_RECEIVED`, 409). Revising an `approved` PO when an approval workflow is active resets it to `draft` for re-approval.
- **Atomic GRN posting (Integration I13)**: `POST /procurement/grns/:id/post` runs inside ONE tenant transaction with deterministic lock ordering (PO `FOR UPDATE`, then GRN `FOR UPDATE`, lines sorted by `variantId`): validates `qtyReceived <= qtyOrdered - qtyReceived` (`OVER_RECEIPT`, 409) to defeat concurrent over-receipt races, calls `StockLedgerService.receive(tx, ...)` (updating append-only `stock_ledger` and weighted-average `avgCost` on `stock_balances`), increments `purchase_order_lines.qty_received`, derives PO status (`partially_received` vs `received`), marks GRN `posted`, writes audit, and publishes `grn.posted` on the outbox.
- **Supplier Invoices & 3-Way Match (Integration I14)**: Invoices linked to a PO automatically evaluate 3-way match (`evaluateThreeWayMatch`) comparing invoice qty vs GRN received qty (specific GRN if `grnId` linked, else cumulative PO line `qtyReceived`), cumulative invoiced qty vs PO `qtyOrdered`, and invoice `unitCost` vs PO `unitCost` against company setting `procurement.threeWayMatchTolerancePercent` (default `2%`). Exact matches -> `matched`; non-zero variance within tolerance -> `variance_warning`; variance exceeding tolerance, zero receipt, or unmatched PO line -> `mismatch`. Approving re-evaluates the match under PO lock, blocks `mismatch` (`THREE_WAY_MATCH_MISMATCH`, 422) unless `overrideMismatch: true` is passed (recorded in `matchDetails.override` and audited), increments `purchase_order_lines.qty_invoiced`, and publishes `supplier_invoice.approved` on the outbox. Voiding an approved invoice reverses `qty_invoiced` on linked PO lines.
- **Purchase Returns**: `POST /procurement/returns/:id/post` atomically calls `StockLedgerService.issue(tx, ...)` (`movementType: 'return_out'`) for every line inside one transaction (rolling back completely on `INSUFFICIENT_STOCK`), writes audit, and publishes `purchase_return.posted` on the outbox.
- **Scoping & isolation**: Requisitions, POs, GRNs, supplier invoices, and purchase returns honour `ctx.branchIds` (`branchId = null` is company-wide). All queries run inside `PrismaService.withTenant` backed by PostgreSQL Row Level Security; cross-tenant records return 404.

## Exported API for other modules
- `SuppliersService` (`findByIdInTx(tx, companyId, id)`)
- `PurchaseOrdersService` (`findByIdInTx(tx, companyId, id)`)
- `ProcurementModule` imports `InventoryModule` and registers `purchase_requisition` and `purchase_order` workflow handlers plus the `'supplier'` document policy.

## Endpoints (`/api/v1/procurement`)
- Suppliers: `GET/POST suppliers`, `GET/PATCH/DELETE suppliers/:id`, `POST suppliers/:id/contacts`, `PATCH/DELETE suppliers/:id/contacts/:contactId`.
- Requisitions: `GET/POST requisitions`, `GET/PATCH requisitions/:id`, `POST requisitions/:id/{submit,approve,reject,cancel}`.
- RFQs & Quotations: `GET/POST rfqs`, `GET/PATCH rfqs/:id`, `POST rfqs/:id/{close,cancel}`, `POST rfqs/:id/quotations`, `GET rfqs/:id/compare`, `POST rfqs/:id/award`.
- Purchase Orders: `GET/POST purchase-orders`, `GET/PATCH purchase-orders/:id`, `POST purchase-orders/:id/{revise,submit,approve,reject,cancel,close}`.
- GRNs: `GET/POST grns`, `GET/PATCH grns/:id`, `POST grns/:id/{post,cancel}`.
- Supplier Invoices: `GET/POST invoices`, `GET/PATCH invoices/:id`, `POST invoices/:id/{rematch,approve,void}`.
- Purchase Returns: `GET/POST returns`, `GET/PATCH returns/:id`, `POST returns/:id/{post,cancel}`.

All list endpoints paginate server-side with allow-listed sort fields (unknown sort returns 400).

## Tables
`suppliers`, `supplier_contacts`, `purchase_requisitions`, `purchase_requisition_lines`, `rfqs`, `supplier_quotations`, `purchase_orders`, `purchase_order_lines`, `goods_received_notes`, `goods_received_note_lines`, `supplier_invoices`, `supplier_invoice_lines`, `purchase_returns`, `purchase_return_lines` (all tenant tables with RLS; migration `00000000000017_procurement`).
Sequence keys: `supplier` (`SUP-`), `purchase_requisition` (`PR-`), `rfq` (`RFQ-`), `purchase_order` (`PO-`), `grn` (`GRN-`), `supplier_invoice` (`SINV-`), `purchase_return` (`PRET-`).
Setting: `procurement.threeWayMatchTolerancePercent` (default `2`, range `0..20`).

## Events (outbox)
- Published:
  - `grn.posted` (consumed by Finance `PostingService`): `id`, `sourceId`, `grnId`, `grnNo`, `purchaseOrderId`, `poNo`, `poStatusAfter`, `supplierId`, `warehouseId`, `branchId`, `date`, `entryDate`, `currency`, `totalCost`, `amount`, `postedAt`, `lines`.
  - `supplier_invoice.approved` (consumed by Finance `PostingService`): `id`, `sourceId`, `invoiceId`, `invoiceNo`, `supplierRef`, `supplierId`, `purchaseOrderId`, `grnId`, `branchId`, `date`, `entryDate`, `approvedDate`, `dueDate`, `currency`, `subtotal`, `taxAmount`, `totalAmount`, `amount`, `matchStatus`, `overrideMismatch`, `approvedAt`.
  - `purchase_return.posted`: `id`, `sourceId`, `returnId`, `returnNo`, `supplierId`, `warehouseId`, `grnId`, `branchId`, `date`, `entryDate`, `reason`, `totalAmount`, `amount`, `postedAt`, `lines`.

## Error codes
`VERSION_MISMATCH` (409), `INVALID_STATE` (409), `WORKFLOW_REQUIRED` (409), `SUPPLIER_NOT_FOUND` (422), `SUPPLIER_INACTIVE` (422), `SUPPLIER_HAS_OPEN_POS` (409), `VARIANT_NOT_FOUND` (422), `BRANCH_NOT_FOUND` (422), `WAREHOUSE_INACTIVE` (422), `REQUISITION_NOT_FOUND` (422), `REQUISITION_NOT_APPROVED` (409), `RFQ_NOT_FOUND` (422), `RFQ_NOT_AWARDED` (409), `DUPLICATE_QUOTATION` (409), `QUOTATION_NOT_FOUND` (422), `PO_NOT_FOUND` (422), `PO_LINE_NOT_FOUND` (422), `PO_ALREADY_RECEIVED` (409), `OPEN_DRAFT_GRNS` (409), `OVER_RECEIPT` (409), `GRN_NOT_FOUND` (422), `GRN_NOT_POSTED` (409), `SUPPLIER_MISMATCH` (422), `PO_GRN_MISMATCH` (422), `DUPLICATE_SUPPLIER_REF` (409), `THREE_WAY_MATCH_MISMATCH` (422), plus Inventory `INSUFFICIENT_STOCK` (409) when posting a purchase return exceeds available stock.

## Known limits
- Multi-currency quotation comparison ranks raw `totalAmount` values without FX conversion; comparing quotes in mixed currencies requires manual review.
- GRN `batchNo` and `expiryDate` are persisted on `goods_received_note_lines`, while `StockLedgerService` currently tracks aggregate per-variant/per-warehouse balances rather than per-batch lots.
- Supplier invoice payment settlement (`status = 'paid'`) is owned by Finance payment vouchers / outbox settlement and is not triggered directly from Procurement.
- Landed costs (freight, customs duties) are not yet apportioned across GRN line unit costs; extra non-PO charges on a PO-linked invoice are flagged as `UNMATCHED_PO_LINE` (`mismatch`) and require explicit override or a standalone invoice.
- Purchase returns issue stock at current weighted-average cost in `StockLedgerService` while recording the supplier credit `unitCost` on `purchase_return_lines`; cost-variance journal handling belongs to Finance posting rules.

## Acceptance
- Unit tests (`procurement.logic.spec.ts`): line/document totals with half-up decimal precision, requisition totals, quotation comparison ranking & tie-breakers, 3-way match (`matched`, `variance_warning`, `mismatch`, unmatched line, cumulative over-PO invoicing, 0% tolerance), PO receive status derivation, remaining receivable clamping.
- E2E suite (`test/procurement.e2e-spec.ts`): auth & RBAC checks, supplier CRUD + single primary contact + optimistic locking + document policy + open-PO deletion block, requisition workflow approval (I12), RFQ + quotations + comparison + award, PO creation from awarded RFQ + revision + approval, partial & full GRN posting proving real `StockLedgerService.receive()` balance/weighted-avg updates + `grn.posted` outbox (I13) + concurrent over-receipt race serialization, supplier invoice 3-way match (`matched`, `variance_warning`, `mismatch` block & override) + duplicate ref block + `supplier_invoice.approved` outbox (I14) + void reversal, purchase return stock issue & rollback atomicity + `purchase_return.posted` outbox, branch scoping, cross-company 404 isolation, and audit hash-chain verification.
