# Database design (Phase 02)

Status: DRAFT table plan. The Prisma schema and migrations come in Phase 03/04; this document is the contract they must meet. ER diagram: [er-diagram.mmd](er-diagram.mmd) (core + one slice per module).

## 1. Global conventions
- PK: `id UUID` (UUIDv7 generated in app for index locality; `gen_random_uuid()` fallback).
- Timestamps: `created_at`, `updated_at` `timestamptz` UTC. `created_by`, `updated_by` UUID (users) on business tables.
- Tenant columns: `company_id UUID NOT NULL` on every tenant table; `branch_id UUID NULL` where data is branch-owned. Composite FKs `(company_id, x_id)` to parents where practical so a child can never point at another company's parent.
- Money `NUMERIC(19,4)`, quantity `NUMERIC(19,4)`, percent/rate `NUMERIC(9,6)`, currency `CHAR(3)` plus `exchange_rate NUMERIC(18,8)` on foreign-currency documents.
- `version INT NOT NULL DEFAULT 1` on editable documents (optimistic lock).
- Soft delete (`deleted_at`) only for master data (customers, products, suppliers, employees' non-financial docs). Never for ledgers, journals, invoices, payroll, audit.
- Status columns are `VARCHAR` + `CHECK` (MySQL 8.0.16+/MariaDB 10.2+); chosen per table in the Prisma phase (enums for stable, CHECK for evolving).
- Unique constraints are tenant-scoped: `UNIQUE (company_id, code)`; partial unique indexes where `deleted_at IS NULL`.
- Every FK column is indexed; list screens get composite indexes `(company_id, status, created_at DESC)` style.
- Users: one application user (DML + the DDL needed for migrations; on cPanel the single account user), optionally a separate migrator user and a read-only user for reporting/BI. Tenant isolation is application-level (see [mysql-migration.md](mysql-migration.md)).

## 2. Table plan by module
(PK/tenant columns implied. "Imm" = immutable after insert/post. "Seq" = uses number sequence.)

### Platform
| Table | Key columns / constraints |
|---|---|
| companies | name, legal_name, reg_no, base_currency, timezone, date_format, number_format, fiscal_year_start; UNIQUE reg_no |
| branches | company_id, code, name, address, is_active; UNIQUE(company_id,code) |
| users | email (citext UNIQUE), password_hash (argon2id), status, mfa_enabled, mfa_secret_enc, failed_attempts, locked_until, employee_id NULL |
| user_sessions | user_id, refresh_hash, family_id, expires_at, revoked_at, ip, user_agent |
| roles | company_id NULL for system templates, name, is_system; UNIQUE(company_id,name) |
| permissions | key UNIQUE (`module.resource.action`), description |
| role_permissions | role_id, permission_id; PK(both) |
| user_role_assignments | user_id, role_id, company_id, branch_id NULL; UNIQUE(user_id,role_id,company_id,branch_id) |
| audit_logs (Imm) | company_id, user_id, module, action, entity_type, entity_id, before JSONB, after JSONB, ip, correlation_id, prev_hash, hash |
| outbox_events | type, payload JSONB, status, attempts, available_at, processed_at |
| idempotency_keys | company_id, key, route, request_hash, response JSONB, expires_at; UNIQUE(company_id,key,route) |
| number_sequences | company_id, key, period, next_value; UNIQUE(company_id,key,period) |
| settings | company_id, scope, key, value JSONB |
| tax_codes | company_id, code, rate, inclusive, valid_from, valid_to |
| currencies / exchange_rates | code, rate, as_of |
| notification_templates, notifications, notification_preferences | per user/channel/event |
| documents | owner_entity_type, owner_entity_id, storage_key, mime, size, checksum, uploaded_by |
| workflow_definitions / steps / instances / actions / delegations | see architecture §7 |

### HRM
departments, teams, designations, job_grades, employees (employee_no Seq, manager_id self-FK, status, hire/confirm dates), employee_contacts, employee_addresses, emergency_contacts, employment_history (Imm), employee_documents, shifts, shift_assignments, attendance_records (UNIQUE employee+date), attendance_corrections, holidays, leave_types, leave_entitlements, leave_balances (derived from ledger below), leave_ledger (Imm: accrual/usage/adjust), leave_requests, salary_structures, salary_components, employee_salaries (effective-dated), statutory_rules (effective-dated: EPF/ETF/PAYE brackets as rows/JSON), payroll_runs, payroll_items, payslips, job_vacancies, candidates, applications, interviews, offers, kpis, review_cycles, appraisals, goals, training_records, announcements.

### CRM / master
customers (type, code Seq, credit_limit, status, deleted_at), customer_contacts, customer_addresses, customer_categories, leads, lead_sources, lead_history, pipelines, pipeline_stages, opportunities, activities (type, polymorphic entity ref, due_at), campaigns, campaign_members, support_tickets, ticket_comments, loyalty_accounts, loyalty_ledger (Imm).

### Inventory / procurement
products, product_variants, product_categories, units, unit_conversions, barcodes (UNIQUE company+code), price_lists, price_list_items, warehouses, warehouse_locations, batches, serial_numbers, stock_balances, stock_ledger (Imm), stock_reservations, stock_transfers (+lines), stock_adjustments (+lines), suppliers, supplier_contacts, purchase_requisitions (+lines), rfqs, supplier_quotations, purchase_orders (+lines, revisions), goods_received_notes (+lines), supplier_invoices (+lines), purchase_returns.

### Sales / POS
sales_quotations, sales_orders, sales_order_lines, deliveries, invoices (+lines, Imm once issued), credit_notes, payments, payment_allocations, pos_registers, pos_shifts, pos_cash_movements, pos_sales (id = client UUID, device_id, offline flag, sync_status), pos_sale_lines, pos_payments, pos_returns, receipt_templates, commissions.

### Finance
chart_of_accounts (type, parent, is_postable), fiscal_years, fiscal_periods (status), journal_entries (status, posted_at, reverses_id, source_type/source_id), journal_lines, posting_rules, bank_accounts, bank_statement_lines, bank_reconciliations, expenses, budgets (+lines).

### Projects
projects, project_members, tasks, milestones, time_entries, timesheets, project_expenses.

## 3. Integrity mechanisms to implement as DB objects (not only app code)
| Rule | Mechanism |
|---|---|
| Stock ledger, audit log, journal posted lines, loyalty/leave ledgers cannot be modified | `BEFORE UPDATE OR DELETE` trigger raising exception; `erp_app` lacks UPDATE/DELETE grant on these tables |
| Journal balanced | deferred constraint trigger on journal_entries at COMMIT when status='posted' |
| Journal line one-sided | CHECK `(debit=0) <> (credit=0)` and both >= 0 |
| No posting into closed period | trigger on journal_entries checking fiscal_periods.status |
| Tenant isolation | Prisma tenant-scope extension (app layer) + composite FKs |
| No negative stock (if setting off) | CHECK on stock_balances.qty_on_hand >= 0 conditional via trigger reading setting, or app-level atomic guarded UPDATE (decide in spike) |
| Duplicate POS sync | PK on pos_sales(id) + upsert |
| Duplicate document numbers | UNIQUE(company_id, doc_no) per document table |

## 4. Index strategy
- Every FK; every `(company_id, ...)` list filter; unique business keys.
- Trigram GIN on customer/product names and codes for search (`pg_trgm`); barcode exact-match B-tree.
- Time-range tables (audit, ledger, journal_lines, outbox): index `(company_id, created_at)`; plan monthly partitioning thresholds (e.g. >50M rows).
- Review with `EXPLAIN ANALYZE` on seeded 1M-row data in Phase 12; no index added without a query that needs it.

## 5. Transaction boundaries
| Operation | Single DB transaction includes |
|---|---|
| POS sale | sale, lines, payments, stock ledger+balances, loyalty ledger, audit, outbox event |
| GRN post | GRN, PO received qty, stock ledger+balances, audit, outbox |
| Leave approval | request status, leave ledger, attendance marks, audit |
| Payroll run approve | run status, payslips frozen, audit, outbox (journal is async) |
| Journal post | status change, period check, audit |
| Invoice issue | invoice number, status, AR open item, outbox |
Rule: external IO (email, S3, payment device) happens after commit via outbox/queue.

## 6. Retention
Financial, payroll, ledger and audit data retained indefinitely in v1 (legal minimum to be confirmed; archive by partition later). Personal data of ex-employees and leads: anonymization procedure to be designed against Sri Lanka's PDPA (verify requirements before production). Session and idempotency rows purged by schedule (30 days). Notifications 180 days.

## 7. Seeds
Idempotent seed scripts under `database/seeds`: permissions catalogue, system role templates, demo companies/branches/employees/products/customers/suppliers/transactions. Demo users get random passwords printed once at seed time; no fixed credentials committed. Statutory rule seeds are labelled DEMO and must be replaced by verified values.
