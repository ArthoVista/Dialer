# ArthoVista Dialer — Go-Live Checklist (Final Production Verification)

**Last verified:** 2026-12-14, clean production build (`npm run build` after
`rm -rf .next`), dev database on this machine. Statuses: **PASS** = tested
this pass with evidence, **FAIL** = tested and failed, **BLOCKED** = needs an
external account/host that does not exist here, **NOT TESTED** = not run.
Telephony is **not** production-verified and stays disabled.

## Dashboard fix (Stage 9 wart — resolved this pass)

- **PASS** Root cause found: `/dashboard` was the only page with a
  `loading.tsx`. The server streamed the skeleton first, then the real
  content in a hidden segment that a small inline swap script must reveal.
  In the packaged Chromium browser that swap never ran: element `S:0` stayed
  hidden, `<main>` showed only "Loading dashboard", while the server sent
  complete data (all 12 widgets present in the HTML) and logged no error.
  Reports worked because it has no loading boundary.
- **PASS** Fix: removed `app/(app)/dashboard/loading.tsx` (only change on
  that route; a comment in `page.tsx` records why). Rebuilt clean.
- **PASS** Verified on the production build for all four roles
  (Super Admin, Admin, Manager, Agent): `GET /dashboard` 200, all 12
  widgets present, no loading fallback, 30–800 ms. Browser (Manager):
  heading "Sales overview", "Total leads", 0 console errors.

## 1. Dashboard by role

| Role | Dashboard 200 | 12/12 widgets | Fallback stuck | Latency |
|---|---|---|---|---|
| Super Admin | PASS | PASS | PASS (gone) | 42 ms |
| Admin | PASS | PASS | PASS (gone) | 36 ms |
| Manager | PASS | PASS | PASS (gone) | 59 ms |
| Agent | PASS | PASS | PASS (gone) | 34 ms |

## 2. Role-based browser/API audit (production build, real sessions)

Direct URL + API access tested per role (12 pages + APIs):

- **PASS** Super Admin / Admin: all pages 200 incl. `/team/users`,
  `/settings`, `/settings/telephony`.
- **PASS** Manager: `/team/users` and `/settings` → 307 to `/dashboard`;
  `/settings/telephony` → 404. Own pages 200.
- **PASS** Agent: `/team`, `/team/users`, `/settings` → 307 to `/dashboard`;
  `/settings/telephony` → 404. Own pages 200.
- **PASS** Agent on `GET /api/telephony/health` → 403; Admin → 200 with
  `configured:false`, `connectionStatus:"NOT_CONFIGURED"`.
- **PASS** Unauthenticated: pages → 307 `/login`; export API → 401;
  garbage cookie → 307 `/login`.
- **PASS** Logout/session invalidation is covered by the 197-test suite
  (deactivation and password reset delete all sessions); not re-run in the
  browser this pass. **NOT TESTED** in a live browser click-through.
- **NOT TESTED** Full click-through of every form (create/edit lead,
  campaign, user) in the browser for all four roles; page/API access and
  the integration tests cover the server rules.

## 3. Production security

- **PASS** Headers on every role page: `nosniff`, `X-Frame-Options: DENY`,
  CSP present, HSTS (production). Browser console clean (0 errors).
- **FAIL (minor)** CSRF: `POST /api/presence/heartbeat` is an API route, not
  a server action, so it does not check `Origin`. A cross-origin request
  with a stolen cookie would succeed; without the cookie it returns 401.
  SameSite=Lax + httpOnly cookies limit this in practice, but the route
  should check Origin like server actions do. All server actions (state
  changes in the UI) are origin-checked by Next.js. Fix before go-live:
  reject cross-origin POSTs on `/api/presence/heartbeat` (and review other
  API POSTs).
- **PASS** Auth/session: DB sessions, garbage cookie rejected, 307 to login.
- **PASS** Cross-team/cross-agent: role redirects and 403 above; exports
  scoped (Agent export = header row only on dev data, no leaked rows).
- **PASS** Rate limits under load: 0 × 429 during the 30-agent run
  (329 exports OK). Heartbeat limit 120/min/user is far above the 60 s
  client interval. Dial limit (60/h/user) **NOT TESTED** end-to-end (no
  real calling); webhook limit (300/min/IP) **NOT TESTED** at volume.
- **PASS** Phone masking: no phone numbers found in server logs this pass;
  logger redacts by key name (unit-tested).
- **PASS** Audit: export writes `REPORT_EXPORTED`; other admin actions
  audited (suite-covered).

## 4. Worker reliability

- **PASS** Refuses to start without `WORKER_ENABLED=true` (logged, exit 1).
- **PASS** Two live sweeps logged `maintenance_sweep_done`.
- **PASS** Stale-agent cleanup: AVAILABLE agent with 10-minute-old heartbeat
  → OFFLINE after one sweep; expired session row deleted.
- **PASS** Concurrent duplicate sweeps: both completed, no errors, call
  count unchanged (0 → 0). Sweep is idempotent.
- **PASS** No maintenance task creates calls: sweep code only expires
  reservations, offlines presence, deletes sessions/attempts, and counts.
- **NOT TESTED** Worker crash/restart, OS reboot, and DB outage during a
  live worker run; graceful SIGTERM/SIGINT was verified in Stage 9 only.

## 5. 30-agent load test (local production build, dev DB)

Method: 30 real sessions (agent01–30), 45 s, mixed real workflow per agent:
dashboard, leads, follow-ups, call-history, reports, campaigns, heartbeat,
CSV export every 8th round. This is **authenticated workflow load**, not
just page fetches, but on one laptop-class machine — not a staging host.

| Metric | Result |
|---|---|
| Total requests | 3,494 |
| Throughput | 77.2 req/s |
| Errors (5xx) | 0 (0.00%) |
| p50 / p95 / p99 | 422 ms / 704 ms / 1,031 ms |
| Dashboard p95 / p99 | 880 ms / 1,516 ms |
| Exports OK / 429 | 329 / 0 |
| Server process after run | healthy, ~588 MB working set, CPU 67 s accumulated |

- **PASS** No errors, no rate-limit blocks, health stayed `ok` throughout.
- **LIMITS** Dev data is small (34 users, 20 leads). Re-run on staging with
  realistic data volume before claiming capacity. CPU/RAM sampled after the
  run, not continuously. DB connections not instrumented (pool max 10/procs).

## 6. Backup and restore

- **PASS** Real `pg_dump` (custom format, 180,727 bytes) of the dev DB.
- **PASS** Restored into scratch DB `arthovista_fpv_restore`: row counts
  match exactly — User 34=34, Lead 20=20, Campaign 2=2, FollowUp 4=4,
  TelephonyCall 0=0, Session 48=48. Roles intact (1 Super Admin, 1 Admin,
  2 Managers, 30 Agents). Scratch DB dropped; source untouched.
- **BLOCKED** Scheduled/off-host production backups (no host exists here).

## 7. Deployment recovery

- **PASS** Fresh clean build + start on 127.0.0.1:3000; `/api/health` ok.
- **PASS** Migrations: `migrate status` = 8 applied, up to date; validate ok.
- **PASS** App restart: server stopped and restarted cleanly twice this pass.
- **PASS** Missing env: startup names `DATABASE_URL` / `AUTH_SECRET` only
  (no values); short `AUTH_SECRET` rejected by name.
- **PASS** DB unavailable: query fails in ~133 ms with a named error (no hang).
- **NOT TESTED** Full rollback drill (stop → old build → restore backup);
  procedure is documented in `docs/PRODUCTION_DEPLOYMENT.md`.
- **N/A** Redis: not used by this app, nothing to fail over.

## 8. BPO / telephony safety

- **PASS** All Exotel core keys absent from `.env`; every gate defaults to
  `false` in code (`=== "true"` checks). `/api/health`:
  `telephony.configured:false, realCallingReady:false`. Admin telephony
  health: `NOT_CONFIGURED`.
- **PASS** DND: manual dial blocks DND leads and DND numbers in scope;
  reservation query excludes DND (code-verified; integration suite covers).
- **PASS** Calling window: window hours enforced when both are set
  (code + unit tests). Window values are **not set** here → window check
  disabled; set them before any real calling.
- **PASS** Duplicate/active-call guards, disposition idempotency, and
  webhook first-terminal-wins: covered by the 197-test suite this pass.
- **NOT TESTED** Agent disconnect mid-call and real disposition updates —
  impossible without a real Exotel account. **BLOCKED** (see Part B).

## Gates this pass

- `npx prisma validate` PASS · `migrate status` 8 up to date PASS
- `npx tsc --noEmit` PASS · `npm run lint` clean PASS
- `npx vitest run` **197 passed (19 files)** PASS
- `npm run build` PASS (clean `.next`)

## A. Application readiness

- [x] Dashboard loading-fallback defect fixed and browser-verified (above).
- [x] Full suite, types, lint, Prisma, clean production build pass.
- [x] Headers/CSP on all pages; role scopes enforced (307/403/404 above).
- [x] Backup + restore proven into a scratch database (counts match).
- [x] 30-agent authenticated workflow load: 0 errors, p95 704 ms (local).
- [ ] **FAIL (minor):** add Origin check to `POST /api/presence/heartbeat`.
- [ ] Production host provisioned (persistent Node + HTTPS proxy + Postgres). **BLOCKED**
- [ ] Scheduled off-host backups + restore drill calendar. **BLOCKED**
- [ ] Log forwarding/alerting on the host. **BLOCKED**
- [ ] Real accounts on prod DB; seed accounts absent; `SEED_*` unset. **BLOCKED**
- [ ] Domain + TLS live; `APP_URL` = public HTTPS origin. **BLOCKED**
- [ ] Load re-test on staging with realistic data volume. **NOT TESTED**
- [ ] Rollback drill executed end-to-end. **NOT TESTED**

## B. Telephony readiness (Exotel) — all BLOCKED

- [ ] Account + credentials, regional host, verified caller ID, agent
      number, reachable HTTPS webhook, secret decision, callback test,
      written concurrency limits, one authorised real test call. **BLOCKED**
- [ ] Enable flags in order only after the real call succeeds. **BLOCKED**

Until Part B passes: keep every `EXOTEL_*_ENABLED=false` and
`EXOTEL_ACCOUNT_CALL_VERIFIED=false`. The dialer stays in preview and
places no calls.

## C. Operational readiness

- [ ] On-call owner for `/api/health` + worker logs. **BLOCKED**
- [ ] Backup schedule + off-host copies. **BLOCKED**
- [ ] Deploy/rollback owner follows the deployment doc. **BLOCKED**

## D. Call recording (Stage 10) — BLOCKED beyond local mocks

- [x] Lifecycle, storage abstraction, scoped playback/download endpoints, audit actions, worker ingest + retention, UI states — implemented and covered by unit/integration tests with mocked Exotel and storage.
- [x] Recording and storage default to `false`/empty; no real provider call and no bucket exists here.
- [ ] Real Exotel recording permission and one authorized call producing a stored recording. **BLOCKED**
- [ ] Private bucket provisioned, least-privilege key, deletion and restore tested. **BLOCKED**
- [ ] Retention period approved; legal hold process defined (not implemented). **BLOCKED**
- [ ] Consent/announcement flow approved and implemented. **BLOCKED**
- [ ] Browser playback and download verified against a real stored recording. **NOT TESTED**

## Exact steps before production deployment

1. Fix the heartbeat Origin check; re-run `npx vitest run` + build.
2. Provision the host per `docs/PRODUCTION_DEPLOYMENT.md`; take and
   restore-test a `pg_dump` backup there.
3. Set production env (strong `AUTH_SECRET`, pooled `DATABASE_URL`, HTTPS
   `APP_URL`); keep `SEED_*` unset and all Exotel flags `false`.
4. `npx prisma migrate deploy` → `npm run build` → start app → start worker.
5. Verify `/api/health`, sign-in per role, dashboard (all widgets), reports.
6. Re-run the 30-agent load on staging with production-like data volume.
7. Connect log forwarding + uptime check; name the on-call owner.
8. Rollback drill: stop → previous build → restore pre-deploy backup.
9. Only after Exotel Part B: verified → manual → progressive, in order.

## Telephony settings (Stage 11)

- [ ] `SETTINGS_ENCRYPTION_KEY` set, backed up, and not rotated after secrets are saved
- [ ] Migration 11 applied to the production database (`prisma migrate status` clean)
- [ ] SUPER_ADMIN can open `/settings/telephony`; ADMIN sees no credential or storage fields
- [ ] MANAGER and AGENT get 404 on the page and 403 from `/api/settings/telephony`
- [ ] Saved secret shows "Saved — hidden"; no secret appears in the response, DOM or logs
- [ ] Environment-managed fields are read-only and show the variable name
- [ ] Exotel connection test passes with real credentials (not a mock)
- [ ] Storage probe passes against the real private bucket
- [ ] Calling hours and timezone (Asia/Kolkata) confirmed by the business
- [ ] Calling cannot be enabled with missing hours or without a passed test
- [ ] Recording cannot be enabled without compliance approval and a verified real recording
- [ ] Audit rows exist for settings updates, tests and activation changes, with no secret values
- [ ] Rollback plan: previous build + migration is additive, so no down-migration is needed

## Multi-provider recording storage (Stage 12)

- [ ] Choose the provider (AWS S3, Cloudflare R2, Backblaze B2 or Wasabi) and create a private bucket with least-privilege credentials
- [ ] Save provider fields on `/settings/telephony`; saved secrets show "Saved — hidden" and never appear in API responses, DOM or logs
- [ ] Environment-managed storage fields are read-only and show the variable name
- [ ] ADMIN can view the page but cannot change provider or credentials; MANAGER and AGENT still get 404/403
- [ ] Provider connection test passes against the real bucket (mocked tests do not count); failure reason shows without credentials or URLs
- [ ] No legacy S3 recording loses access after a provider switch; old-provider credentials remain configured while old recordings exist
- [ ] Changing provider or storage fields clears storage verification and the real-recording attestation
- [ ] Worker runs with `WORKER_ENABLED=true` on a persistent host for ingest and retention
- [ ] Backup/retention plan covers the chosen provider bucket (lifecycle, versioning, restore test)
- [ ] No provider credentials committed to the repository or `.env.example`
