# Module: Finance & Accounting

Status: **implemented** (`apps/api/src/modules/finance`; unit tests `finance.logic.spec.ts`, e2e suite `test/finance.e2e-spec.ts`).
Not yet built: automatic year-end closing journal generator, multi-currency FX revaluation, automated bank-feed sync (CSV/JSON statement import is built), UI.

## Purpose
Double-entry general ledger, hierarchical Chart of Accounts, fiscal calendar with period close/reopen locks, draft/posted/reversed journal entries, versioned event-driven posting rules with failure capture and retry, effective-dated configurable tax codes, encrypted bank accounts with statement import and reconciliation, AR/AP subledger documents with payments and race-proof allocations, and live financial statements (Trial Balance, General Ledger, Profit & Loss, Balance Sheet, Cash Flow, AR/AP Ageing).

## Permissions
| Permission | Allows |
|---|---|
| `accounting.reports.view` | View Chart of Accounts, categories, fiscal years/periods, journals, posting rules/failures, tax codes, subledger docs, payments, allocations, tax calculations, and all financial statements |
| `accounting.accounts.manage` | Create and update GL account categories and Chart of Accounts entries |
| `accounting.config.manage` | Create fiscal years, create/activate/deactivate posting rule versions, and create/update effective-dated tax codes |
| `accounting.periods.close` | Close and reopen fiscal periods |
| `accounting.journals.create` | Create, edit, and delete draft journal entries; attach documents to journal vouchers |
| `accounting.journals.post` | Post balanced draft journal entries and retry failed automated postings |
| `accounting.journals.reverse` | Reverse posted journal entries |
| `accounting.invoices.manage` | Issue and void AR/AP subledger documents (invoices, bills, credit notes, debit notes) |
| `accounting.payments.manage` | Record and void receipts/payment vouchers, and allocate payments or notes to open documents |
| `accounting.bank.manage` | Create/update bank accounts (including explicit clear-number reveal), import/match/unmatch bank statement lines, start/complete bank reconciliations, and attach reconciliation documents |

`Finance Manager` holds every `accounting.*` permission; `Accountant` holds operational permissions (`accounts.manage`, `journals.create`, `journals.post`, `invoices.manage`, `payments.manage`, `bank.manage`, `reports.view`) and excludes period close, journal reversal, and tax/posting configuration.

## Model
- `gl_account_categories`: company-scoped account groupings with optional `cash_flow_section` (`operating | investing | financing`).
- `gl_accounts`: hierarchical Chart of Accounts (`asset | liability | equity | revenue | expense`), `normal_balance` (`debit | credit`), `is_postable` (headers cannot be posted to), `is_cash` (restricted to postable asset accounts), optimistic-lock `version`.
- `fiscal_years` and `fiscal_periods`: non-overlapping date ranges enforced in both service logic and PostgreSQL GiST exclusion constraints (`fiscal_years_no_overlap`, `fiscal_periods_no_overlap`). Periods carry `status` (`open | closed`) and `version`; deletion is revoked from `erp_app`.
- `journal_entries` and `journal_lines`: double-entry ledger. Drafts carry no `entry_no` (discarded drafts never burn sequence numbers). On posting, `entry_no` (`JV-YYYY-00001`) is allocated atomically, lines become immutable, and a deferred constraint trigger (`journal_entries_balanced`) guarantees `SUM(debit) = SUM(credit) > 0` and at least two lines at commit time. Every line is strictly one-sided (`journal_lines_one_sided`). Corrections are opposing reversal entries linked via `reverses_id` / `reversed_by_id`.
- `posting_rules` and `posting_failures`: versioned, immutable rule mappings per `(company_id, event_type)` with at most one active version (`posting_rules_one_active`). Failing or unmapped integration events are durably stored in `posting_failures` for resolution and retry.
- `fin_tax_codes`: pure configuration — zero tax rates are seeded or hardcoded. Effective-dated ranges `[effective_from, effective_to]` per `(company_id, code)` cannot overlap (`fin_tax_codes_no_overlap`), storing percentage rates in `NUMERIC(9,6)`.
- `fin_bank_accounts`, `fin_statement_lines`, `fin_reconciliations`: bank accounts link 1:1 to an `is_cash` GL account; account numbers are AES-256-GCM encrypted (`CryptoService`) with an HMAC blind index for uniqueness and last-4 masking by default. Statement lines deduplicate on `(bank_account_id, line_hash)`. Completed reconciliations and their covered statement lines are frozen by DB triggers (`fin_reconciliations_guard`, `fin_statement_lines_guard`).
- `fin_subledger_docs`, `fin_payments`, `fin_allocations`: AR (`invoice | credit_note`) and AP (`bill | debit_note`) open-item subledger backed by posted journals. `fin_allocations` is append-only (trigger + revoked grants) and links either a payment or a credit/debit note to an open invoice/bill.

## Business rules
- **Double-entry integrity**: every posted journal must have at least 2 one-sided non-negative lines on active postable accounts, with `SUM(debit) === SUM(credit)` checked in `Prisma.Decimal` and enforced by PostgreSQL deferred constraint trigger.
- **Immutability & reversals**: posted journals and their lines cannot be updated or deleted (`journal_entries_guard`, `journal_lines_guard`). Only `posted -> reversed` (updating `status` and `reversed_by_id`) is allowed, locked `FOR UPDATE` to prevent double reversal.
- **Period close concurrency**: closing/reopening a period locks the `fiscal_periods` row `FOR UPDATE`, while `journal_entries_guard` takes `FOR SHARE` on posting — serializing concurrent postings against a period close.
- **Chart of Accounts integrity**: cycle detection prevents ancestor loops; child accounts match their parent's type; accounts with existing journal lines cannot be converted to non-postable headers; accounts linked to bank accounts cannot unset `is_cash`.
- **Event-driven posting engine**: outbox consumers run inside a savepoint (`SAVEPOINT fin_posting_attempt`) so missing rules, closed periods, or invalid payloads roll back the partial journal and persist a `PostingFailure` without dead-lettering the outbox queue. Retrying resolves the failure atomically once the rule or period is fixed. Non-reversal source journals are idempotent per `(company_id, source_type, source_id)`.
- **Tax calculation (`finance.logic.ts`)**: uses `Prisma.Decimal` with configured `NUMERIC(9,6)` rates. Inclusive tax computes `net = round(gross / (1 + rate/100))` and `tax = gross - net` so `net + tax === gross` with zero rounding drift.
- **Race-safe allocations**: `SubledgerService.allocateInTx` locks source and target rows `FOR UPDATE` (in deterministic UUID order for note-to-doc allocations to avoid deadlocks), preventing concurrent over-allocation and updating document statuses (`open -> partial -> settled`) in the same transaction.
- **Financial statements**: aggregate posted and reversed entries (`status IN ('posted', 'reversed')`) so closed historical periods never drift when an entry is reversed in a later period. Trial Balance verifies `totalDebit === totalCredit`; Balance Sheet includes current earnings (`revenue - expense`) and verifies `Assets === Liabilities + Equity + CurrentEarnings`; Cash Flow classifies cash movements via `is_cash` and `gl_account_categories.cash_flow_section` and reconciles `openingCash + operating + investing + financing === closingCash`.

## Exported API for other modules
`FinanceModule` exports:
- `JournalsService`: `postDirect(tx, input)` and `reverseInTx(tx, companyId, originalId, opts)` — post or reverse balanced journals inside the caller's tenant transaction.
- `PostingService`: `postFromEvent(tx, companyId, event, actorUserId?)` — evaluate active posting rules in-tx.
- `AccountsService`: `assertPostableAccountInTx`, `findByCodeInTx`.
- `SubledgerService`: `allocateInTx`, `createDoc`, `createPayment`.
- `TaxBankService`: `resolveTaxCodeInTx`.

## Endpoints (`/api/v1/finance`)
- Account categories & CoA: `GET/POST account-categories`, `PATCH account-categories/:id`, `GET/POST accounts`, `GET accounts/tree`, `GET/PATCH accounts/:id`.
- Fiscal calendar: `GET/POST fiscal-years`, `GET fiscal-years/:id`, `GET fiscal-periods`, `POST fiscal-periods/:id/close`, `POST fiscal-periods/:id/reopen`.
- Journals: `GET/POST journals`, `GET/PATCH/DELETE journals/:id`, `POST journals/:id/post`, `POST journals/:id/reverse`.
- Posting engine: `GET/POST posting-rules`, `GET posting-rules/:id`, `POST posting-rules/:id/activate`, `POST posting-rules/:id/deactivate`, `GET posting-failures`, `GET posting-failures/:id`, `POST posting-failures/:id/retry`.
- Tax codes: `GET/POST tax-codes`, `POST tax-codes/calculate`, `GET/PATCH tax-codes/:id`.
- Banking: `GET/POST bank-accounts`, `GET/PATCH bank-accounts/:id`, `GET bank-accounts/:id/statement-lines`, `POST bank-accounts/:id/statement-lines/import`, `POST bank-accounts/:id/statement-lines/:lineId/match`, `POST bank-accounts/:id/statement-lines/:lineId/unmatch`, `GET/POST bank-accounts/:id/reconciliations`, `GET reconciliations/:id`, `POST reconciliations/:id/complete`.
- Subledger & payments: `GET/POST subledger-docs`, `GET subledger-docs/:id`, `POST subledger-docs/:id/void`, `GET/POST payments`, `GET payments/:id`, `POST payments/:id/void`, `GET/POST allocations`.
- Financial statements: `GET reports/trial-balance`, `GET reports/general-ledger`, `GET reports/profit-and-loss`, `GET reports/balance-sheet`, `GET reports/cash-flow`, `GET reports/ageing`.

## Tables
`gl_account_categories`, `gl_accounts`, `fiscal_years`, `fiscal_periods`, `journal_entries`, `journal_lines`, `posting_rules`, `posting_failures`, `fin_bank_accounts`, `fin_tax_codes`, `fin_subledger_docs`, `fin_payments`, `fin_allocations`, `fin_reconciliations`, `fin_statement_lines` (all tenant-isolated with forced RLS; migration `00000000000014_finance`).
Sequence keys: `journal` (`JV-`), `invoice` (`INV-`), `credit_note` (`CN-`), `payment_receipt` (`RCT-`), `payment_voucher` (`PV-`).
Document owner policies registered: `journal_entry`, `bank_reconciliation`.

## Events (outbox)
- Published: `journal.posted`, `journal.reversed`, `fin.subledger_doc.issued`, `fin.payment.posted`.
- Consumed (`finance.post.<eventType>`): `payroll.approved`, `invoice.issued`, `payment.received`, `pos.sale.completed`, `grn.posted`, `supplier_invoice.approved`.

## Error codes
`DUPLICATE_CODE` (409), `INVALID_CASH_ACCOUNT`, `CATEGORY_NOT_FOUND`, `PARENT_NOT_FOUND`, `PARENT_TYPE_MISMATCH`, `ACCOUNT_CYCLE`, `ACCOUNT_IN_USE`, `BANK_ACCOUNT_LINKED`, `ACCOUNT_NOT_FOUND`, `ACCOUNT_INACTIVE`, `ACCOUNT_NOT_POSTABLE`, `ACCOUNT_NOT_CASH`, `PERIOD_OUTSIDE_YEAR`, `DUPLICATE_PERIOD_NUMBER`, `FISCAL_PERIOD_OVERLAP` (409), `DUPLICATE_FISCAL_YEAR` (409), `FISCAL_YEAR_OVERLAP` (409), `PERIOD_ALREADY_CLOSED` (409), `PERIOD_ALREADY_OPEN` (409), `PERIOD_NOT_FOUND`, `PERIOD_CLOSED`, `INVALID_JOURNAL_LINE`, `JOURNAL_IMMUTABLE` (409), `JOURNAL_ALREADY_POSTED` (409), `JOURNAL_UNBALANCED`, `INVALID_SOURCE`, `ALREADY_REVERSED` (409), `INVALID_STATE`, `INVALID_POSTING_RULE`, `NO_POSTING_RULE`, `INVALID_EVENT_DATE`, `MISSING_EVENT_AMOUNT`, `INVALID_EVENT_AMOUNT`, `FAILURE_ALREADY_RESOLVED` (409), `INVALID_TAX_RATE`, `TAX_CODE_OVERLAP` (409), `TAX_CODE_NOT_FOUND`, `TAX_ACCOUNT_NOT_CONFIGURED`, `BANK_GL_ALREADY_LINKED` (409), `DUPLICATE_BANK_ACCOUNT` (409), `RECONCILIATION_COMPLETED` (409), `JOURNAL_LINE_NOT_FOUND`, `ACCOUNT_MISMATCH`, `JOURNAL_NOT_POSTED`, `JOURNAL_LINE_ALREADY_MATCHED` (409), `AMOUNT_MISMATCH`, `DRAFT_RECONCILIATION_EXISTS` (409), `UNMATCHED_STATEMENT_LINES`, `RECONCILIATION_UNBALANCED`, `INVALID_DOC_KIND`, `DUPLICATE_DOC_NO` (409), `ALREADY_VOID` (409), `DOC_HAS_ALLOCATIONS`, `PAYMENT_HAS_ALLOCATIONS`, `INVALID_ALLOCATION_SOURCE`, `PAYMENT_VOID`, `DOC_VOID`, `LEDGER_MISMATCH`, `PARTY_MISMATCH`, `OVER_ALLOCATION`, `VERSION_MISMATCH` (409).

## Known limits
- Single functional currency per company for GL postings; foreign-currency journal translation and period-end FX revaluation are not implemented yet.
- Year-end closing entries (sweeping P&L accounts into Retained Earnings) are posted manually via journal entries; an automated year-end close wizard is not built yet.
- Cash Flow Statement uses the direct method based on posted cash-touching journal entries; compound entries mixing multiple cash flow sections with non-proportional splits fall back to the dominant section.
- Allocations are append-only (`fin_allocations`); once a payment or note is allocated to a document, neither can be voided (corrections are posted via reversing credit/debit notes or adjustment journals).
- Branch-level P&L / Balance Sheet filtering is stored on `journal_lines.branch_id` and `department_id` but report endpoints currently aggregate at the company level.

## Acceptance
Verified by unit tests (`finance.logic.spec.ts`) and e2e suite (`test/finance.e2e-spec.ts`):
- CoA hierarchy, type matching, cash-account constraints, cycle prevention, optimistic locking, pagination/sort allow-list.
- Fiscal year creation (12 auto-generated monthly periods), overlap prevention, period close blocking postings at both service and PostgreSQL trigger layers, and reopen flow.
- Journal drafts, header-account rejection, unbalanced posting rejection, sequence allocation on post, posted immutability at both API and DB trigger layers, reversal, and double-reversal refusal.
- Versioned posting rules, outbox event consumption, `PostingFailure` capture on missing rules, and atomic retry resolution.
- Effective-dated configurable tax codes with non-overlap enforcement and exact inclusive/exclusive Decimal calculations.
- Encrypted bank accounts (masked by default, explicit reveal), idempotent statement import, journal line matching, and reconciliation completion freezing covered lines.
- AR/AP subledger documents with tax, payments, concurrent over-allocation race prevention under row locks, settled-status transitions, and AR/AP ageing buckets.
- Trial Balance (`totalDebit === totalCredit`), General Ledger running balance, P&L, Balance Sheet (`Assets === Liabilities + Equity + CurrentEarnings`), Cash Flow reconciliation, cross-company tenant isolation, and per-company audit hash chain integrity.
