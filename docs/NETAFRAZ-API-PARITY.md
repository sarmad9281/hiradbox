# Netafraz PHP port — API parity inventory

Source of truth: `src/worker/index.ts` and `src/worker/routes/*.ts`. This inventory is for porting; do not infer business semantics from route names alone. Each route's request/response, validation, permission, transaction and side-effect contract must be read and captured by tests before implementation.

## Common contract
- API prefix `/api`; JSON envelope `{ok:true,data:...}` or `{ok:false,error:{code,message,fields?}}`.
- API responses are private/no-store. Secure headers are set globally.
- Unsafe methods validate same-origin and CSRF token; authenticated routes resolve session and load current permissions on every request.
- Preserve cookie attributes, expiry, password hashing/upgrade, audit behavior, Persian messages, validation and transaction boundaries from source.

## Route families and methods

| Family | Routes in source | Notes for parity |
|---|---|---|
| Health | `GET /health`, `/health/ready`, `/health/live` | Readiness checks DB/schema/config; liveness independent. |
| Auth | `GET /auth/setup/status`, `/auth/me`; `POST /auth/setup`, `/login`, `/logout`, `/change-password` | Setup one-time behavior, sessions, cookies, CSRF, rate limits/password policy. |
| Users | `GET /users`, `/users/:id`; `POST /users`; `PATCH /users/:id`, `POST /users/:id/revoke-sessions` | User lifecycle and session revocation. |
| Access | `GET /access/managers`, `/status`, `/summary`; `PUT /managers/:id/permissions`; `POST /primary`, `/claim` | Primary owner/claim flow and permission granularity. |
| Customers | `GET /customers`, `/:id`; `POST /customers`; `PUT /customers/:id` | Search/list, validation, ownership/permission rules. |
| Rates | board and cover each have `GET /`, `/:id`; `POST /`; `PUT /:id`; `POST /:id/version`; `DELETE /:id` | Version history and pricing calculations; transaction parity. |
| Settings | `GET /settings`; `PUT /settings` | Key validation and permission checks. |
| Quotes | `POST /quotes/preview`; `GET /quotes`, `/:id`, `/:id/customer-print`, `/:id/workshop-analysis`; `POST /quotes`; `PUT /:id`; `POST /:id/finalize`, `/:id/cancel`, `/:id/duplicate` | Highest-risk area: calculation, snapshots, numbering, lifecycle, printing, audit, atomic writes. |
| Dashboard | `GET /dashboard` | Aggregates and permission-filtered data. |
| Project progress | `GET /project-progress` | Primary-only reporting data. |
| Audit | `GET /audit` | Permission-gated and paginated history. |

## Database port requirements
- Source schema is in `migrations/0001_initial_schema.sql` through `0004_order_pricing.sql` (D1/SQLite dialect).
- Create a separate MariaDB migration set; do not alter source migrations or reuse SQLite SQL blindly.
- Preserve IDs, uniqueness, foreign-key behavior, timestamps, indexes, JSON/text semantics and decimal precision. Define explicit mapping for booleans, date/time, AUTOINCREMENT, `INSERT OR IGNORE`, and SQLite-specific queries.
- Test migration on disposable local MariaDB (or compatible container if available); production SQL is executed by the owner only after backup.

## Port order
1. Extract reusable contract and DB query inventory for auth/schema.
2. PHP front controller, response/error helpers, config outside web root, PDO connection and test harness.
3. Auth/session/CSRF and users/access; run parity tests.
4. Customers/settings/rates; then quotes and its calculations/lifecycle; dashboards/audit/project-progress.
5. MariaDB migrations and explicit data export/import tooling.
6. Build frontend artifact + API routing/rewrite; then separate secure cron release installer, tested with failure injection.

## Current blockers to production, not to local work
- Exact PHP version selected for the actual domain (phpMyAdmin's reported runtime is not proof).
- Safe test environment/staging subdomain and confirmation whether repo ZIP is publicly downloadable.
- Owner-run DB creation/import and backup; never request credentials in chat or commit them.
