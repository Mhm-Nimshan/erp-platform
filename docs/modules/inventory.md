# Module: Inventory & Warehouse

Status: **implemented and tested** (`apps/api/src/modules/inventory`; tests `test/inventory.e2e-spec.ts` and `inventory.logic.spec.ts`).
Not yet built: batch/serial/lot database tables (pure FEFO helpers exist in `inventory.logic.ts` for future lot tracking), automated purchase requisition creation from low-stock events (consumer lives in Procurement), accounting journal posting consumers for adjustments/COGS (Finance), UI.

## Purpose
Product catalog (hierarchical categories, units of measure and conversions, products, variants, barcodes), branch-scoped warehouses and bin locations, an append-only transactional stock ledger with weighted-average costing, race-proof stock reservations, two-step inter-warehouse transfers, workflow-governed stock adjustments, reorder levels with low-stock alerts, inventory valuation, and ledger-to-balance reconciliation. Designed as the shared stock engine for Procurement (GRNs), Sales (reservations & dispatch), and POS (barcodes & sales issues).

## Permissions
| Permission | Allows |
|---|---|
| `inventory.view` | Read categories, category tree, units, conversions, products, variants, exact barcode lookup, warehouses, locations, stock balances, stock ledger, reservations, transfers, adjustments, reorder levels, valuation, low-stock and reconciliation reports (within branch scope) |
| `inventory.products.manage` | Create, update and soft-delete products and variants; manage categories, units, unit conversions, barcodes, reorder levels, and product documents |
| `inventory.warehouses.manage` | Create and update warehouses and warehouse locations (within branch scope) |
| `inventory.transfer` | Create, edit, dispatch, receive and cancel stock transfers |
| `inventory.adjust` | Receive/issue stock directly, create/release/consume stock reservations, and create, edit, submit or cancel stock adjustments |
| `inventory.adjust.approve` | Directly approve or reject stock adjustments when no active workflow definition exists for `stock_adjustment` (and auto-post on submit when no workflow is configured) |

## Model
- `product_categories`: hierarchical category tree (`parent_id`), unique `(company_id, code)`, CHECK forbids self-parenting; application enforces full cycle detection on updates; optimistic lock `version`.
- `units` & `unit_conversions`: measurement units with allowed decimal places `decimals` (0..4) and directed conversion factors `NUMERIC(19,6)` (`1 from_unit = factor * to_unit`).
- `products` & `product_variants`: soft-deletable (`deleted_at`); live `code` and `sku` uniqueness enforced via partial unique indexes (`WHERE deleted_at IS NULL`). Every product automatically gets one default variant (`is_default = true`, partial unique index). Variants inherit product `cost_price` / `selling_price` when null. `is_stock_tracked = false` marks non-stock service items.
- `barcodes`: unique `(company_id, code)` per company, at most one `is_primary` barcode per variant (partial unique index).
- `warehouses` & `warehouse_locations`: `branch_id` nullable (`null` = company-wide, visible to all branches; non-null = visible only to users scoped to that branch). Locations are unique per `(warehouse_id, code)`.
- `stock_balances`: maintained atomically inside the same transaction as every `stock_ledger` write and reservation change; never edited directly; `DELETE` and `TRUNCATE` revoked from `erp_app`. `qty_available = qty_on_hand - qty_reserved`.
- `stock_ledger`: **append-only** source of truth (`BEFORE UPDATE` trigger `stock_ledger_no_update`, plus `UPDATE, DELETE, TRUNCATE` revoked from `erp_app`). `movement_type` (`opening|receipt|issue|return_in|return_out|adjustment|transfer_out|transfer_in`) with direction CHECK constraints and partial unique index on `(company_id, ref_type, ref_id, line_ref)` for idempotent retries.
- `stock_reservations`: holds `qty_open` against `stock_balances.qty_reserved` with status `active|released|fulfilled` and CHECK `(status = 'active') = (qty_open > 0)`.
- `reorder_levels`: per `(variant_id, warehouse_id)` low-stock threshold (`reorder_level`) and suggested purchase quantity (`reorder_qty`).
- `stock_transfers` & `stock_transfer_lines`: `TRF-YYYY-00001` sequence; statuses `draft|in_transit|received|cancelled`; `unit_cost` snapshotted on each line at dispatch. Inter-branch margin: `include_margin`, `margin_type` (`percent|fixed`), `margin_value` on the header; `unit_margin` and `unit_transfer_price` on each line and `total_cost`, `total_margin`, `total_transfer_value` on the header, all set at dispatch.
- `stock_adjustments` & `stock_adjustment_lines`: `ADJ-YYYY-00001` sequence; reasons `count|damage|loss|found|expiry|other`; statuses `draft|pending_approval|posted|rejected|cancelled`; links to `workflow_instance_id`.

## Business rules
- **Exact decimal arithmetic** (`inventory.logic.ts`, pure and unit tested): all quantities and costs use `Prisma.Decimal` and are returned as fixed-scale decimal strings (`NUMERIC(19,4)`). Quantities are validated against the product unit's `decimals` (`INVALID_QUANTITY_PRECISION`). Non-stock-tracked products are rejected from stock movements (`PRODUCT_NOT_STOCK_TRACKED`).
- **Weighted-average valuation**: on receipt (`oldQty > 0`), `avgCost = (oldQty * oldAvg + inQty * unitCost) / (oldQty + inQty)` rounded half-up to 4 decimal places; when recovering from zero or negative stock (`oldQty <= 0`), the incoming receipt establishes the new `avgCost`. Outbound movements (`issue`, `transfer_out`, negative `adjustment`) post at the current `avgCost`.
- **Race-proof stock & no negative stock**: every balance mutation ensures the `(variant_id, warehouse_id)` row exists via `INSERT ... ON CONFLICT DO NOTHING` and acquires a PostgreSQL `SELECT ... FOR UPDATE` row lock before checking `available = qty_on_hand - qty_reserved`. Simultaneous issues/reservations serialise cleanly. Unless `inventory.allowNegativeStock` is `true`, exceeding available stock returns `409 INSUFFICIENT_STOCK`. Multi-line transfers and adjustments sort lines by `variantId` before locking to avoid deadlocks.
- **Idempotent retries**: callers supplying `lineRef` on `receive`, `issue`, or `adjustLine` safely receive the existing ledger row and balance on duplicate submission without double-posting.
- **Two-step transfers**: `create` (`draft`) -> `dispatch` (issues `transfer_out` from source warehouse, saves dispatched `avgCost` on each line, sets `in_transit`) -> `receive` (posts `transfer_in` into destination warehouse at the line's `unitTransferPrice`, which equals the dispatched `unitCost` when there is no margin, sets `received`). Only `draft` transfers may be edited or cancelled.
- **Inter-branch margin**: a transfer whose warehouses belong to different branches (a warehouse with no branch counts as its own, company-wide branch) may set `includeMargin` with `marginType` `percent` (of unit cost) or `fixed` (amount per unit) and a positive `marginValue`; otherwise `422 MARGIN_REQUIRES_INTER_BRANCH`. The margin is priced at dispatch on the actual average cost, and the destination receives the stock at cost + margin, so its later cost of sales and branch profit reflect the transfer price.
- **Workflow-governed adjustments**: `create` (`draft`) -> `submit`. If an active workflow definition exists for `stock_adjustment`, the adjustment enters `pending_approval` inside the workflow engine and direct `/approve` is blocked (`409 WORKFLOW_REQUIRED`); on workflow approval, ledger entries post, balances update, status becomes `posted`, and `inventory.adjustment.posted` is published inside the approval transaction. When no active workflow exists, a user with `inventory.adjust.approve` may approve directly (or auto-post on submit).
- **Low-stock alerts**: whenever an outbound movement reduces `qty_on_hand` to or below the configured `reorder_levels.reorder_level`, every user listed in `inventory.lowStockNotifyUserIds` receives an `inventory.low_stock` notification and an `inventory.low_stock` outbox event is published in the same transaction.
- **Soft-delete guards**: products and variants cannot be soft-deleted while any variant holds non-zero `qty_on_hand`, non-zero `qty_reserved`, or appears in open transfers or adjustments. The default variant cannot be deleted directly (delete the product instead).
- **Branch scoping & tenant isolation**: all queries run inside `PrismaService.withTenant` under PostgreSQL RLS. Users restricted to specific branches see only company-wide warehouses (`branchId = null`) and warehouses of their assigned branches (out-of-scope records return `404`).
- **Ledger reconciliation**: `GET /inventory/reports/reconcile` recomputes `SUM(qty_change)` from `stock_ledger` and `SUM(qty_open)` from active `stock_reservations`, comparing against `stock_balances` and reporting any drift.

## Exported API for other modules
- `StockLedgerService` (all methods take `tx: Prisma.TransactionClient` as the first argument so callers stay atomic):
  - `receive(tx, input)` — GRNs, returns, transfers in.
  - `issue(tx, input)` — POS sales, sales dispatches, transfers out.
  - `adjustLine(tx, input)` — signed stock adjustments.
  - `reserve(tx, input)`, `releaseReservation(tx, input)`, `consumeReservation(tx, input)` — Sales Order stock reservation lifecycle.
  - `getBalance(tx, companyId, variantId, warehouseId)` — live on-hand, reserved, available, and weighted average cost.
- `CatalogService`: `findVariantByBarcode(tx, companyId, code)` (POS scanning), `getConversionFactor(tx, companyId, fromUnitId, toUnitId)`.
- `WarehousesService`: `findActiveInTx(tx, companyId, warehouseId)`.
- Document policy `'product'` registered in `DocumentPolicyRegistry` (`view: inventory.view`, `upload/delete: inventory.products.manage`).
- Workflow handler `'stock_adjustment'` registered in `WorkflowRegistry`.

## Endpoints (`/api/v1/inventory`)
- Catalog: `GET/POST categories`, `GET categories/tree`, `GET/PATCH categories/:id`; `GET/POST units`, `PATCH units/:id`; `GET/POST unit-conversions`, `DELETE unit-conversions/:id`; `GET/POST products`, `GET/PATCH/DELETE products/:id`; `POST products/:id/variants`, `GET/PATCH/DELETE variants/:id`; `POST variants/:id/barcodes`, `GET barcodes/:code`, `DELETE barcodes/:id`.
- Warehouses: `GET/POST warehouses`, `GET/PATCH warehouses/:id`, `GET/POST warehouses/:id/locations`, `PATCH warehouses/:id/locations/:locationId`.
- Stock: `GET stock/balances`, `GET stock/ledger`, `GET stock/reservations`, `POST stock/receive`, `POST stock/issue`, `POST stock/reservations`, `POST stock/reservations/:id/release`, `POST stock/reservations/:id/consume`.
- Transfers: `GET/POST transfers`, `GET/PATCH transfers/:id`, `POST transfers/:id/dispatch`, `POST transfers/:id/receive`, `POST transfers/:id/cancel`.
- Adjustments: `GET/POST adjustments`, `GET/PATCH adjustments/:id`, `POST adjustments/:id/submit`, `POST adjustments/:id/approve`, `POST adjustments/:id/reject`, `POST adjustments/:id/cancel`.
- Reorder & Reports: `GET/POST reorder-levels`, `PATCH/DELETE reorder-levels/:id`, `GET reports/valuation`, `GET reports/low-stock`, `GET reports/reconcile`.

## Tables
`product_categories`, `units`, `unit_conversions`, `products`, `product_variants`, `barcodes`, `warehouses`, `warehouse_locations`, `stock_balances`, `stock_ledger`, `stock_reservations`, `reorder_levels`, `stock_transfers`, `stock_transfer_lines`, `stock_adjustments`, `stock_adjustment_lines` (all tenant tables with RLS; migration `00000000000013_inventory`).
Sequence keys: `stock_transfer` (`TRF-`), `stock_adjustment` (`ADJ-`).
Settings: `inventory.allowNegativeStock` (default `false`), `inventory.lowStockNotifyUserIds` (default `[]`).
Notification template: `inventory.low_stock`.

## Events (outbox)
Published:
- `inventory.low_stock` (variant, product, warehouse, `qtyOnHand`, `reorderLevel`, `reorderQty`)
- `inventory.transfer.dispatched` (transfer id/no, source/dest warehouses, lines with locked `unitCost`)
- `inventory.transfer.received` (transfer id/no, source/dest warehouses, lines)
- `branch_transfer.dispatched` / `branch_transfer.received`: finance events, published only for inter-branch moves, by both stock transfers and manufacturing transfers. See below.

## Inter-branch transfer accounting
Finance posts these events through the posting-rule engine, like `grn.posted`. Until a company creates and activates rules for them, each event shows up under Finance → Posting failures, where it can be retried once the rules exist. The posting-rule dialog has a **Use inter-branch template** button that fills in the lines below; only the GL accounts need choosing.

Payload: `id`/`sourceId` (transfer id, for idempotency), `docType` (`stock_transfer|manufacturing_transfer`), `transferNo`, `entryDate`, `fromBranchId`, `toBranchId`, `fromWarehouseId`, `toWarehouseId`, and the amounts below.

| Event | Line | Amount field | Branch field |
|---|---|---|---|
| `branch_transfer.dispatched` | DR Inter-branch current account | `totalTransferValue` | `fromBranchId` |
| | DR Inter-branch transfer loss (optional) | `marginLoss` | `fromBranchId` |
| | CR Inventory | `totalCost` | `fromBranchId` |
| | CR Inter-branch margin income (optional) | `marginGain` | `fromBranchId` |
| `branch_transfer.received` | DR Inventory | `totalTransferValue` | `toBranchId` |
| | CR Inter-branch current account | `totalTransferValue` | `toBranchId` |

- The inter-branch current account is debited for the source branch and credited for the receiving branch. Once a transfer is received it nets to zero for the company, and each branch's balance shows what it is owed or owes. While a transfer is in transit, the company-wide balance equals the goods in transit.
- `marginLoss` is only non-zero on manufacturing transfers whose stock was issued at an average cost above the transfer price.
- The margin is income for the source branch. For the company as a whole it is unrealised until the receiving branch sells the stock; eliminate the margin on unsold transferred stock in consolidated statements.
- Transfers dispatched before this feature have no dispatch journal, so their receipt publishes no finance event.
- `inventory.adjustment.posted` (adjustment id/no, warehouse, reason, postedAt, lines with `qtyChange`, `unitCost`, `balanceAfter`)

## Error codes
`DUPLICATE_CODE` (409), `DUPLICATE_SKU` (409), `DUPLICATE_BARCODE` (409), `DUPLICATE_CONVERSION` (409), `DUPLICATE_REORDER_LEVEL` (409), `CATEGORY_NOT_FOUND` (422), `CATEGORY_CYCLE` (422), `UNIT_NOT_FOUND` (422), `SAME_UNIT` (422), `INVALID_FACTOR` (422), `VARIANT_NOT_FOUND` (422), `PRODUCT_NOT_STOCK_TRACKED` (422), `PRODUCT_HAS_STOCK` (409), `PRODUCT_IN_USE` (409), `CANNOT_DELETE_DEFAULT_VARIANT` (422), `VARIANT_HAS_STOCK` (409), `VARIANT_IN_USE` (409), `BRANCH_NOT_FOUND` (422), `WAREHOUSE_NOT_FOUND` (422), `WAREHOUSE_INACTIVE` (422), `LOCATION_NOT_FOUND` (422), `SAME_WAREHOUSE` (422), `INVALID_QUANTITY` (422), `INVALID_QUANTITY_PRECISION` (422), `INVALID_COST` (422), `INSUFFICIENT_STOCK` (409), `INVALID_STATE` (409), `WORKFLOW_REQUIRED` (409), `VERSION_MISMATCH` (409).

## Known limits
- Valuation uses weighted average cost only; FIFO/LIFO cost layers are not tracked in the database.
- Batch/lot numbers and serial numbers are not yet persisted in `stock_ledger` or `stock_balances` (pure FEFO sorting and expiry helpers are provided in `inventory.logic.ts` for a future lot-tracking migration).
- Location (`location_id`) is recorded on `stock_ledger` movements for traceability, while `stock_balances` and reservations aggregate at the `(variant_id, warehouse_id)` level rather than per bin.
- No inter-branch invoice document is created; the journals above carry the accounting.
- Transfers cannot be partially received or cancelled once dispatched (`in_transit`); discrepancies after dispatch are handled via a stock adjustment after receipt.
- Low-stock alerts fire on every outbound movement that leaves `qty_on_hand <= reorder_level` (no cooldown window is stored per variant).
- Product images/datasheets attach through the shared `/documents` endpoint (`ownerType: 'product'`); no thumbnail generation or CDN pipeline is included.

## Acceptance (verified by e2e and unit suites)
Pure decimal logic (weighted average cost including negative-stock recovery, unit decimal validation/rounding, unit conversion forward/inverse/composition, FEFO sorting & expiry, reorder alerts, category cycle detection, valuation & reconciliation drift); catalog CRUD, category hierarchy & cycle rejection, optimistic locking, units & conversions, products with auto-default variant, variant price inheritance, barcode primary switching & exact lookup, product document attachment, soft-delete guards; branch-scoped warehouse visibility & RBAC enforcement; stock receive/issue weighted average cost, `lineRef` idempotency, unit precision & non-stock-tracked enforcement, negative-stock guard; reservation lifecycle (reserve, block excess issue, partial release, consume) and 8-way concurrent issue/reserve race test proving zero negative stock; database-level append-only trigger & revoked grants on `stock_ledger`; two-step transfer dispatch -> receive preserving weighted average cost; direct and workflow-governed stock adjustments with `inventory.adjustment.posted` outbox events; low-stock notification + outbox event + low-stock report; valuation & zero-drift reconciliation; cross-company isolation (404 / empty lists) and audit hash-chain integrity.
