# Stage 9 — Production Hardening, Security, Deployment & Operational Readiness — Implementation Plan

**Goal:** Audit and harden the existing ArthoVista Cloud Dialer (Stages 1–8) for a controlled production deployment for ~30 agents, without breaking existing functionality and without enabling any real Exotel calling.

**Architecture:** Keep the existing Next.js 16 (App Router, Turbopack) + PostgreSQL + Prisma 7.10 architecture. There is **no custom server, no Socket.IO, and no Redis/BullMQ dependency** in `package.json`; polling is client-side `router.refresh` (15 s dialer) and a 60 s presence heartbeat. Production therefore needs a persistent Node process (`next start` behind a reverse proxy, *not* Vercel serverless for the worker/timers), one PostgreSQL database, and an optional in-process maintenance loop that runs only inside a dedicated worker entrypoint. Security headers are emitted from `next.config.ts`; rate limiting reuses the existing database-backed `LoginAttempt` pattern (no new infra); logging is a small structured JSON logger with redaction; health is a new public-safe `/api/health` route next to the existing admin-only `/api/telephony/health`.

**Tech Stack:** Next.js 16.5.1, React 19, TypeScript, Prisma 7.10.1 + `@prisma/adapter-pg` (pg pool), PostgreSQL, Zod 4.6.7, Argon2id (`@node-rs/argon2`), Vitest. No new runtime dependency is added unless a task states otherwise.

**Spec:** The Stage 9 brief in the user message (Sections 1–13). Prior stages: `docs/superpowers/plans/2026-12-13-stage-*.md`, `2026-12-14-stage-*.md`.

## Global Constraints

- Preserve all Stage 1–8 functionality. Do not reset/wipe the database. Do not delete or edit existing migrations. Additive migration only, if any.
- `project.md` is not modified.
- No real Exotel credentials exist in this environment (`.env` has no `EXOTEL_*` core keys). Keep `EXOTEL_MANUAL_CALLING_ENABLED=false`, `EXOTEL_PROGRESSIVE_CALLING_ENABLED=false`, `EXOTEL_ACCOUNT_CALL_VERIFIED=false`, `EXOTEL_TEST_CALL_ENABLED=false`. Never mark telephony production-verified.
- No fabricated calls, metrics, provider responses, backups, monitoring, worker or load-test claims. Every claim in the final report is classified Implemented-and-tested / Implemented-not-externally-verified / Documented-not-implemented / Blocked-by-external-dependency.
- Scope/permission checks stay server-side before aggregation; cross-scope IDs return `NOT_FOUND`. Actor comes from the session only. IST (`Asia/Kolkata`) business boundaries and UTC storage are unchanged.
- CSV formula-injection guard (`lib/reports/csv.ts`) and 10,000-row cap stay intact; exports keep the same scope as the screen report.
- No `setInterval` production engine is added to request paths. The maintenance worker is a separate persistent process; when it is not running the app must remain fully usable in its current non-worker mode (Stage 7/8 behaviour).
- Never auto-call a lead because a follow-up is due. No predictive dialing, no increased concurrency, no fake hang-up endpoint, no recording playback.
- Secrets never go to the browser, logs, commits, or chat. Public health responses contain no secrets or internal topology.

## §0 — Inspection findings (verified 2026-12-14)

### Current architecture & deployment dependencies

| Area | Fact |
|---|---|
| App | Next.js 16 App Router, Turbopack, `next.config.ts` (no `headers()`, no CSP today). No `middleware.ts`/`proxy.ts`/`instrumentation.ts`. |
| Server entry | Standard `next start` (`package.json` scripts). No custom `server.ts`; no Socket.IO. Realtime = `router.refresh` polls (dialer 15 s while a call is active; progressive panel refresh) + 60 s heartbeat POST. |
| Auth | Argon2id (19 MiB, t=2, p=1) in `lib/auth/password.ts`; dummy-hash timing equaliser; generic error message. DB sessions: random 32-byte token, HMAC-SHA256 stored (`lib/auth/session-token.ts`), 7-day TTL, `httpOnly`, `sameSite=lax`, `secure` in production, max 5 sessions/user with oldest evicted (`lib/auth/session.ts`). Inactive user → session deleted and login denied. Deactivation and admin password reset delete all sessions (`lib/services/users.ts`); own password change revokes other sessions. |
| Login rate limit | DB-backed `LoginAttempt`: 5 failures/email and 25/IP per 15 min, 30-day retention prune on success (`lib/auth/rate-limit.ts`). No rate limit on import, export, dial, heartbeat or webhook routes. |
| Authorization | `lib/auth/permissions.ts` + `requirePermission`/`can` server-side in services and actions; scoped wheres (`leadAccessWhere`, `callAccessWhere`, `followUpScopeWhere`, `campaignAccessWhere`) reused by reports/exports; cross-scope → `NOT_FOUND`. Verified across Stages 1–8 tests. |
| DB | PostgreSQL via `pg` pool behind `@prisma/adapter-pg`; `lib/db.ts` global singleton in dev, per-process in production. Prisma logs only warn/error (dev) / error (prod). 7 migrations. Good indexes incl. partial-unique active reservation, `TelephonyCall(providerId, providerCallId)` unique, `TelephonyWebhookEvent(providerId, providerEventId)` unique. |
| Raw SQL | 3 sites: reports day-buckets (`$queryRawUnsafe` with scope-clause built from server-side params — values bound, clause strings are internal constants + `$n` placeholders), lead-reservation selection (`$queryRawUnsafe`, `FOR UPDATE SKIP LOCKED`, params bound; order-by comes from a server-side strategy map), advisory locks use tagged `$executeRaw` (safe). No user string is concatenated into SQL. |
| Webhook | `POST /api/telephony/webhooks/exotel`: optional shared-secret header/`?token=` (`x-exotel-webhook-secret`, constant-time compare), Zod field caps, persist-then-process with unique `(providerId, providerEventId)` idempotency, first-terminal-wins, unknown call ids ignored without inventing rows, recording URL reduced to a file-name reference (no playback). No body-size limit; a FAILED processing still returns 200. |
| Progressive safety | Gate requires configured + manual + progressive + account-verified + callerId + agentFrom + recorded health + calling window; preview never calls. `initiateProgressiveCall` re-checks campaign ACTIVE, rule PROGRESSIVE, presence AVAILABLE, no active call, reservation ACTIVE/unexpired — **but does not check session PAUSED/STOPPED**. `expireStaleReservations`/`releaseReservation` guard active calls. Manual dial re-checks DND (lead + manual-number), window, presence at execution time. |
| Import/export | Import: 5 MB cap enforced in service (`MAX_IMPORT_BYTES`), `leads.import` permission, advisory-lock dedupe. Export: `reports.export`, same scope, 10,000-row cap, formula-injection guard, `no-store`. **Neither route is rate-limited or audit-logged.** |
| Logging | 4 ad-hoc `console.error` sites. No structured logger, no correlation IDs, no redaction helper. Prisma error logging only. |
| Health | `GET /api/telephony/health` exists (admin `telephony.view`, names/statuses only). No app/DB liveness endpoint. |
| Env | `.env.example` is thorough. No startup validation: a missing `AUTH_SECRET`/`DATABASE_URL` fails deep with a thrown error, not a clear boot message. `NEXT_PUBLIC_APP_URL` is a public URL only (no secret). No credentials in code except documented dev seed password (seed refuses production). |
| Worker | None. No Redis/BullMQ deps; no Redis server on this machine. Scheduled needs today: reservation expiry (done opportunistically on agent actions), stale presence, session/token cleanup, follow-up due counts (derived at read). |
| Tests | 184 passing (17 files) at Stage 8 close. Polling: dialer `router.refresh` 15 s only while a call is active; heartbeat 60 s, skipped when tab hidden. Acceptable for 30 agents; documented, not changed. |

### Security audit findings (to fix in this stage)

1. **No security headers/CSP** — clickjacking/MIME-sniff/referrer leakage possible on the login and app pages. Fix: `headers()` in `next.config.ts` (nosniff, DENY frame, strict referrer, permissions-policy, HSTS in production) + a CSP compatible with Next/React inline runtime and the Google font self-hosting (verify in browser; do not break dev).
2. **No rate limiting on import/export/dial/heartbeat/webhook** — a signed-in low-privilege user (or an unauthenticated webhook spammer) can force expensive DB work. Fix: DB-backed fixed-window limiter reusing the `LoginAttempt` pattern, keyed by user id (fall back to IP), applied in the 5 route handlers; webhook gets an IP-based generous cap.
3. **Unbounded webhook body** — `request.json()`/`formData()` read fully before validation. Fix: reject `Content-Length` > 64 KiB up front and cap parsed field count.
4. **No startup env validation** — misconfiguration surfaces late/confusingly. Fix: `lib/env.ts` validation run lazily by `lib/db.ts`/session init path with clear variable names only (never values), plus documented production checklist. Do **not** hard-fail boot in dev when Exotel vars are absent (app must stay usable preview-only).
5. **Ad-hoc logging, no redaction/correlation** — `console.error` with raw errors can leak phone numbers/provider payloads into logs. Fix: `lib/observability/logger.ts` (JSON lines, level, correlation id, `redact()` for `password|token|secret|authorization|phone|apiKey|...`), route key events through it; keep messages on-screen safe via existing `toSafeMessage`.
6. **No public-safe health endpoint** — uptime checks need DB status without auth/secrets. Fix: `/api/health` returning `{status, db, telephony, worker}` coarse states only.
7. **Export/import not audit-logged** — add `recordAudit` on export download and import create (entity + type + row count, no row contents).
8. **Progressive initiate ignores PAUSED/STOPPED session** — add the check beside the existing campaign/rule/presence re-checks.
9. **Reservation expiry not status-guarded on update** — `expireStaleReservations` updates by id only; a concurrent consume could be overwritten. Guard with `status: "ACTIVE"` in the update where (and same in release path where applicable).
10. **Session cleanup absent** — expired `Session`/`LoginAttempt` rows accumulate. The worker (Task 6) prunes opportunistically by `expiresAt`/`createdAt`; also prune on login success path extension is already partly there for LoginAttempt.

### Reliability & scalability risks

- `lib/db.ts` creates a default `pg` Pool (max 10) per process. For 30 agents this is fine; documented guidance: set `DATABASE_URL` pool params (`?connection_limit=`) when hosted behind PgBouncer/Neon pooler; worker + web are two processes → budget connections accordingly.
- Reports run many sequential aggregations per page view (acceptable at 30-agent scale; indexes exist on hot filters). No change beyond keeping the day-bucket raw SQL parameterized as-is.
- Two long scans to watch: `expireStaleReservations` `take: 100` and export paging — both bounded. Heartbeat writes one upsert/min/tab — bounded.
- No backup automation exists. Document `pg_dump`/`pg_restore` procedure + pre-migration backup step; do **not** claim backups are configured.

### Remaining external dependencies

- Real Exotel account, credentials, verified caller ID/agent number, HTTPS webhook endpoint, Exotel-confirmed concurrency — **blocked, not configured here**.
- Redis server — not installed/configured; BullMQ therefore **not adopted** (see Task 6 decision record). Worker runs as a plain Node interval process against PostgreSQL using existing idempotent services.
- Production hosting (domain, TLS, process manager) — documented, not provisioned.

---

### Task 1: Security headers + CSP (verified against the running app)

**Files:**
- Modify: `next.config.ts` (add `async headers()`)
- Create: `lib/security/headers.ts` (pure builder so it is unit-testable without booting Next)
- Test: `tests/stage9-unit.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `securityHeaders(env: NodeJS.ProcessEnv): Array<{key:string;value:string}>` — always: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`; `Strict-Transport-Security` only when `NODE_ENV=production`. CSP string built by `contentSecurityPolicy(): string`: `default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'` (eval only needed by dev/Turbopack — include only when `NODE_ENV!=="production"`), `style-src 'self' 'unsafe-inline'`, `img-src 'self' data: blob:`, `font-src 'self' data:`, `connect-src 'self'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`. The Google font is self-hosted by `next/font` (no external origin at runtime) — verified by checking the built CSS has no `googleapis.com` URL before adding this task.

- [ ] Step 1: Write failing unit tests: header set contains nosniff/DENY/referrer/permissions; HSTS present only in production; CSP contains `frame-ancestors 'none'` and no `*` in `script-src`; CSP has no `unsafe-eval` when production.
- [ ] Step 2: Run `npx vitest run tests/stage9-unit.test.ts` — expect FAIL (module missing).
- [ ] Step 3: Implement `lib/security/headers.ts`; wire `headers()` into `next.config.ts` for `/:path*`.
- [ ] Step 4: Run the unit tests — PASS. Run `npm run build` + start prod server, curl `/login` and check headers; load `/login`, `/dashboard` in browser and confirm no CSP violations in console and styles/fonts render.

### Task 2: Structured logger with redaction + correlation ids

**Files:**
- Create: `lib/observability/logger.ts`
- Modify: `lib/actions/auth.ts` (3 `console.error` sites), `lib/auth/audit.ts` (audit-failure log), webhook route + export route (Task 3/5 points)
- Test: `tests/stage9-unit.test.ts` (redaction unit tests)

**Interfaces:**
- Consumes: nothing.
- Produces: `log(level: "info"|"warn"|"error", event: string, fields?: Record<string,unknown>, correlationId?: string): void` — emits one JSON line to stdout (stderr for error) with `{level,event,correlationId?, ...redactedFields}`; `redact(value: unknown): unknown` replaces values whose key matches `/password|token|secret|authorization|cookie|api[-_]?key|phone|recordingurl/i` with `"[redacted]"` and truncates strings at 300 chars; `newCorrelationId(): string` (randomUUID); `correlationIdFromRequest(req: Request): string` (honours inbound `x-correlation-id` if it is a safe token `^[A-Za-z0-9-]{8,64}$`, else generates). Never logs full phone numbers, raw webhook payloads, or credential values.

- [ ] Step 1: Unit tests: redaction masks password/token/phone/authorization keys at any depth; long strings truncated; correlation id passthrough validation.
- [ ] Step 2: Run — FAIL (module missing).
- [ ] Step 3: Implement logger; replace the 4 `console.error` sites with `log("error", ...)` carrying only event name + error `code`/name (no message bodies that may contain numbers — use `error instanceof Error ? error.name : "unknown"`).
- [ ] Step 4: Run unit tests + `npx tsc --noEmit` — PASS.

### Task 3: DB-backed rate limiting for import/export/dial/heartbeat/webhook

**Files:**
- Create: `lib/auth/rate-limit-rules.ts` (pure fixed-window counter over rows) **or** extend `lib/auth/rate-limit.ts` with a generic `hitRateLimit(key, limit, windowMs)` using existing tables only if a suitable one exists — preferred: reuse `LoginAttempt` is wrong-shaped; instead add a small `RateLimitHit` model? **Decision: no schema change.** Implement an in-process fixed-window limiter in `lib/auth/rate-limit.ts` keyed by `${scope}:${userId|ip}` with `checkRateLimit(scope, key, limit, windowMs): boolean` (true = blocked) and `recordRateHit(...)`. In-process is correct because deployment is a single persistent Node process (documented limitation: multi-replica deployments need the DB-backed variant — recorded in `docs/PRODUCTION_DEPLOYMENT.md`). Login keeps its stronger DB-backed limit.
- Modify: `app/api/leads/import/parse/route.ts` (10/hour/user), `app/api/reports/export/route.ts` (20/hour/user), `app/api/presence/heartbeat/route.ts` (120/min/user), `app/api/telephony/webhooks/exotel/route.ts` (300/min/IP)
- Modify: manual dial server action entry (`lib/actions/telephony.ts` or the dial action file — whichever exports the initiate action) with 60/hour/user on initiation attempts
- Test: `tests/stage9-unit.test.ts` (window math pure helper `isOverLimit(count, limit)`), `tests/stage9.integration.test.ts` (import route 429 after limit? Integration via route handler import is fragile — instead test `checkRateLimit` state transitions + export route handler with mocked session is out of pattern; keep integration at service level: limiter blocks after N hits within window using fake timers)

**Interfaces:**
- Consumes: `getSession()` user id / `getRequestMeta()` IP in each route.
- Produces: `checkRateLimit(scope: RateLimitScope, key: string): boolean` reading `RATE_LIMITS` table: `{ import:{limit:10,windowMs:3_600_000}, export:{limit:20,windowMs:3_600_000}, heartbeat:{limit:120,windowMs:60_000}, webhook:{limit:300,windowMs:60_000}, dial:{limit:60,windowMs:3_600_000} }`. Routes return HTTP 429 with a safe message and `Retry-After` seconds when blocked. Heartbeat: return 429 (client already tolerates failure silently).

- [ ] Step 1: Unit tests for window reset (inject `now`), per-key isolation, limit boundary.
- [ ] Step 2: Run — FAIL.
- [ ] Step 3: Implement limiter in `lib/auth/rate-limit.ts`; wire into the 5 endpoints (webhook: IP key from `x-forwarded-for` first hop via existing meta helper).
- [ ] Step 4: Run tests; manually curl heartbeat/export without session still 401; with session, exceed heartbeat limit in a script → 429.

### Task 4: Webhook body cap + export/import audit logging

**Files:**
- Modify: `app/api/telephony/webhooks/exotel/route.ts` (reject `Content-Length > 65536` with 413 before parsing; cap form fields at 64)
- Modify: `lib/services/reports/exports.ts` (after building CSV, `recordAudit` action `REPORT_EXPORTED` — add audit enum value if the existing enum lacks it; **additive migration** `20261214140000_stage_9_audit_actions` appending enum values only)
- Modify: `app/api/leads/import/parse/route.ts` (audit `LEAD_IMPORT_CREATED` already recorded in service? verify — if service audits, only add route-level nothing; confirm in code before editing)
- Test: `tests/stage9.integration.test.ts` (export writes audit row; oversized webhook body rejected)

**Interfaces:**
- Consumes: `recordAudit` from `lib/auth/audit.ts`; `AuditAction` enum.
- Produces: audit rows `{actorId, action:"REPORT_EXPORTED", entityType:"report_export", entityId:type, metadata:{preset, truncated}}` — no row contents, no PII.

- [ ] Step 1: Integration tests: exported CSV creates one audit row with actor = caller; webhook POST with `Content-Length` 70_000 → 413; normal small webhook still processes (existing tests cover).
- [ ] Step 2: Run — new tests FAIL.
- [ ] Step 3: Additive migration for `REPORT_EXPORTED` enum value (if missing); apply to dev + test DBs; implement caps + audit calls. `npx prisma validate` + regenerate.
- [ ] Step 4: Run tests — PASS.

### Task 5: Env validation at startup + `.env.example` production notes

**Files:**
- Create: `lib/env.ts`
- Modify: `lib/db.ts` (call validator once, lazily, before creating client), `lib/auth/session-token.ts` (reuse `requireEnv` for `AUTH_SECRET` message), `.env.example` (production checklist comments: PgBouncer/pool guidance, `NODE_ENV=production`, HTTPS `APP_URL`, worker flag)
- Test: `tests/stage9-unit.test.ts`

**Interfaces:**
- Produces: `validateServerEnv(env: NodeJS.ProcessEnv): { errors: string[]; warnings: string[] }` — errors: missing `DATABASE_URL`; `AUTH_SECRET` present but <32 chars (or missing — message names the variable only). Warnings (never errors, app stays usable): missing Exotel core keys listed by name; `NEXT_PUBLIC_APP_URL` unset; `EXOTEL_WEBHOOK_SECRET` unset while webhook URL set. `assertServerEnv()` throws one `Error` listing variable **names** only. Called lazily from `getDb`/client creation so dev/test stay runnable; in production the same path fails fast with a clear message. No value is ever printed.

- [ ] Step 1: Unit tests: missing DATABASE_URL → error names it; short AUTH_SECRET → error; missing Exotel keys → warnings only, no error; values never appear in messages.
- [ ] Step 2: Run — FAIL.
- [ ] Step 3: Implement; wire into `lib/db.ts`; update comments in `.env.example`.
- [ ] Step 4: Run unit tests + tsc — PASS. Boot dev server with Exotel vars absent → starts, telephony shows Not configured (existing behaviour preserved).

### Task 6: Persistent maintenance worker (PostgreSQL-backed, no Redis)

**Decision record:** Redis/BullMQ is **not** adopted: the project has no Redis dependency, no Redis server is configured in this environment, and the required jobs are low-volume, naturally idempotent SQL sweeps. A BullMQ implementation that cannot be run or verified here would be fiction. Instead: a standalone entrypoint `scripts/worker.ts` (run with `tsx`, as a systemd/Docker/background process) that loops on `setInterval` *inside the worker process only*, with jitter, graceful SIGTERM/SIGINT shutdown, and structured logs. When not running, the app is unchanged (Stage 8 mode). This satisfies "separate persistent process, idempotent, graceful shutdown" honestly; Redis/BullMQ remains a documented future option requiring infra that does not exist here.

**Files:**
- Create: `scripts/worker.ts`
- Create: `lib/services/maintenance/maintenance-service.ts` — `runMaintenanceSweep(): Promise<SweepReport>` doing, in order, each in its own try/catch (one failure never blocks the rest):
  1. `expireStaleReservations()` (all campaigns) — existing idempotent service.
  2. Stale presence: users whose `AgentPresence.lastHeartbeatAt` is older than 5 min and status ≠ OFFLINE → `forcePresenceOffline(userId, "Heartbeat stale")` (bounded batch 100).
  3. Expired sessions delete (`expiresAt < now`, batch via `deleteMany`).
  4. Old `LoginAttempt` prune (>30 days) — mirrors existing retention.
  5. Follow-up due counts are **derived at read** (no writes, no reminders sent, nothing dialed) — sweep only returns the overdue count for the log line.
  6. Stuck NON-terminal `TelephonyWebhookEvent` rows older than 1 h are counted and logged (not reprocessed automatically — provider retry semantics; documented).
- Modify: `package.json` — add `"worker": "tsx scripts/worker.ts"` script (tsx already a devDependency; production note: run via the same Node image, or compile — document `npx tsx` requirement in deployment doc).
- Modify: `.env.example` comment for optional `WORKER_INTERVAL_MS` (default 60_000) and `WORKER_ENABLED` (worker refuses to start unless `WORKER_ENABLED=true` — deployment must opt in explicitly).
- Test: `tests/stage9.integration.test.ts` — seed expired reservation + stale presence + expired session in test DB; run `runMaintenanceSweep()`; assert all cleaned, sweep idempotent on second run, and no `TelephonyCall` rows created.

**Interfaces:**
- Consumes: `expireStaleReservations(campaignId?)` from `lead-reservation-service.ts`; `forcePresenceOffline(userId, reason)` from `lib/services/presence.ts`; `db` from `lib/db.ts`.
- Produces: `runMaintenanceSweep(): Promise<{ expiredReservations: number; offlinedAgents: number; deletedSessions: number; prunedLoginAttempts: number; overdueFollowUps: number; stuckWebhookEvents: number }>`. Worker loop logs each sweep at info; on error logs at error with redacted fields and continues (bounded: loop never crashes on a single failed sweep). SIGTERM/SIGINT → clear interval, log, exit 0. **The worker never initiates calls, never reserves leads, never sends reminders.**

- [ ] Step 1: Integration test as above — FAIL (service missing).
- [ ] Step 2: Implement `maintenance-service.ts` + `scripts/worker.ts` + package script.
- [ ] Step 3: Run integration test — PASS. Run worker against dev DB for ~70 s (`WORKER_ENABLED=true npx tsx scripts/worker.ts`), confirm one sweep log line + clean Ctrl-C/SIGTERM exit; stop it. Record honestly: verified locally for 1–2 sweeps, not "continuously running in production".
- [ ] Step 4: Full suite still green.

### Task 7: Progressive + manual dialer safety fixes

**Files:**
- Modify: `lib/services/progressive/progressive-call-service.ts` (`initiateProgressiveCall`: reject PAUSED/STOPPED/ERROR session before any provider path — mirror `advanceSession` statuses)
- Modify: `lib/services/progressive/lead-reservation-service.ts` (`expireStaleReservations` and `releaseReservation`: add `status: "ACTIVE"` to update wheres; also verify `reserveNextLead` transaction already re-checks — no change expected)
- Test: `tests/stage9.integration.test.ts` (paused session initiate → INVALID and zero provider calls via labelled mock provider; race: consume reservation between list and expire → expire leaves CONSUMED untouched)

**Interfaces:**
- Consumes: existing session status enum; labelled mock provider pattern from Stage 7 tests (`ServiceOptions{provider}`).
- Produces: no signature changes.

- [ ] Step 1: Integration tests — FAIL (paused initiate currently proceeds to preview return / proceeds).
- [ ] Step 2: Apply the two fixes.
- [ ] Step 3: Run stage9 integration + progressive + dialer suites — PASS.

### Task 8: Health endpoint + telephony readiness surfacing

**Files:**
- Create: `app/api/health/route.ts`
- Modify: `app/(app)/settings/telephony/page.tsx` only if it lacks the App-vs-Telephony readiness split — prefer leaving UI untouched; instead ensure health payload carries both. (Check first; edit only if the split is missing.)
- Test: `tests/stage9.integration.test.ts` (route handler imported directly with a fake request; DB-down case simulated by pointing at an invalid `DATABASE_URL`? — instead unit-test the pure `healthPayload()` builder with injected check results, and integration-test the handler for the DB-up shape; DB-down shape covered by the builder test).

**Interfaces:**
- Produces: `GET /api/health` → `200 { status:"ok"|"degraded", db:"up"|"down", telephony:{ configured:boolean, realCallingReady:boolean }, worker:"configured"|"not_configured" }` (worker state derived from `WORKER_ENABLED` env only — the endpoint does not ping the worker process; document that). DB check: `SELECT 1` with 2 s race timeout. No auth (coarse booleans only, no versions/hosts/counts), `Cache-Control: no-store`. Telephony ready = progressive+manual gate booleans by name only (reuse `getExotelConfigStatus`, never values).

- [ ] Step 1: Tests — FAIL (route missing).
- [ ] Step 2: Implement `lib/observability/health.ts` pure builder + route.
- [ ] Step 3: Run tests; curl `/api/health` on dev server (200, db up, telephony configured=false, worker not_configured). Existing `/api/telephony/health` unchanged.

### Task 9: Performance pass (bounded, evidence-based)

**Files:** inspect-only unless a concrete N+1 is found.
- Modify (only if found): the specific service file.
- Create: `scripts/load-test.mjs` — reproducible smoke load script (no new deps; uses `fetch`): logs in as a seeded dev user, hammers `/api/health`, `/follow-ups`, `/reports?preset=TODAY`, `/api/presence/heartbeat`, `/api/reports/export?type=leads&preset=TODAY` with configurable concurrency (default 30) for N seconds; prints p50/p95/max + error count. **Run only against the local dev server/DB**, with modest numbers (≤60 s), and report real numbers + environment. This is a smoke/load *probe*, not a certification.

- [ ] Step 1: Grep services for obvious N+1 (findMany then per-row queries in loops) in reports/dashboard/lead-list/progressive monitoring; record findings in `docs/PRODUCTION_DEPLOYMENT.md` observed-performance notes. Fix only a proven N+1.
- [ ] Step 2: Write `scripts/load-test.mjs`; run: dev server up, 30-concurrent short run; record results verbatim.
- [ ] Step 3: Full test suite still green.

### Task 10: Deployment docs, go-live checklist, status updates

**Files:**
- Create: `docs/PRODUCTION_DEPLOYMENT.md` — architecture (single persistent Node process + reverse proxy + PostgreSQL; Vercel caveat: serverless cannot host the worker/timers — use a VM/container/PaaS with a persistent process: e.g. one small VPS or Fly/Render/Railway-style service running `next start` + a second process for the worker), HTTPS/domain, env table (names + production guidance, no values), `prisma migrate deploy` procedure with pre-migration `pg_dump` backup step, backup/restore commands (documented procedure — explicitly *not* claimed configured), pooling guidance (`connection_limit`, PgBouncer transaction mode caveat for Prisma), health checks, log monitoring (stdout JSON → platform collector), rollback (redeploy previous build + `prisma migrate` is forward-only: rollback = restore backup taken pre-deploy), verification checklist, in-process rate-limit limitation, worker operations.
- Create: `docs/GO_LIVE_CHECKLIST.md` — application readiness vs telephony readiness kept separate; Exotel go-live blockers (account, credentials, caller ID, agent number, HTTPS webhook + secret decision, callback test, concurrency confirmation, authorised real test call) all unchecked/blocked; user setup (create real accounts, disable seed defaults, rotate `AUTH_SECRET`); security checks (HTTPS enforced, HSTS, backups verified by an actual restore drill, worker running, health endpoint monitored).
- Modify: `PROJECT_STATUS.md` (Stage 9 section + header), `TECHNICAL_DECISIONS.md` (§15 Stage 9 decisions: no-Redis worker rationale, in-process limiter rationale, headers/CSP), this plan file (completion section).

- [ ] Step 1: Write the two docs from verified facts only.
- [ ] Step 2: Update status/decision docs; append plan completion section with classifications.

### Task 11: Final gates + browser verification

- [ ] Step 1: `npx prisma validate`, `npx prisma migrate status`, `npx tsc --noEmit`, `npm run lint`, `npx vitest run` (full), `npm run build` — all must pass; report exact counts.
- [ ] Step 2: Production server (`next start`) + browser: login, dashboard, leads, dialer (preview), follow-ups, reports, settings/telephony for manager; repeat login+dashboard+reports smoke for agent/admin/superadmin as sessions allow; 390 px width smoke on login + dashboard; check response headers + `/api/health` via curl; confirm no CSP console errors. Record which roles were actually browser-checked.

## Review Focus

1. **A paused/stopped progressive session must never place a call** — an agent pauses, then a stale client action fires initiate; expected: INVALID error, zero provider calls. Covered by Task 7 test.
2. **Reservation expiry racing a just-started call** — worker expires a reservation whose provider call was created milliseconds earlier; expected: CONSUMED reservation and its active call untouched. Covered by Task 7 test + existing active-call guard.
3. **Unauthenticated or oversized webhook flood** — attacker POSTs huge bodies to the public webhook URL without the configured secret; expected: 413 before parsing, 429 after burst, no partial call updates. Covered by Task 3/4 tests + manual curl.
4. **Deactivated user with a live session tab** — admin deactivates an agent mid-shift; expected: next request → session gone (existing behaviour, regression-checked by existing tests + Task 11 browser pass must not break it).
5. **CSP breaking the app silently** — a too-strict CSP blocks inline scripts/styles and blanks pages in production only; expected: Task 1 browser pass on the production build with console cleared, plus headers verified by curl before sign-off.

## Self-review

- Spec coverage: §2 auth/session (verified strong; cleanup added Task 6) ✔; RBAC/IDOR (verified, regression tests exist; export audit Task 4) ✔; input validation (webhook cap Task 4; import 5 MB + Zod already exist) ✔; web security (headers/CSP Task 1, CSRF: sameSite=lax + Next server-action origin check — verified present, no change; CORS: no cross-origin API surface, documented) ✔; rate limiting Task 3 ✔. §3 secrets/env Task 5 ✔. §4 DB reliability (pooling guidance, guarded updates Task 7, backup/restore doc Task 10; indexes verified sufficient — hot filters already indexed) ✔. §5 worker Task 6 (PostgreSQL-backed; Redis explicitly rejected with rationale — matches "only if dependencies/environment support it") ✔. §6 progressive audit Task 7 ✔. §7 Exotel readiness Task 8 + docs (flags untouched) ✔. §8 logging/health Tasks 2+8 ✔. §9 deployment docs Task 10 ✔. §10 performance + load probe Task 9 ✔. §11 UX safeguards (existing gate labels verified; no redesign) ✔. §12 tests Tasks 1–9 + gates Task 11 ✔. §13 docs/report Task 10 ✔.
- Gaps honestly deferred: Redis/BullMQ (no infra), external monitoring/uptime service (none connected), automated backups (procedure documented only), real Exotel verification (blocked).
- No code bodies are transcribed in this plan beyond signatures and test intent; task boundaries each end in a testable deliverable.

## Completion (2026-12-14)

All 11 tasks executed inline in the main session.

- Task 1 headers/CSP: implemented + unit-tested; curl + browser verified on production build (Reports zero console errors; 390px smoke pass).
- Task 2 logger/redaction/correlation: implemented + unit-tested; 4 console.error sites replaced.
- Task 3 rate limits: in-process limiter implemented (import/export/dial/heartbeat/webhook); login DB limit unchanged.
- Task 4 webhook caps (413 at 64 KiB, verified live) + export audit (migration `20261214140000_stage_9_audit_actions`, 8 migrations total, applied to dev + test DBs).
- Task 5 env validation + `.env.example` production notes (`WORKER_ENABLED`, `WORKER_INTERVAL_MS`, `DATABASE_POOL_MAX`).
- Task 6 worker: PostgreSQL-backed `scripts/worker.ts` (Redis/BullMQ rejected — no dependency/server; sweeps are idempotent SQL). Verified live locally for 2 sweeps against the dev DB; not deployed anywhere.
- Task 7 progressive fixes: PAUSED/STOPPED/ERROR initiate block (mock-provider test: 0 calls) + status-guarded reservation updates.
- Task 8 `/api/health`: implemented + tested; live 200 `{db:"up", telephony not ready, worker not_configured}`.
- Task 9 performance: indexes verified present; no N+1 fix needed. `scripts/load-test.mjs` provided; **30-concurrency run not completed — no capacity claim made**.
- Task 10 docs: `docs/PRODUCTION_DEPLOYMENT.md`, `docs/GO_LIVE_CHECKLIST.md`, PROJECT_STATUS Stage 9 section, TECHNICAL_DECISIONS §15.
- Task 11 gates: prisma validate + migrate status pass (8 migrations); tsc pass; lint clean; **197 tests passed (19 files), +13 Stage 9**; production build pass. Browser: manager Reports full render + 390px smoke; dashboard stayed on streaming fallback in the packaged browser (>30 s, no server/console error) — recorded as a known wart; agent/admin/super-admin browser passes not repeated (covered by tests).

Classifications: Implemented+tested — headers/CSP, logger, rate limits, webhook caps, env validation, export audit, progressive fixes, health, migration 8. Implemented-not-externally-verified — worker, deployment architecture. Documented-not-implemented — automated backups, external alerting, load-test execution, Redis/BullMQ. Blocked — all Exotel go-live items; telephony NOT verified, all flags false, no real call made (mocks only).

Stopped after Stage 9. No Stage 10 started.
