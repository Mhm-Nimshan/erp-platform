# Security architecture (Phase 02)

Status: DRAFT design. Controls listed are **planned**, none are implemented or verified yet. Target checklist: OWASP ASVS Level 2.

## 1. Authentication (D1: built-in, OIDC-ready)
- Passwords: Argon2id (memory ≥ 19 MiB, time ≥ 2, parallelism 1 as a floor; tune on target hardware), per-user salt, optional server-side pepper from secret store. Min length 12, breached-password check, no composition theatre.
- Access token: JWT (EdDSA or RS256), 10 min, claims: `sub`, `sid` (session id), `cid` (active company), `jti`. Permissions are **not** embedded; resolved server-side from Redis-cached role data so revocation is immediate.
- Refresh token: opaque random 256-bit, 7 days sliding up to 30 days absolute, stored only as hash, rotated on every use; reuse of an old token revokes the whole family and the session.
- Cookies: `__Host-` prefix, httpOnly, Secure, SameSite=Lax; CSRF double-submit token on mutating requests. No tokens in localStorage/sessionStorage.
- MFA: TOTP (RFC 6238) with encrypted-at-rest secrets and one-time recovery codes; enforce for roles with finance/payroll/admin permissions (configurable).
- Lockout: 5 failed attempts → exponential lockout + notification; generic error messages; constant-time comparisons; per-IP and per-account rate limits.
- Password reset: single-use, 30-minute token, hashed at rest, invalidates sessions.
- Session management: list/revoke own sessions; admin can revoke; idle timeout (default 30 min web, longer for POS terminals with PIN re-lock).
- `IdentityProvider` interface allows swapping in Keycloak/OIDC later.

## 2. Authorization
- RBAC with permission keys (user-roles.md). Evaluated on the server in `PermissionsGuard`; service layer additionally enforces scope (company, branch, own-record) and segregation of duties (creator ≠ approver).
- Default deny: routes without declared permissions are rejected (CI route audit).
- Sensitive field-level rules: salary, bank details, national ID visible only with specific permissions; masked in logs and exports.
- Super Admin actions across tenants are separately audited and require MFA.

## 3. Tenant isolation
Three layers (architecture §5): session-derived context, repository scoping via a Prisma tenant-scope extension that the database cannot back up (MySQL has no row level security; see mysql-migration.md). Mandatory automated tests: for every list/get/update/delete endpoint, a user from company B gets 404/empty for company A's data (generated from the route table). Failing this suite blocks merge.

## 4. Input and output handling
- Validation allow-lists (DTO + Zod); reject unknown fields.
- SQL injection: Prisma parameterization; raw SQL only through tagged `Prisma.sql` and reviewed; lint rule against `$queryRawUnsafe`.
- XSS: React escaping; no `dangerouslySetInnerHTML` without sanitization (DOMPurify) and review; strict CSP (no inline scripts, nonce-based) via Next/nginx; receipts/PDF templates escape all fields.
- CSV/Excel export formula injection: prefix cells starting with `= + - @` with a quote.
- SSRF: outbound HTTP (webhooks, integrations) via allow-list and blocked private ranges.
- Security headers: HSTS, X-Content-Type-Options, frame-ancestors none (except POS needs none), Referrer-Policy, Permissions-Policy.
- CORS: explicit origin allow-list from env, credentials only for those origins.

## 5. File handling
Extension and MIME allow-list with magic-byte check, size caps, random storage keys, no direct bucket public access, authorization on every download, pre-signed URLs ≤ 60 s, optional ClamAV scan queue, images re-encoded where practical, `Content-Disposition: attachment` for non-images.

## 6. Data protection
TLS everywhere (HSTS) in prod; MySQL (and Redis, if used) not exposed publicly; disk/volume encryption and encrypted backups; application-level encryption (AES-256-GCM, key from secret manager, key id stored) for MFA secrets, bank account numbers, national IDs. No card numbers stored or processed (D10). Personal-data inventory and PDPA mapping to be completed before production (needs legal review).

## 7. Secrets and configuration
`.env.example` documents variables; real secrets only from environment/secret manager; startup validation (Zod) fails fast; secrets never logged; CI uses GitHub encrypted secrets; gitleaks in CI; separate secrets per environment.

## 8. Audit and monitoring
- Audit log: append-only table, DB trigger blocks UPDATE/DELETE, app role has INSERT only, optional hash chain (D12), periodic chain verification job. Captures fields listed in the master prompt.
- Security events (login failures, lockouts, permission changes, role assignments, exports, refunds, period closes, super-admin actions) alert via Sentry/log rules.
- Structured JSON logs with correlation ID; PII redaction list.

## 9. Application and supply chain
Dependency lockfile, `pnpm audit` + Dependabot/Renovate, SBOM in CI, container images from pinned digests and run as non-root, read-only filesystem where possible, Trivy scan in CI, minimal base images.

## 10. Resilience
Rate limiting, request size limits, timeouts, BullMQ retries with dead-letter, DB statement timeout, connection pool limits, circuit breaker for SMTP/integrations, health/readiness endpoints, graceful shutdown.

## 11. Backups and recovery (design targets, to be proven)
RPO ≤ 15 min (WAL archiving), RTO ≤ 4 h, nightly full backup encrypted offsite, object-store versioning, quarterly restore drills with recorded results. Not claimed until a drill succeeds.

## 12. Threat model (initial, STRIDE highlights)
| Threat | Example | Control |
|---|---|---|
| Spoofing | Stolen refresh token | Rotation + reuse detection, httpOnly cookies |
| Tampering | Edit posted journal / ledger | Triggers, no UPDATE grants, reversal-only |
| Repudiation | Approver denies approval | Immutable audit with actor, IP, correlation |
| Info disclosure | Cross-tenant read; salary leak | Tenant-scope extension + field permissions + 404 on foreign IDs |
| DoS | Report/export flood | Rate limits, queued exports, timeouts |
| Elevation | Self-approval, role escalation | Segregation of duties, role-management permission audited, no self-role-edit |
| POS fraud | Duplicate or altered offline sale | Client UUID idempotency, device registration, server-side price/tax recalculation, discount/refund permissions |

## 13. Incident response (outline)
Detect (alerts) → contain (revoke sessions/keys, disable tenant) → eradicate → recover (backup/restore) → post-mortem; runbook to be written in Phase 12 with contacts and notification duties.

## 14. Verification plan
Unit tests for guards and scope logic; integration tests for tenancy, RBAC and idempotency; ZAP baseline scan in CI against staging; manual ASVS L2 review before production; independent penetration test recommended before go-live.

## 15. Implementation notes (Phase 04, slice 4.1)
- **Audit writes must not use RETURNING.** `INSERT ... RETURNING` (Prisma `create`) requires the new row to satisfy the SELECT policy. Platform-level audit rows (`company_id IS NULL`, e.g. failed logins) are deliberately unreadable by tenants, so the audit writer uses `createMany` (no RETURNING). Verified in `apps/api/test/core-security.e2e-spec.ts`.
- **Audit immutability (MySQL build)**: triggers block UPDATE and DELETE for every user, and the tenant-scope extension limits reads to the active tenant. MySQL has no TRUNCATE trigger and no per-role REVOKE on a single statement for the owner, so the application user should not hold DROP/ALTER where the host allows it (cPanel usually does not let you split this), and rows removed by a foreign-key cascade do not fire triggers either. (The owner can still disable the trigger with DDL; protecting that requires restricting who holds the owner credential and monitoring DDL, which is an operational control.)
- **Default-deny**: `PermissionsGuard` rejects any route without `@Public()` or `@RequirePermissions()`; `test/route-audit.e2e-spec.ts` fails CI if a real route lacks a declaration.
- Identity tables (`users`, `user_sessions`, `permissions`, `role_permissions`, `user_role_assignments`) are intentionally not tenant-scoped: they are read by the auth layer before a tenant is known and are always filtered by `user_id`. Only the auth/rbac services may touch them (enforced by module boundaries, to be checked by dependency-cruiser in CI).
