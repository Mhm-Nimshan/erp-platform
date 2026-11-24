# Module dependencies and integration map (Phase 01)

Status: DRAFT.

## 1. Layering (no upward or circular imports)

```mermaid
flowchart TB
  subgraph L0[L0 Platform kernel]
    common[common / config / database]
  end
  subgraph L1[L1 Core platform]
    auth --> users
    users --> rbac[roles & permissions]
    companies --> branches
    audit
    outbox[outbox / events]
    notifications
    workflows
    documents
    settings[settings & sequences]
  end
  subgraph L2[L2 Master data]
    org[org: departments, designations]
    products
    customers
    suppliers
  end
  subgraph L3[L3 Operational modules]
    employees --> attendance --> leave
    payroll
    crm[leads, pipeline, support]
    inventory
    procurement
    sales
    pos
    projects
  end
  subgraph L4[L4 Financial]
    accounting
    invoices
    payments
  end
  subgraph L5[L5 Reporting]
    reports
  end
  L0 --> L1 --> L2 --> L3 --> L4 --> L5
```

Rule: a module may import only from lower layers, or from a peer through a published service interface. Upward flows (e.g. POS → accounting) are **events through the outbox**, so L3 never imports L4.

## 2. Integration map (who triggers what)

| # | Trigger (source module) | Effect (target module) | Mechanism | Atomic with source? |
|---|---|---|---|---|
| I1 | Employee created (employees) | Employee directory, optional user account, leave entitlements initialised | Event `employee.created` | Entitlements: same tx; user invite: async |
| I2 | Leave approved (leave) | Balance deducted; attendance rows marked "on leave" | Same module service + `attendance` public service | Yes (one tx) |
| I3 | Attendance approved → Payroll input | Overtime and unpaid-leave days feed payroll run | Payroll pulls via attendance service at run time | Read only |
| I4 | Payroll run approved (payroll) | Journal: salary expense, EPF/ETF payable, net pay payable | Event `payroll.approved` → accounting posting rule | Outbox, async, retried; run marked "posted" after journal id returned |
| I5 | Lead converted (crm) | Customer created (shared table), opportunity created | Same tx via customers service | Yes |
| I6 | Customer created (customers) | Visible to sales and POS | Shared master data | n/a |
| I7 | Sales order confirmed (sales) | Stock reserved | `inventory.reserve()` | Yes |
| I8 | Invoice issued (invoices) | AR entry, journal (Dr AR, Cr Revenue, Cr Tax) | Event `invoice.issued` | Invoice + outbox row same tx; journal async |
| I9 | Payment received (payments) | Allocate to invoices, bank/cash journal | Event `payment.received` | As I8 |
| I10 | POS sale completed (pos) | Sale + payments + stock ledger OUT + loyalty in ONE tx; journal (cash/bank, revenue, tax, COGS) async | `inventory.issue()` in tx; outbox `pos.sale.completed` | Stock: yes. Journal: async |
| I11 | POS refund approved (pos) | Stock ledger IN (reversal), payment refund, reversing journal | Same as I10 reversed | Same |
| I12 | Requisition approved (procurement) | Workflow engine steps; PO can be created | Workflow engine | Yes |
| I13 | GRN posted (procurement/warehouse) | Stock ledger IN, PO received qty updated, AP accrual journal | `inventory.receive()` in tx; outbox | Stock: yes. Journal: async |
| I14 | Supplier invoice approved | AP balance, journal (3-way match) | Event | Async |
| I15 | Supplier payment (payments) | AP allocation, bank journal | Event | Async |
| I16 | Timesheet approved (projects) | Project cost actuals; optional payroll cost allocation | Event | Async |
| I17 | Stock below reorder level (inventory) | Notification (+ optional requisition suggestion) | Event | Async |
| I18 | Any critical write | Audit row | Interceptor + explicit service call | Same tx for financial/permission data |

## 3. Event and consistency rules
- Transactional outbox: `outbox_events(id, company_id, type, payload, status, attempts, available_at)` written in the same DB transaction as the business change. A BullMQ worker polls/dispatches; consumers are idempotent (dedupe on event id).
- "Async journal" means the source document has a `posting_status` (`pending|posted|failed`). Failures surface in an admin queue; they never roll back the sale.
- Cross-module calls go through exported provider classes only; Prisma client access to another module's tables is forbidden (enforced by an ESLint import rule and dependency-cruiser in CI).

## 4. Build-order dependencies
| Module | Needs first |
|---|---|
| Auth/RBAC | config, database |
| Companies/branches | auth |
| Audit, outbox, sequences | companies |
| Workflow | users, notifications |
| Employees/HR org | companies, workflow, documents |
| Leave | employees, attendance, workflow |
| Payroll | employees, attendance, settings (statutory rules); accounting for posting (can ship before, posting disabled) |
| CRM | customers, users |
| Inventory | products, warehouses |
| Procurement | suppliers, inventory, workflow |
| POS | products, inventory, customers, payments (record-level) |
| Sales | customers, inventory, workflow |
| Accounting | companies, settings; consumed by everything via events |
| Projects | employees, accounting (costs) |
| Reports | read models from all |

Because payroll, POS and procurement all emit accounting events, the accounting **posting-rule contract** (event name + payload schema) is designed in Phase 02 even though accounting is implemented later; until then events accumulate in the outbox with consumers disabled.
