# Module: Sales & Point of Sale (POS)

Status: **implemented and verified** (`apps/api/src/modules/sales-pos`; unit tests `sales-pos.logic.spec.ts`, e2e suite `test/sales-pos.e2e-spec.ts`).
Not yet built: payment-gateway terminal SDK integrations, automatic customer credit-limit enforcement against open AR balances, loyalty point redemption at checkout, UI.

## Purpose
End-to-end B2B sales order-to-cash (`SAL-01`: quotations, sales orders with inventory reservations, partial/full deliveries, immutable sales invoices with sales-rep commissions, and credit notes with optional stock restock) and retail Point of Sale (`POS-01..07`: registers, receipt templates, shift cash drawers & variance reconciliation, atomic checkout with split payments & discount caps, hold/resume carts, idempotent offline sync with stock-conflict flagging, manager-approved refunds reversing stock & loyalty, audited receipt reprints, and an append-only customer loyalty points ledger). Built on CRM (`CustomersService`), Inventory (`StockLedgerService`), Workflows, Sequences, Settings, Audit, and Outbox.

## Permissions
| Permission | Allows |
|---|---|
| `sales.view` | View quotations, sales orders, deliveries, invoices, and credit notes (within branch scope) |
| `sales.quotes.manage` | Create, edit, submit, and cancel sales quotations |
| `sales.quotes.approve` | Directly approve or reject sales quotations when no approval workflow definition is active |
| `sales.orders.manage` | Convert quotations to sales orders, create/edit/confirm/cancel sales orders, and post deliveries |
| `sales.invoices.manage` | Create/edit/issue/void sales invoices and issue sales credit notes |
| `pos.config.manage` | Create and edit POS registers and receipt templates |
| `pos.shifts.manage` | List registers, open own shifts, record cash-in/cash-out movements, and close own shifts |
| `pos.shifts.reconcile` | View/close any shift in branch scope and reconcile closed shifts |
| `pos.sales.create` | Complete POS checkouts, hold/resume/void carts, sync offline POS sales, reprint receipts, view templates and customer loyalty balances |
| `pos.discounts.override` | Override the company's `pos.maxCashierDiscountPercent` cap on POS sales |
| `pos.refunds.request` | View and request POS refunds |
| `pos.refunds.approve` | Approve or reject pending POS refunds (self-approval refused) |

All permission keys already exist in `permissions.catalogue.ts` and are assigned to `Company Admin`, `Sales Manager`, `Sales Representative`, and `Cashier` role templates.

## Model
- **Sales**:
  - `sales_quotations` / `sales_quotation_lines` (`QT-`): draft -> `pending_approval` -> `approved` -> `converted` (or `rejected` / `cancelled`). Supports workflow approval (`entityType: 'sales_quotation'`) or direct approval via `sales.quotes.approve`.
  - `sales_orders` / `sales_order_lines` (`SO-`): draft -> `confirmed` -> `partially_delivered` -> `delivered` -> `invoiced` (or `cancelled`). Each stock-tracked line stores `reservation_id` upon confirmation.
  - `sales_deliveries` / `sales_delivery_lines` (`DN-`): partial or full dispatches consuming reservations (or issuing unreserved stock) and snapshotting `unit_cost`.
  - `sales_invoices` / `sales_invoice_lines` (`INV-`): draft -> `issued` -> `partially_paid` / `paid` (or draft -> `voided`). Protected by DB trigger `sales_invoices_immutable_guard`: once issued, `customer_id`, `subtotal`, `tax_amount`, `total_amount`, and `invoice_date` cannot be altered.
  - `sales_credit_notes` (`CN-`): issued against `issued` / `partially_paid` / `paid` invoices; optionally restocks items (`restock = true`) into a warehouse.
- **POS**:
  - `pos_registers`: unique `(company_id, code)` bound to a `branch_id` and `warehouse_id`.
  - `pos_receipt_templates`: unique `(company_id, name)` with `format` (`thermal_80mm | thermal_58mm | a4`), `header_text`, `footer_text`, and `is_default`.
  - `pos_shifts` (`SHF-`): `open | closed | reconciled`. Partial unique index `pos_shifts_one_open_per_register` enforces at most one open shift per register at the database level.
  - `pos_cash_movements`: `cash_in | cash_out` entries with `CHECK (amount > 0)`.
  - `pos_sales` / `pos_sale_lines` / `pos_payments` (`R-`): `id` accepts client-generated UUIDs for offline sync; tracks `is_offline`, `sync_status` (`synced | conflict`), `conflict_details`, `cogs_amount`, `loyalty_earned`, and `status` (`held | completed | refunded | partially_refunded | voided`).
  - `pos_refunds` (`PRFD-`): `pending | approved | rejected`, referencing original sale and open shift.
  - `loyalty_ledger`: **append-only** (`REVOKE UPDATE, DELETE, TRUNCATE FROM erp_app` + `loyalty_ledger_no_update` trigger). Signed points (`earn` positive, `reversal` / `redeem` negative).

## Business rules
- **Exact decimal arithmetic** (`sales-pos.logic.ts`, pure `Prisma.Decimal`, unit tested): all money and quantities use `NUMERIC(19,4)`, rates use `NUMERIC(9,6)`, and API payloads use decimal strings. Document totals preserve `subtotal - discountAmount + taxAmount = totalAmount`.
- **Sales Order Confirmation (Integration I7)**: in ONE atomic transaction, locks the order, verifies customer is active via `CustomersService.assertActive`, reserves stock for every stock-tracked line via `StockLedgerService.reserve`, and stores `reservationId`. Insufficient stock rolls back the entire confirmation (`409 INSUFFICIENT_STOCK`). Cancelling a confirmed order releases all reservations via `StockLedgerService.releaseReservation`.
- **Deliveries**: consumes active reservations via `StockLedgerService.consumeReservation` (or `issue` if unreserved), prevents over-delivery (`422 OVER_DELIVERY`), updates `qtyDelivered` and order status (`partially_delivered` / `delivered`).
- **Sales Invoice Issue (Integration I8)**: computes sales-rep commission (`subtotal * commissionRate / 100`), transitions invoice to immutable `issued`, audits, and publishes `invoice.issued` in the same transaction. Corrections use `SalesCreditNote` (which prevents crediting more than remaining invoice total, optionally restocks via `StockLedgerService.receive(..., movementType: 'return_in')`, and publishes `sales.credit_note.issued`).
- **POS Checkout (Integration I10)**: in ONE atomic transaction, validates open shift, active customer (if attached), discount cap against `pos.maxCashierDiscountPercent` (refused with `403 DISCOUNT_LIMIT_EXCEEDED` unless `pos.discounts.override` is held), split payments (`sum(payments) >= totalAmount`), deducts stock via `StockLedgerService.issue` (serialised under `FOR UPDATE` so concurrent checkouts never produce negative stock), snapshots `unitCost` and `cogsAmount`, appends `loyalty_ledger` (`earn` = `totalAmount * pos.loyaltyPointsPerUnit`), audits, and publishes `pos.sale.completed`.
- **Hold / Resume**: `hold: true` persists the cart in `held` status without deducting stock, recording payments, or emitting events. Completing (`POST /pos/sales/:id/complete`) runs the full atomic checkout; voiding (`POST /pos/sales/:id/void`) cancels the held cart. Shifts cannot close while held carts remain (`409 SHIFT_HAS_HELD_SALES`).
- **Shift Reconciliation**: `expectedCash = openingFloat + cashSales + cashIn - cashOut - cashRefunds` (where `cashSales` is net cash retained in drawer after change returned to customers), `variance = actualCash - expectedCash`.
- **Offline Sync (`POST /pos/sync`, POS-05)**: each sale in the batch runs in its own tenant transaction keyed by client UUID `(companyId, id)`. Re-sending an already-synced UUID returns `duplicate` without deducting stock again. If a stock-tracked line has insufficient stock at sync time, a PostgreSQL `SAVEPOINT` rolls back only that stock issue, records structured `conflictDetails`, and persists the paid sale with `syncStatus: 'conflict'` so customer payments are never silently dropped.
- **POS Refunds (Integration I11)**: cashiers request refunds (`pos.refunds.request`) with over-refund validation across pending + approved refunds. Approving (`pos.refunds.approve`) refuses self-approval (`403 SELF_APPROVAL`) and in ONE transaction restocks items via `StockLedgerService.receive` (`return_in`), appends a proportional negative `reversal` entry to `loyalty_ledger`, updates sale status (`partially_refunded` / `refunded`), audits, and publishes `pos.refund.completed`.
- **Receipt Reprint**: `POST /pos/sales/:id/reprint` renders the receipt using the requested or default company template and writes an audit entry (`action: 'reprint'`).

## Endpoints
Sales (`/api/v1/sales`):
- Quotations: `GET/POST quotations`, `GET/PATCH quotations/:id`, `POST quotations/:id/{submit,approve,reject,cancel,convert}`.
- Orders: `GET/POST orders`, `GET/PATCH orders/:id`, `POST orders/:id/{confirm,cancel}`.
- Deliveries: `GET/POST deliveries`, `GET deliveries/:id`.
- Invoices: `GET/POST invoices`, `GET/PATCH invoices/:id`, `POST invoices/:id/{issue,void}`.
- Credit Notes: `GET/POST credit-notes`, `GET credit-notes/:id`.

POS (`/api/v1/pos`):
- Config: `GET/POST registers`, `GET/PATCH registers/:id`; `GET/POST receipt-templates`, `GET/PATCH receipt-templates/:id`.
- Shifts: `GET/POST shifts`, `GET shifts/:id`, `POST shifts/:id/{cash-movements,close,reconcile}`.
- Sales: `GET/POST sales`, `GET sales/:id`, `POST sales/:id/{complete,void,reprint}`, `POST sync`.
- Refunds: `GET/POST refunds`, `GET refunds/:id`, `POST refunds/:id/{approve,reject}`.
- Loyalty: `GET customers/:customerId/loyalty`.

All list endpoints paginate server-side (`PageQueryDto`, allow-listed `buildOrderBy`; unknown sort = 400).

## Tables
`sales_quotations`, `sales_quotation_lines`, `sales_orders`, `sales_order_lines`, `sales_deliveries`, `sales_delivery_lines`, `sales_invoices`, `sales_invoice_lines`, `sales_credit_notes`, `pos_registers`, `pos_receipt_templates`, `pos_shifts`, `pos_cash_movements`, `pos_sales`, `pos_sale_lines`, `pos_payments`, `pos_refunds`, `loyalty_ledger` (all tenant tables with RLS enabled and forced; migration `00000000000018_sales_pos`).
Sequence keys: `sales_quotation` (`QT-`), `sales_order` (`SO-`), `delivery_note` (`DN-`), `invoice` (`INV-`), `credit_note` (`CN-`), `pos_shift` (`SHF-`), `pos_receipt` (`R-`), `pos_refund` (`PRFD-`).
Settings: `pos.maxCashierDiscountPercent` (default `10`), `pos.loyaltyPointsPerUnit` (default `0.01`).

## Events (outbox)
Published:
- `invoice.issued`: consumed by Finance (`PostingService`) to auto-post AR/Revenue/Tax journals.
- `sales.credit_note.issued`: emitted when a credit note is issued (includes `restock` and `restockedCost`).
- `pos.sale.completed`: consumed by Finance (`PostingService`) with `netRevenue`, `taxAmount`, `totalAmount`, `cogsAmount`, and `paymentTotals` by method.
- `pos.refund.completed`: emitted on approved POS refund with `refundMethod`, `totalAmount`, `restockedCost`, and `loyaltyReversed`.

## Error codes
`INVALID_DATE_RANGE`, `INVALID_TOTALS`, `INVALID_STATE` (409), `VERSION_MISMATCH` (409), `WORKFLOW_MANAGED` (409), `QUOTATION_EXPIRED`, `CUSTOMER_NOT_ACTIVE`, `CUSTOMER_MISMATCH`, `BRANCH_NOT_FOUND`, `WAREHOUSE_INACTIVE`, `WAREHOUSE_REQUIRED`, `VARIANT_NOT_FOUND`, `INSUFFICIENT_STOCK` (409), `OVER_DELIVERY`, `INVOICE_IMMUTABLE` (409), `CREDIT_EXCEEDS_INVOICE`, `DUPLICATE_CODE` (409), `DUPLICATE_NAME` (409), `REGISTER_INACTIVE`, `SHIFT_ALREADY_OPEN` (409), `SHIFT_NOT_OPEN` (409), `SHIFT_NOT_OWNED` (403), `SHIFT_HAS_HELD_SALES` (409), `SHIFT_RECONCILED` (409), `DISCOUNT_LIMIT_EXCEEDED` (403), `INSUFFICIENT_PAYMENT`, `OVER_REFUND`, `SELF_APPROVAL` (403).

## Known limits
- **Credit limit checks**: `CustomersService.assertActive` validates customer status, but automatic AR balance vs `crm_customers.credit_limit` enforcement is not yet wired (Finance owns AR open balances).
- **Offline sync conflicts**: When `inventory.allowNegativeStock` is `false` and an offline sale exceeds on-hand stock at sync time, the conflicted line is not deducted into negative inventory; instead the sale is flagged `syncStatus = 'conflict'` with `conflictDetails` for back-office reconciliation via stock adjustment.
- **Loyalty redemption**: Loyalty points are accrued (`earn`) and reversed on refunds (`reversal`), and the balance is queryable, but spending points as a tender method (`redeem`) during checkout is not implemented yet.
- **Tax calculation**: Tax rates are supplied per line (no automatic tax-code lookup by customer/product jurisdiction yet).
- **POS refund self-approval**: Self-approval of POS refunds is unconditionally rejected (`403 SELF_APPROVAL`); a separate user with `pos.refunds.approve` must approve.
- **AppModule wiring**: The integrator registers `SalesPosModule` in `apps/api/src/app.module.ts`.

## Acceptance
Verified by unit tests (`sales-pos.logic.spec.ts`) and e2e suite (`test/sales-pos.e2e-spec.ts`):
- Pure decimal math for lines, cart discounts, cashier discount caps, split payment change & net drawer cash, shift variance, loyalty points, and commissions.
- Sales quotation CRUD, optimistic locking, submit/approve, conversion to sales order; atomic sales order confirmation reserving real stock (I7), rollback on insufficient stock, and reservation release on cancellation; partial & full deliveries consuming reservations and blocking over-delivery; sales invoice issuance computing commission, enforcing DB immutability trigger, and publishing `invoice.issued` (I8); credit note with `restock: true` receiving stock back and publishing `sales.credit_note.issued`.
- POS register & template management; single-open-shift-per-register enforcement, cash movements, shift close variance, and manager reconciliation; atomic POS checkout with split payments, discount cap & override, COGS & stock deduction, append-only `loyalty_ledger` DB trigger, hold/resume cart, audited receipt reprint, and `pos.sale.completed` outbox event (I10); 4-way concurrent checkout race test proving zero negative stock; offline sync idempotency by client UUID (single stock deduction) and stock conflict flagging without dropping paid sales (POS-05); POS refund approval refusing self-approval, restocking inventory, reversing loyalty, and publishing `pos.refund.completed` (I11); cross-company isolation, branch scoping, and cryptographic audit chain verification.
