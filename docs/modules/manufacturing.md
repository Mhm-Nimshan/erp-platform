# Module: Manufacturing

Status: **implemented** (`apps/api/src/modules/manufacturing`; unit tests `manufacturing.logic.spec.ts`, e2e suite `test/manufacturing.e2e-spec.ts`).
Not yet built: automatic creation of child work orders for semi-finished items, shop-floor routing / work-center capacity scheduling, backflushing by operation step, automatic GL journal posting on production completion, UI. Inter-branch transfers publish `branch_transfer.dispatched` / `branch_transfer.received` finance events (see `docs/modules/inventory.md`, "Inter-branch transfer accounting"); `dispatch_cost` records the actual average cost issued at dispatch.

## Purpose
Bills of Materials (BOM) with component scrap allowances, standard manufacturing cost items, and live cost/margin estimation; Work Orders that consume raw materials from Inventory via the transactional `StockLedgerService`, accumulate direct labour/overhead/machine/packaging costs, compute unit manufacturing cost and profit margin, and receive finished goods into stock (optionally updating variant pricing); finished-goods transfers (`MTR-`) from the production warehouse to other warehouses or other branches either at cost or with a configurable inter-branch margin; and a manufacturing costing & margin KPI report.

## Permissions
| Permission | Allows |
|---|---|
| `manufacturing.view` | View Bills of Materials, Work Orders, Finished-Goods Transfers, and the Costing & Margin Report (within branch scope) |
| `manufacturing.bom.manage` | Create and edit Bills of Materials, component lines, standard cost items, and default margins |
| `manufacturing.orders.manage` | Create, release, issue raw materials, add/remove manufacturing costs, adjust profit margins, complete, and cancel Work Orders; create, dispatch, receive, and cancel Finished-Goods Transfers |

Role templates (`permissions.catalogue.ts`): `Company Admin` and `Inventory Manager` carry all three keys; `Warehouse Officer` carries `manufacturing.view` and `manufacturing.orders.manage`.

## Model
- `boms` (`BillOfMaterial`): `BOM-00001` sequence (or user-supplied unique code per company), `finished_variant_id`, `output_qty` (standard batch output > 0), `margin_type` (`percent|fixed`), `margin_value` (>= 0), `department_id` (production unit), `is_active`, `version`.
- `bom_lines` (`BomLine`): unique `(bom_id, component_variant_id)`, `qty_required` (> 0), `scrap_percent` (`NUMERIC(9,6)`, `0 <= scrap < 100`).
- `bom_cost_items` (`BomCostItem`): standard `cost_type` (`labour|overhead|packaging|utility|machine|other`), `description`, `amount` (>= 0), `basis` (`per_unit|per_batch`).
- `work_orders` (`WorkOrder`): `WO-YYYY-00001` sequence, optional `branch_id`, `bom_id`, `finished_variant_id`, `source_warehouse_id`, `destination_warehouse_id`, `planned_qty`, `produced_qty`, `scrap_qty`, `status` (`draft|released|in_progress|completed|cancelled`), `materials_issued`, `margin_type`, `margin_value`, `material_cost`, `additional_cost`, `total_manufacturing_cost`, `unit_manufacturing_cost`, `unit_margin`, `unit_selling_price`, `planned_start_date`, `planned_end_date`, `started_at`, `completed_at`, `batch_no`, `expiry_date`, `version`.
- `work_order_materials` (`WorkOrderMaterial`): scaled component lines (`planned_qty`, `issued_qty`, `actual_unit_cost`, `total_cost`).
- `work_order_costs` (`WorkOrderCost`): actual/planned additional cost lines (`cost_type`, `description`, `amount`, `basis`, `computed_total`).
- `manufacturing_transfers` (`ManufacturingTransfer`): `MTR-YYYY-00001` sequence, `work_order_id`, `finished_variant_id`, `from_warehouse_id`, `from_branch_id`, `to_warehouse_id`, `to_branch_id` (CHECK `from_warehouse_id <> to_warehouse_id`), `qty`, `unit_manufacturing_cost`, `include_margin`, `margin_type`, `margin_value`, `unit_margin`, `unit_transfer_price`, `total_cost`, `total_margin`, `total_transfer_value`, `status` (`draft|in_transit|received|cancelled`), `dispatched_at`, `received_at`, `version`.

## Business rules
- **BOM validation & live cost estimation**:
  - Finished variant and all component variants must exist and be active in the tenant. A finished variant cannot reference itself as a component (`SELF_COMPONENT`, 422). Duplicate component lines in a BOM are rejected (400).
  - When `marginType === 'percent'` and `marginValue` is omitted, `marginValue` defaults from company setting `manufacturing.defaultMarginPercent` (default `20`).
  - `GET /manufacturing/boms/:id` estimates each component's unit cost from the weighted-average `stock_balances.avg_cost` across warehouses with positive on-hand stock, falling back to `variant.costPrice` / `product.costPrice`, and computes `materialCostPerUnit`, `additionalCostPerUnit`, `totalUnitCost`, `unitMargin`, `suggestedSellingPrice`, `effectiveMarginPercent`, and `markupPercent`.
- **Production units and semi-finished items**:
  - A production unit is a manufacturing department (`mfg_departments`, managed by admins under Manufacturing → Settings).
  - Product type `semi_finished` is an item made by one unit and used as a component of other BOMs. Its BOM must name the unit (`PRODUCTION_UNIT_REQUIRED`); the unit is optional on complete products.
  - BOM and work order components may be raw materials or semi-finished items, never complete products (`INVALID_BOM_COMPONENT`). An item cannot be made from itself through other active BOMs (`CIRCULAR_BOM`).
  - Each item is produced by its own work order into stock; the final product's work order then issues it at actual average cost.
  - Estimates cost a semi-finished item from stock when there is any, otherwise from its current BOM (active, approved, highest version, newest).
  - `GET boms/:id/breakdown?qty=` explodes all levels: what each unit makes (in production order) and the merged raw materials. It assumes nothing is taken from item stock, so its cost can differ from the BOM estimate.
- **Pure decimal calculations** (`manufacturing.logic.ts`, `Prisma.Decimal`, half-up 4dp):
  - `scaleComponentQty`: `(plannedQty / outputQty) * qtyRequired * (1 + scrapPercent / 100)`.
  - `computeAdditionalCostTotal`: `per_unit` multiplies by quantity; `per_batch` multiplies by `qty / outputQty` when scaling a BOM or applies as a flat batch cost on `WorkOrderCost`.
  - `computeMargin`: `percent` -> `unitCost * marginValue / 100`; `fixed` -> `marginValue`; `unitSellingPrice = unitCost + unitMargin`; `effectiveMarginPercent = unitSellingPrice > 0 ? unitMargin / unitSellingPrice * 100 : 0`; `markupPercent = unitCost > 0 ? unitMargin / unitCost * 100 : 0`.
  - `computeTransferValuation`: when `includeMargin === false`, transfers at `unitManufacturingCost` (`unitMargin = 0`); when `true`, applies margin so `totalCost + totalMargin === totalTransferValue`.
- **Work order lifecycle & stock integration**:
  - Created as `draft` from an active BOM (`BOM_INACTIVE` 422 if inactive). Materials are scaled with scrap; BOM cost items are copied into `work_order_costs` (`per_batch` items scaled by `plannedQty / bom.outputQty` into a flat batch cost). `branchId` defaults from `destinationWarehouse.branchId ?? sourceWarehouse.branchId` and is enforced against `ctx.branchIds`.
  - `release`: `draft -> released` (optimistic lock `version`).
  - `issue-materials`: locks work order `FOR UPDATE`, requires `status IN ('released', 'in_progress')` and `!materialsIssued`. Calls `StockLedgerService.issue` (sorted deterministically by `componentVariantId` to avoid deadlocks) with `movementType: 'issue'`, `refType: 'work_order'`, `lineRef: material.id`, capturing exact weighted-average `actualUnitCost` and `totalCost`, moving status to `in_progress`.
  - `costs` (`POST` / `DELETE`): allowed while status is not `completed` or `cancelled`; recalculates `additionalCost`, `totalManufacturingCost`, `unitManufacturingCost`, `unitMargin`, and `unitSellingPrice`.
  - `margin` (`PATCH`): allowed on any non-cancelled work order (including `completed`) with optimistic locking, recalculating `unitMargin` and `unitSellingPrice`.
  - `complete`: locks work order `FOR UPDATE`, requires `status IN ('released', 'in_progress')`. If `!materialsIssued`, either issues materials in the same transaction when `autoIssueMaterials: true` or returns 409 `MATERIALS_NOT_ISSUED`. Recomputes costs on `producedQty` (default `plannedQty`, must be > 0), receives finished goods via `StockLedgerService.receive` (`movementType: 'receipt'`, `refType: 'work_order'`, `lineRef: 'finished'`) at exact `unitManufacturingCost`, optionally updates `product_variants.selling_price` and `cost_price` when `updateSellingPrice: true`, writes audit row, and emits `manufacturing.work_order.completed` in the same transaction.
  - `cancel`: `draft | released -> cancelled`; refused with 409 `MATERIALS_ALREADY_ISSUED` once materials are issued.
- **Finished-goods transfers to warehouses & branches (`MTR-`)**:
  - Created only from `completed` work orders; `toWarehouseId` must be active in the same company (any branch) and distinct from `wo.destinationWarehouseId` (`SAME_WAREHOUSE`, 422).
  - Under a `FOR UPDATE` lock on the work order row, checks that sum of non-cancelled transfer quantities plus requested `qty` does not exceed `wo.producedQty` (409 `EXCEEDS_PRODUCED_QTY`).
  - Supports three execution modes:
    1. **Two-step** (default): creates `draft` -> `POST .../dispatch` (`transfer_out`, `in_transit`) -> `POST .../receive` (`transfer_in` at `includeMargin ? unitTransferPrice : unitManufacturingCost`, `received`, emits `manufacturing.transfer.received`).
    2. **`autoDispatch: true`**: creates and immediately dispatches (`in_transit`) in one transaction.
    3. **`instantTransfer: true`**: creates, dispatches (`transfer_out`), and receives (`transfer_in`) atomically in a single transaction, marking `received` and emitting `manufacturing.transfer.received`.
  - `cancel`: allowed only on `draft` transfers (frees the reserved transfer quantity back against `producedQty`).
- **Branch & tenant isolation**:
  - All tables enforce PostgreSQL RLS (`company_id = current_setting('app.company_id')`).
  - Work orders and costing reports honour `ctx.branchIds` (`branch_id IS NULL OR branch_id IN (...)`). Transfers are visible when either `from_branch_id` or `to_branch_id` is in the caller's branch scope (or company-wide).
- **Concurrency & audit**:
  - Every editable document carries `version` (409 `VERSION_MISMATCH`) and uses `SELECT ... FOR UPDATE` on mutations. Every state change records an audit entry inside the same transaction.

## Exported API for other modules
`ManufacturingModule` imports `InventoryModule` and exports `BomService`, `WorkOrdersService`, and `ManufacturingTransfersService`.

## Endpoints (`/api/v1/manufacturing`)
- **BOMs**: `GET boms`, `GET boms/:id`, `GET boms/:id/breakdown`, `POST boms`, `PATCH boms/:id`
- **Work Orders**: `GET work-orders`, `GET work-orders/:id`, `POST work-orders`, `POST work-orders/:id/release`, `POST work-orders/:id/issue-materials`, `POST work-orders/:id/costs`, `DELETE work-orders/:id/costs/:costId`, `PATCH work-orders/:id/margin`, `POST work-orders/:id/complete`, `POST work-orders/:id/cancel`
- **Transfers**: `GET transfers`, `GET transfers/:id`, `POST work-orders/:id/transfers`, `POST transfers/:id/dispatch`, `POST transfers/:id/receive`, `POST transfers/:id/cancel`
- **Reports**: `GET reports/costing`

All list endpoints paginate server-side with `PageQueryDto` and an allow-list of sort fields (unknown sort returns 400).

## Tables
`boms`, `bom_lines`, `bom_cost_items`, `work_orders`, `work_order_materials`, `work_order_costs`, `manufacturing_transfers` (migration `00000000000020_manufacturing`, all with RLS enabled & forced and CHECK constraints).
Sequence keys: `bom` (`BOM-`), `work_order` (`WO-`), `manufacturing_transfer` (`MTR-`).
Company setting: `manufacturing.defaultMarginPercent` (default `20`).

## Events (outbox)
Published:
- `manufacturing.work_order.completed` (work order id/no, BOM, branch, finished variant, destination warehouse, produced/scrap qty, material/additional/total/unit costs, unit margin, selling price, batchNo, completedAt)
- `manufacturing.transfer.received` (transfer id/no, work order id/no, finished variant, from/to warehouses & branches, qty, unit manufacturing cost, includeMargin, unit margin, unit transfer price, total cost/margin/transfer value, receivedAt)

## Error codes
`SELF_COMPONENT` (422), `CIRCULAR_BOM` (422), `INVALID_BOM_COMPONENT` (422), `PRODUCTION_UNIT_REQUIRED` (422), `DEPARTMENT_NOT_FOUND` (422), `DUPLICATE_CODE` (409), `VARIANT_NOT_FOUND` (422), `BOM_INACTIVE` (422), `BRANCH_NOT_FOUND` (422), `WAREHOUSE_NOT_FOUND` (422), `WAREHOUSE_INACTIVE` (422), `SAME_WAREHOUSE` (422), `INVALID_QUANTITY` (422), `INVALID_STATE` (409), `MATERIALS_NOT_ISSUED` (409), `MATERIALS_ALREADY_ISSUED` (409), `EXCEEDS_PRODUCED_QTY` (409), `VERSION_MISMATCH` (409), `INSUFFICIENT_STOCK` (409, via `StockLedgerService`).

## Known limits
- Semi-finished items are not turned into child work orders automatically: create a work order per unit item, then one for the final product.
- Materials are issued all-at-once for a work order (no partial / staged raw material issues or material return-to-store reversal after issue).
- Scrap quantity is recorded for reporting and yield visibility, but scrap salvage value is not netted back against manufacturing cost.
- Work order completion and inter-branch margin transfers publish outbox events (`manufacturing.work_order.completed`, `manufacturing.transfer.received`), but automatic Finance GL journal consumers are not yet wired.
- Production routing, work-center capacity planning, and lot/expiry tracking at the stock-balance level are not modelled (`batchNo` and `expiryDate` are stored on the work order and noted on the finished-goods ledger receipt).

## Acceptance
- Unit tests (`manufacturing.logic.spec.ts`): component scaling with scrap & rounding, BOM vs WorkOrder additional cost totals (`per_unit` and `per_batch`), percent & fixed margin calculations including zero-cost edge cases, and transfer valuation with and without margin.
- E2E suite (`test/manufacturing.e2e-spec.ts`): permission matrix (401/403 across roles), BOM CRUD with default margin setting, `SELF_COMPONENT` rejection, live cost/margin estimation, optimistic locking, full Work Order lifecycle (draft -> release -> raw material stock issue -> add/remove labour/overhead/utility costs -> pre/post-completion margin adjustment -> completion receiving finished goods at exact `unitManufacturingCost` -> variant `sellingPrice` update -> `manufacturing.work_order.completed` outbox event), cancellation rules, branch scoping, 2-step inter-warehouse transfer at cost + instant inter-branch transfer with margin verifying destination `avgCost === unitTransferPrice` + `manufacturing.transfer.received` outbox events + `EXCEEDS_PRODUCED_QTY` enforcement, Inventory Reconciliation zero-drift verification, Costing & Margin KPI report, cross-company isolation (404/empty lists), and audit hash-chain verification.
