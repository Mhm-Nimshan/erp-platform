# Scope (Phase 01)

Status: DRAFT for review.

## 1. In scope for v1.0
All 18 modules from the master prompt, delivered in the phase order of [roadmap.md](roadmap.md). Each module is only "done" when it meets the feature completion checklist (schema, migration, API, DTO validation, authz, UI, states, rules, audit, tests, docs, E2E verified).

## 2. Explicitly out of scope for v1.0
- Manufacturing/BOM, MRP, fixed-asset depreciation, multi-level consolidation across companies.
- Native mobile apps (responsive web only; POS is a PWA).
- Payment gateway certification, e-invoicing/government tax portal integration, bank API feeds (CSV import only).
- Biometric device drivers (an import API only).
- SMS/WhatsApp channels, machine-learning features.
- Per-tenant databases, microservices.

## 3. Module boundaries (summary)
Detailed in [module-dependencies.md](module-dependencies.md). Rule: a module owns its tables; other modules use its exported service or subscribe to its events.

## 4. Release slicing
| Release | Content | Gate |
|---|---|---|
| R0 | Core platform: auth, RBAC, companies/branches, audit, notifications, workflow, documents | Cross-tenant isolation tests pass |
| R1 | HRM + CRM | Leave→attendance integration test |
| R2 | Inventory, procurement, POS, sales | POS sale→stock integration; offline sync tests |
| R3 | Finance + payroll posting | Trial balance always balances in tests |
| R4 | Projects, analytics, hardening | Security + performance testing, restore drill |

## 5. Open business decisions (need your answers; defaults proposed)
| # | Decision | Proposed default | Why it matters |
|---|---|---|---|
| D1 | Auth: Keycloak vs built-in NestJS auth | **Built-in NestJS (Argon2id, JWT + rotating refresh in httpOnly cookie, TOTP)** with OIDC-ready abstraction | Keycloak adds a heavy service to run and operate; built-in is simpler for a first release. Keycloak is better if you need SSO/federation. |
| D2 | Tenancy model | Shared DB, `company_id` on every row | Simplest to operate; isolation must be rigorously tested. |
| D3 | PostgreSQL Row Level Security as second layer | Yes, enable RLS on tenant tables in R0 | Defense in depth against a missed filter. Costs some Prisma complexity (set session variable per transaction). |
| D4 | Inventory valuation | Weighted average; FIFO later | Affects COGS posting. |
| D5 | Tax model | Configurable tax codes (rate, inclusive/exclusive, effective dates); VAT/SSCL values entered by finance, not hardcoded | Compliance. Needs an accountant to confirm. |
| D6 | Payroll statutory rules (EPF, ETF, APIT) | Rule tables, effective-dated; seeded with **placeholder demo values clearly marked** until confirmed by a qualified person | Legal correctness. I will not assert current rates from memory. |
| D7 | Accounting basis | Accrual, perpetual inventory | Drives posting rules. |
| D8 | Languages at launch | English only; i18n framework in place | Effort. |
| D9 | Hosting target | Docker Compose on a single VM for staging/prod initially | CI/CD and backup design. |
| D10 | Card payments | Record-only (external terminal), no gateway integration in v1 | PCI scope. |
| D11 | Package manager / monorepo tool | pnpm workspaces + Turborepo | Tooling. |

## 6. Risks (initial)
| Risk | Impact | Mitigation |
|---|---|---|
| Scope is very large | Schedule | Strict release slicing; vertical slices; do not start a module before the prior gate passes |
| Tenant data leak | Critical | Prisma scoping extension + RLS + automated cross-tenant tests in CI |
| Stock/ledger drift | High | Ledger-first design, DB constraints, reconciliation job and test |
| Offline POS duplicates/conflicts | High | Client UUIDs, idempotent server upsert, conflict queue UI |
| Wrong statutory payroll/tax | High (legal) | Config-driven rules, effective dating, domain expert sign-off before production |
| Floating-point money errors | High | Decimal.js everywhere, `NUMERIC` columns, lint rule against `number` for money |
| Approval engine too generic or too rigid | Medium | Build against leave + purchase first, then generalize |
| Prisma and RLS interplay | Medium | Spike in Phase 03 before committing |
