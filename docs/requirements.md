# Requirements (Phase 01)

Status: DRAFT for review. Nothing here is implemented yet.
Priority key: **P0** = needed for core platform / first usable release, **P1** = main business value, **P2** = later.

## 1. Business objectives

1. One system of record for HR, CRM, sales/POS, inventory, procurement, finance and projects, replacing disconnected tools.
2. Every operational event produces the correct downstream records (stock, ledger, audit) automatically.
3. Multiple companies and branches on one deployment with strict data isolation.
4. Sri Lanka first (LKR, Asia/Colombo, EPF/ETF), but all statutory rules are data, not code.

## 2. Functional requirements

IDs are stable; module docs and tests will reference them.

### 2.1 Core platform (P0)
| ID | Requirement |
|---|---|
| CORE-01 | Login with OIDC/JWT, refresh-token rotation, logout, session list/revoke, MFA (TOTP). |
| CORE-02 | Account lockout and rate limiting on auth endpoints. |
| CORE-03 | Users, roles, permissions; permissions are `module.resource.action` strings; roles are configurable per company; 14 default roles seeded. |
| CORE-04 | Access scope per user-role assignment: company, branch set, or all branches. |
| CORE-05 | Company and branch CRUD; every tenant-owned row carries `company_id` (and `branch_id` where relevant). |
| CORE-06 | Audit log (append-only): actor, company, action, module, entity, before/after, IP, correlation ID. |
| CORE-07 | Reusable approval engine: single/multi-level, conditional, delegation, rejection, resubmission, comments, escalation, history. |
| CORE-08 | Notifications: in-app + email, templates, preferences, queued via BullMQ. |
| CORE-09 | Document storage on S3-compatible store with authorization on every download. |
| CORE-10 | Settings: currency, timezone, date/number format, numbering sequences, tax and statutory rules (effective-dated). |
| CORE-11 | Idempotency keys for sensitive POSTs (payments, POS sales, payroll run, journal posting). |
| CORE-12 | Transactional outbox for cross-module events. |

### 2.2 HRM (P1)
| ID | Requirement |
|---|---|
| HR-01 | Organization: departments, teams, designations, job grades, reporting hierarchy, org chart. |
| HR-02 | Employee master: personal, contact, emergency contacts, addresses, employment, documents, history; auto employee ID per company. |
| HR-03 | Attendance: check-in/out, manual entry, late/early/overtime/missing detection, correction requests with approval, biometric import endpoint (readiness only). |
| HR-04 | Leave: types, entitlements, accrual, balances, half-day, apply/approve/reject/cancel, holiday calendar, history. Approval updates balance and attendance. |
| HR-05 | Payroll: salary structures, components (allowance/deduction), overtime, bonuses, revisions, monthly run, approval, payslips, history. |
| HR-06 | Statutory: EPF/ETF/PAYE as effective-dated configurable rules; no hardcoded rates. |
| HR-07 | Payroll posting creates a balanced journal in accounting (P1 after finance exists). |
| HR-08 | Recruitment: vacancies, candidates, CV upload, interviews, feedback, stages, offers. |
| HR-09 | Performance: KPIs, goals, review cycles, appraisals, feedback; training records. |
| HR-10 | Employee self-service: profile (permitted fields), payslips, leave, attendance, corrections, documents, announcements. |

### 2.3 CRM (P1)
| ID | Requirement |
|---|---|
| CRM-01 | Leads: source, owner, status, score, duplicate detection (email/phone/name), history, conversion to customer + opportunity. |
| CRM-02 | Customers: individual/business, category, contacts, billing/shipping addresses, credit limit, status, documents. |
| CRM-03 | Pipeline: configurable pipelines and stages, opportunities with value/probability/owner, won/lost with reason. |
| CRM-04 | Activities: calls, emails, meetings, notes, tasks, reminders; unified timeline per lead/customer/opportunity. |
| CRM-05 | Campaigns: audiences, performance, lead attribution (email sending via integration). |
| CRM-06 | Support tickets: priority, assignment, status, SLA timestamps, complaints, resolution. |
| CRM-07 | A customer created in CRM is the same record used by Sales and POS (single `customers` table). |

### 2.4 Inventory and warehouse (P1)
| ID | Requirement |
|---|---|
| INV-01 | Products, categories, variants, SKUs, barcodes, UoM and conversions, cost/selling price lists. |
| INV-02 | Warehouses and locations; stock per product/variant/warehouse/location/batch. |
| INV-03 | **Stock ledger is the source of truth**: every balance change is a ledger row written in the same DB transaction. Balances are derived or maintained by the same transaction. |
| INV-04 | Transfers (two-step: dispatch, receive), adjustments with approval, reservations, returns. |
| INV-05 | Batches, serials, expiry tracking (FEFO picking), reorder levels, low-stock notification. |
| INV-06 | Valuation method per company (weighted average first; FIFO later) and valuation report. |

### 2.5 Procurement (P1)
| ID | Requirement |
|---|---|
| PRO-01 | Suppliers: categories, contacts, documents, balances. |
| PRO-02 | Requisition → approval → RFQ → quotation comparison → PO (with revisions). |
| PRO-03 | GRN with partial deliveries; posting a GRN writes stock ledger rows and an accrual/AP entry. |
| PRO-04 | Supplier invoices with three-way match (PO, GRN, invoice), supplier payments, purchase returns. |

### 2.6 Sales and POS (P1)
| ID | Requirement |
|---|---|
| SAL-01 | Quotation → approval → sales order → fulfilment/delivery → invoice → payment; returns and credit notes; commissions. |
| POS-01 | Terminal UI: barcode/search, cart, line and cart discounts (permission-limited), tax, customer or walk-in, hold/resume. |
| POS-02 | Payments: cash, card, bank transfer, digital, split, partial where allowed; refunds need `pos.refunds.approve`. |
| POS-03 | Registers and shifts: opening float, cash in/out, close with expected vs actual, variance recorded. |
| POS-04 | Receipts: thermal (ESC/POS via browser print or local agent) and A4; templates; reprint is audited. |
| POS-05 | Offline: client generates UUID transaction ID; server upserts by ID so sync is idempotent; stock conflicts are flagged, never silently dropped. |
| POS-06 | Completed sale in one DB transaction: sale, payments, stock ledger, loyalty, outbox event for accounting. |
| POS-07 | Returns/exchanges reverse stock and payments with linkage to the original sale; loyalty points. |

### 2.7 Finance (P1/P2)
| ID | Requirement |
|---|---|
| FIN-01 | Chart of accounts, categories, fiscal years and periods (open/closed). |
| FIN-02 | Journals: balanced check (debit = credit) before posting; posted entries immutable; corrections by reversal. |
| FIN-03 | AR/AP: invoices, credit/debit notes, receipts, vouchers, allocation of payments, ageing. |
| FIN-04 | Bank accounts, statement import, reconciliation. |
| FIN-05 | Expenses with approval; budgets; tax configuration. |
| FIN-06 | Trial balance, P&L, balance sheet, cash flow, general ledger report. |
| FIN-07 | Posting rules map business events (POS sale, GRN, payroll, invoice) to accounts per company. |

### 2.8 Projects (P2)
PRJ-01 projects, members, tasks, priorities, milestones, progress; PRJ-02 time entries and timesheets with approval; PRJ-03 budgets and expenses; PRJ-04 project cost report feeding from timesheets and expenses.

### 2.9 Reporting (P1/P2)
RPT-01 dashboard widgets per the master prompt; RPT-02 filters (date, company, branch, department); RPT-03 export CSV/XLSX/PDF, print views; RPT-04 report access via permissions; RPT-05 scheduled reports via BullMQ.

## 3. Non-functional requirements

| ID | Requirement | Target (to be validated) |
|---|---|---|
| NFR-01 | Tenant isolation | Every query scoped by company; enforced in a Prisma extension AND covered by automated cross-tenant tests. Consider PostgreSQL RLS as defense in depth (open decision D3). |
| NFR-02 | Money | `NUMERIC(19,4)`; arithmetic in decimal library; never JS floats. |
| NFR-03 | Performance | API p95 < 300 ms for list endpoints at 1M rows with indexes; POS checkout p95 < 500 ms. |
| NFR-04 | Concurrency | Stock decrement and document numbering safe under concurrent requests (row locks / atomic updates; tested). |
| NFR-05 | Availability | POS continues offline; server stateless for horizontal scaling. |
| NFR-06 | Security | OWASP ASVS L2 as the target checklist; Argon2id; secrets from env/secret manager; HTTPS only in prod. |
| NFR-07 | Auditability | All writes to financial, payroll, permission and stock data audited. |
| NFR-08 | Data retention | Financial and payroll records retained (minimum period per local law, to be confirmed); soft-delete only where safe. |
| NFR-09 | i18n | UI strings externalized; en first, si/ta later; multi-currency with stored exchange rates. |
| NFR-10 | Accessibility | WCAG 2.1 AA for the web app. |
| NFR-11 | Observability | Structured JSON logs with correlation ID, Sentry, health/readiness endpoints. |
| NFR-12 | Backups | Daily PostgreSQL backups with tested restore; object-store versioning. |
| NFR-13 | Testing | Unit tests on all business rules; integration tests against real Postgres; E2E for key flows; CI gates merges. |

## 4. Business rules (cross-cutting)
- BR-01 Posted journals, issued invoices, closed payroll runs and stock ledger rows are never edited or deleted; use reversal.
- BR-02 A user may only act within company/branch scopes granted to them; the server derives scope from the session, never from request bodies.
- BR-03 Approvals cannot be self-approved unless the workflow explicitly allows it.
- BR-04 Document numbers (employee, invoice, PO, etc.) come from per-company sequences allocated atomically; gaps allowed, duplicates not.
- BR-05 Closed financial periods reject postings.
- BR-06 Optimistic locking (`version` column) on documents edited concurrently.

## 5. Assumptions
- Single deployment serves many companies (shared database, `company_id` column), not database-per-tenant.
- Online-only for all modules except POS.
- Thermal printing via browser print dialog initially; ESC/POS agent later.
- Email via SMTP; SMS/WhatsApp out of scope for v1.
- Payment card processing through an external gateway adapter; no card data stored (PCI scope avoided).

## 6. Constraints
- TypeScript everywhere; stack as specified in the master prompt.
- Modular monolith; modules talk through exported services/events, no cross-module Prisma access to foreign tables.

## 7. Open decisions
See [scope.md](scope.md) section 5.
