# API standards (Phase 02)

Status: DRAFT.

## 1. Basics
- Base path `/api/v1`. Breaking changes → `/api/v2`; additive changes stay in v1. JSON only (`application/json`), UTF-8, ISO-8601 UTC timestamps, UUID ids, **money and quantities as decimal strings** (`"1250.0000"`), never JSON numbers.
- Resource nouns, plural, kebab-case: `/employees`, `/leave-requests`, `/purchase-orders`. Actions that are not CRUD: `POST /resource/:id/<verb>` (`approve`, `reject`, `post`, `reverse`, `cancel`).
- Company/branch context: the active company is chosen at login/switch (`POST /auth/switch-company`) and stored in the session. Clients never send company IDs to select tenant scope; a branch filter, when allowed, is a query param validated against the user's assignments.

## 2. Methods and status codes
| Operation | Method | Success |
|---|---|---|
| List | GET `/x` | 200 |
| Get | GET `/x/:id` | 200 |
| Create | POST `/x` | 201 + `Location` |
| Partial update | PATCH `/x/:id` (body includes `version`) | 200 |
| Delete / deactivate | DELETE `/x/:id` | 204 (soft or forbidden for ledgers) |
| Action | POST `/x/:id/verb` | 200 |
| Async job | POST → 202 with job id; GET `/jobs/:id` | 202 |
Errors: 400 validation, 401 unauthenticated, 403 forbidden, 404 not found (also for other-tenant resources, to avoid leaking existence), 409 conflict/version mismatch/duplicate, 412 optimistic lock if If-Match used, 422 business-rule violation, 429 rate limit, 500 unexpected.

## 3. Response envelope
Success:
```json
{ "success": true, "message": "Employee created successfully", "data": { }, "meta": null }
```
List:
```json
{ "success": true, "message": "OK", "data": [ ], "meta": { "page": 1, "pageSize": 25, "total": 342, "totalPages": 14, "sort": "-createdAt" } }
```
Error:
```json
{ "success": false, "message": "Validation failed", "error": { "code": "VALIDATION_ERROR", "details": [ { "field": "email", "message": "must be a valid email" } ], "correlationId": "…" } }
```
Stable machine codes (`VALIDATION_ERROR`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `VERSION_MISMATCH`, `BUSINESS_RULE`, `PERIOD_CLOSED`, `INSUFFICIENT_STOCK`, `RATE_LIMITED`, `IDEMPOTENCY_REPLAY_MISMATCH`, …). Never expose stack traces, SQL, or internal IDs of other tenants. `X-Correlation-Id` returned on every response.

## 4. Pagination, sorting, filtering, search
- Offset pagination by default: `?page=1&pageSize=25` (max 100). Large append-only lists (audit, ledger, notifications) use cursor pagination: `?cursor=…&limit=50`.
- Sort: `?sort=-createdAt,name` (allow-listed fields per endpoint).
- Filters: `?filter[status]=active&filter[departmentId]=…&filter[createdAt][gte]=2026-01-01`. Unknown filter keys → 400.
- Search: `?q=text` (per-endpoint allow-listed columns; trigram search).
- Never return unbounded lists; every list endpoint paginates.

## 5. Validation and DTOs
- Global `ValidationPipe`: `whitelist`, `forbidNonWhitelisted`, `transform`. Separate Create/Update/Response DTOs; response DTOs are explicit classes mapped from entities (no Prisma models over the wire; sensitive fields such as password hashes, MFA secrets, salary for unauthorized viewers are never mapped).
- Field-level rules mirror the frontend Zod schemas.

## 6. Authentication and authorization
- Browser clients: httpOnly cookies + CSRF header on mutations. Non-browser clients (integrations, biometric import, POS agent): API keys scoped to company and permissions, hashed at rest, rotatable, audited.
- Every endpoint declares `@RequirePermissions(...)`; endpoints without it fail the CI route-audit test. Public endpoints must be listed in an allow-list (login, health, refresh).
- Row-level checks (own record, assigned branch) are in services, not controllers.

## 7. Idempotency
Mutating endpoints with money/stock/side effects accept `Idempotency-Key` (UUID). Server stores key + request hash + response for 24h per company/route: same key+same body → replay the stored response; same key+different body → 422 `IDEMPOTENCY_REPLAY_MISMATCH`. Required (400 if missing) for: POS sale/sync, payments, refunds, payroll run, journal post, GRN post, invoice issue.

## 8. Concurrency
`version` in PATCH body for documents; mismatch → 409 `VERSION_MISMATCH`. Actions are state-machine guarded; repeating an already-applied action returns 409 with the current state.

## 9. Rate limiting
Global 300 req/min/IP+user (Redis); auth endpoints 10/min/IP and per account; exports and report generation 10/min/user. 429 with `Retry-After`.

## 10. Files and exports
Uploads: `POST /documents` multipart, allow-listed MIME/extension, size limit, checksum. Downloads: `GET /documents/:id/download` authorizes then redirects to a 60s pre-signed URL. Exports: `POST /reports/:key/export {format}` → 202 job → file via download endpoint; formats csv/xlsx/pdf; export is permission `reports.export` and audited.

## 11. Documentation and testing
- Swagger at `/api/docs` (disabled or auth-protected in production); all DTOs annotated; OpenAPI JSON committed to `docs/api/openapi.json` in CI and diffed to detect breaking changes.
- Each endpoint has: unit tests for the service, supertest integration tests (happy path, validation, 401/403, cross-tenant 404, idempotency where relevant).

## 12. Representative endpoints
```
POST /auth/login | /auth/refresh | /auth/logout | /auth/mfa/verify | /auth/switch-company
GET/POST /employees   GET/PATCH/DELETE /employees/:id   POST /employees/:id/approve   GET /employees/:id/attendance
POST /leave-requests  POST /leave-requests/:id/approve|reject|cancel   GET /leave-balances
POST /payroll-runs    POST /payroll-runs/:id/calculate|approve|post
POST /leads/:id/convert
POST /purchase-requisitions/:id/submit   POST /goods-received-notes/:id/post
POST /pos/shifts/open|close   POST /pos/sales   POST /pos/sync   POST /pos/sales/:id/refund
POST /journal-entries/:id/post|reverse   GET /reports/trial-balance
```
