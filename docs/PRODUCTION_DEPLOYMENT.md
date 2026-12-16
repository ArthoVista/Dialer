# ArthoVista Dialer — Production Deployment

## What this document is

The deployment and operations guide for the ArthoVista Cloud Dialer on the
Stage 9 codebase. It describes a realistic, simple architecture for a
~30-agent operation. Nothing here claims an external service is running:
where a capability needs infrastructure that is not connected in this
repository, the document says so plainly.

## Architecture

```
                ┌─────────────── one small host (VM or container) ───────────────┐
  Agents ─────► │  Reverse proxy (Caddy/nginx/Traefik) — HTTPS termination     │
  (browser)     │        │                                                        │
                │        ▼                                                        │
                │  Next.js app: `npm run start` (persistent Node process)       │
                │        │                                                        │
                │        ▼                                                        │
                │  Worker (optional, same host): `npm run worker`               │
                │  (maintenance sweeps only — no calls, no reminders)           │
                └────────│──────────────────────────────────┬───────────────────┘
                         ▼                                  ▼
                   PostgreSQL                        Exotel (HTTPS outbound +
                                                      inbound status callbacks)
```

Why a persistent process: the app is a standard Next.js Node server;
presence heartbeats, session checks and the maintenance worker assume a
long-running process. **Do not deploy the worker (or rely on timers) on
Vercel serverless functions.** A single small VM or a container platform
that runs persistent processes (for example one VPS, or a Render/Fly/
Railway-style service with a background worker process) is sufficient for
30 agents. Kubernetes is unnecessary.

- **App process:** `npm run build && npm run start` behind the proxy.
  One process is enough at this scale; the in-process rate limiter assumes
  exactly one HTTP process (see Limitations).
- **Worker process (optional but recommended):** `npm run worker` with
  `WORKER_ENABLED=true`. It runs idempotent maintenance sweeps against
  PostgreSQL (reservation expiry, stale-presence offline, expired-session
  and old login-attempt pruning). Without it, the app still works — those
  cleanups then happen opportunistically on user actions, as in Stage 8.
- **PostgreSQL:** one database. Budget connections as
  `(app processes + worker) × DATABASE_POOL_MAX` (default 10). For hosted
  Postgres with pooling (Neon/Supabase/RDS Proxy), use the provider's
  pooled URL in `DATABASE_URL` and keep `DIRECT_URL` for migrations.
  PgBouncer must be in transaction mode for Prisma; session mode also
  works but holds connections longer.
- **Redis/BullMQ:** intentionally **not** used. The project has no Redis
  dependency and no Redis server is configured. The needed jobs are
  low-volume idempotent SQL sweeps, so a queue would add infrastructure
  without benefit. Revisit only if real scheduled sending (reminders,
  retries) is ever required.

## Environment variables (production)

| Variable | Required | Notes |
|---|---|---|
| `NODE_ENV=production` | yes | Enables secure cookies, HSTS, stricter Prisma logs. |
| `DATABASE_URL` | yes | Postgres URL. Use a pooled URL on hosted providers. |
| `DIRECT_URL` | hosted only | Non-pooled URL for `prisma migrate deploy`. |
| `AUTH_SECRET` | yes | ≥32 chars. Generate: `openssl rand -base64 48`. Rotating it signs out every user. |
| `APP_URL` | yes | Public HTTPS base, e.g. `https://dialer.example.com`. |
| `NEXT_PUBLIC_APP_URL` | no | Same public URL; used only as a callback fallback. Never put secrets here. |
| `DATABASE_POOL_MAX` | no | Max pg connections per process (default 10). |
| `WORKER_ENABLED` | worker only | Must be `true` or the worker refuses to start. |
| `WORKER_INTERVAL_MS` | no | Sweep interval, min 5000, default 60000. |
| `EXOTEL_*` | telephony only | Server-side only. Keep all `*_ENABLED=false` and `EXOTEL_ACCOUNT_CALL_VERIFIED=false` until the Exotel go-live checklist passes. Leave core keys empty until an account exists. |
| `SEED_PASSWORD` / `SEED_RESET_PASSWORDS` / `TEST_DATABASE_URL` | no | Dev/test only. Never set in production. The seed refuses to run with `NODE_ENV=production`. |
| `EXOTEL_RECORDING_ENABLED` | no | Keep `false` until a real recording and compliance approval exist. |
| `RECORDING_STORAGE_PROVIDER` | no | `s3`, `r2`, `backblaze` or `wasabi`; empty = `NOT_CONFIGURED`. |
| `RECORDING_S3_*` | no | AWS S3 bucket, region, endpoint, key id, secret, path style. Server-side only. |
| `RECORDING_R2_*` | no | R2 account ID, bucket, access key, secret, optional endpoint. Region is `auto`. |
| `RECORDING_B2_*` | no | B2 region, bucket, key ID, application key, optional endpoint. |
| `RECORDING_WASABI_*` | no | Wasabi region, bucket, access key, secret, optional endpoint. |
| `RECORDING_ALLOW_CUSTOM_STORAGE_ENDPOINT` | no | `true` only for a deliberate custom HTTPS public endpoint; default `false`. |
| `RECORDING_RETENTION_DAYS` | no | Default 90; requires organizational approval. |
| `RECORDING_SIGNED_URL_TTL_SECONDS` | no | Default 300. Keep short. |

## Call recording storage (Stage 10)

Recording is off by default. `docs/CALL_RECORDING.md` is the full operator
guide. In production:

1. Create a **private** bucket (no public read, no public list) and an
   S3 key limited to that prefix/bucket. Do not reuse lead-export storage.
2. Set the recording env values. Keep `EXOTEL_RECORDING_ENABLED=false` until
   the Exotel account permits recording and an authorized test call has
   produced a recording that the worker stored.
3. The worker (with `WORKER_ENABLED=true`) performs ingest and retention.
   Without the worker, pending recordings stay `PENDING` and expiry never
   runs. Do not run two workers against a shared bucket without accepting
   duplicate ingest attempts; the `storageKey` unique constraint prevents
   duplicate rows but not duplicate PUTs.
4. Back up bucket lifecycle/policy separately from database backups; the
   database holds metadata only, not audio.
5. To disable immediately: set `EXOTEL_RECORDING_ENABLED=false`, restart the
   app, and stop the worker if cleanup must also stop. Existing `AVAILABLE`
   recordings remain playable to authorized users unless deleted.


### Multi-provider storage (Stage 12)

- One of `s3`, `r2`, `backblaze` or `wasabi` is active for new recordings.
  Configure provider credentials in the environment or on
  `/settings/telephony`; environment values lock the field.
- Keep old-provider credentials in place while existing recordings remain on
  that provider. Playback and retention resolve the provider stored on each
  recording row. Do not delete old-provider settings immediately after a
  switch.
- Provider switching never migrates audio and never rewrites recording
  metadata. Plan a manual re-export or let retention expire old recordings
  before removing old credentials.
- Endpoints are validated as HTTPS public hosts. Do not set
  `RECORDING_ALLOW_CUSTOM_STORAGE_ENDPOINT=true` unless you deliberately use
  a private S3-compatible endpoint with TLS.
- The worker runs ingest and retention, so run it with `WORKER_ENABLED=true`
  on a persistent host. It reads saved storage settings through the 10-second
  settings cache.

Startup validation (`lib/env.ts`, invoked on first DB use) fails fast with
variable **names only** if `DATABASE_URL` or a valid `AUTH_SECRET` is
missing. Missing Exotel keys are warnings, not boot errors.

## Deploy procedure

1. **Back up first** (see Backup). Verify the backup file exists and is
   non-empty before proceeding.
2. `npm ci` (installs pinned deps; `postinstall` runs `prisma generate`).
3. Set production env (table above). Confirm HTTPS `APP_URL`.
4. `npx prisma migrate deploy` against the production database
   (use `DIRECT_URL` if your provider needs a non-pooled connection).
   Migrations are additive-only; never run `migrate reset` in production.
5. `npm run build`.
6. Start/restart the app process behind the proxy; then start the worker
   process with `WORKER_ENABLED=true` if you use it.
7. Verify: `GET /api/health` → `status:"ok"`, `db:"up"`. Sign in and open
   Dashboard, Reports, Follow-ups, Call History. Confirm telephony still
   shows **Not configured / Preview** unless Exotel go-live is complete.

## Backup and restore (procedure — not automated here)

No backup service is connected to this repository, so backups are **not**
configured by the app. The operator must schedule them at the host/provider
level. Manual procedure with `pg_dump` (install PostgreSQL client tools
matching the server major version):

```bash
# Backup (custom format, compressed)
pg_dump "$DATABASE_URL" -Fc -f backup-$(date +%F-%H%M).dump

# Restore into an EMPTY database (verify the target first!)
pg_restore --clean --if-exists -d "$DATABASE_URL" backup-YYYY-MM-DD-HHMM.dump
```

Before every production migration, take a fresh backup. Test the restore
at least once on a scratch database before trusting it. Keep backups
off-host (object storage or another machine) and protect them like the
database itself — they contain the same lead PII.

## Health checks and logs

- `GET /api/health` (public, coarse booleans only): `200` when the DB is
  reachable, `503` when it is not. `telephony.realCallingReady` stays
  `false` until every Exotel gate passes — app-internal health and
  telephony readiness are deliberately separate fields.
- `GET /api/telephony/health` (signed-in, `telephony.view` permission):
  detailed telephony status by variable name, never values.
- Worker status is reported in `/api/health` as `configured` /
  `not_configured` from `WORKER_ENABLED` only — it does **not** ping the
  worker process. Verify the worker separately by its logs
  (`maintenance_sweep_done` lines) or the host process manager.
- Logs are structured JSON lines on stdout/stderr
  (`level`, `event`, `correlationId`, redacted fields) from
  `lib/observability/logger.ts`. Forward stdout to your log collector.
  Passwords, tokens, full phone numbers and raw webhook payloads are
  redacted by key name; do not log them elsewhere.

## Security notes for operators

- HTTPS is mandatory: set `APP_URL` to the `https://` origin. Cookies are
  `httpOnly`, `SameSite=Lax`, and `Secure` in production; HSTS is sent.
- Security headers/CSP are emitted by the app (`lib/security/headers.ts`).
  If you add a CDN or third-party script later, update the CSP deliberately
  and re-test in the browser — do not widen it blindly.
- Rate limits (per signed-in user, in-process): import 10/hour, export
  20/hour, dial attempts 60/hour, heartbeat 120/minute; webhook 300/minute
  per IP; login 5 failures/email and 25/IP per 15 minutes (database-backed).
  **Limitation:** the non-login limits live in the single app process; a
  multi-replica deployment needs a shared store instead.
- CSRF: session cookie is `SameSite=Lax` and Next.js server actions check
  the request origin. There is no cross-origin public API; CORS defaults
  (same-origin only) are correct. Do not add `Access-Control-Allow-Origin: *`.
- Keep `SEED_*` unset in production and create real user accounts through
  the admin UI. Deactivating a user revokes their sessions immediately.
- Rotate `AUTH_SECRET` and Exotel credentials if ever exposed; never commit
  `.env` (it is gitignored).

## Rollback

Migrations are forward-only. Rollback = (1) stop the app/worker,
(2) redeploy the previous build, (3) if the failed deploy included a
migration, restore the pre-deploy backup taken in step 1 of the deploy
procedure, (4) start the previous build and verify `/api/health` + sign-in.
Never edit a migration that has been applied anywhere.

## Performance notes (30-agent scale)

- Indexes cover the hot filters (lead assignment/status/phone, call
  agent/status/date, follow-up agent/status/schedule, reservation
  campaign/status/expiry, session user/expiry).
- Pages are server-paginated; exports are capped at 10,000 rows and run
  the same scoped queries as the screens.
- Client polling is bounded: presence heartbeat 60 s (paused in hidden
  tabs), dialer refresh 15 s only while a call is active.
- `scripts/load-test.mjs` is a local smoke probe (concurrent authenticated
  page fetches against a dev instance). It is **not** a capacity
  certification; see `PROJECT_STATUS.md` for the Stage 9 run results and
  their limits.

## Deployment verification checklist

- [ ] Pre-deploy `pg_dump` backup taken and verified non-empty
- [ ] `npx prisma validate` and `npx prisma migrate status` clean
- [ ] `npm run build` passes; `npm run start` boots behind HTTPS proxy
- [ ] `GET /api/health` returns `status:"ok"`, `db:"up"`
- [ ] Sign-in works for admin/manager/agent; dashboard + reports load
- [ ] Response headers present (nosniff, DENY frame, CSP, HSTS)
- [ ] Worker logs `maintenance_sweep_done` (if worker enabled)
- [ ] Telephony still shows Not configured/Preview (unless go-live done)
- [ ] Log forwarding from app + worker stdout is receiving lines
- [ ] `SETTINGS_ENCRYPTION_KEY` set, stable and backed up; telephony settings migration applied

## Editable telephony settings (Stage 11)

- Run the additive migration `20261214170000_stage_11_telephony_settings` with
  `npx prisma migrate deploy` before the new build serves traffic.
- Set `SETTINGS_ENCRYPTION_KEY` (32 bytes, base64, or 64 hex characters) in the
  production secret store. Keep it stable and back it up with the database.
  Without it, secrets cannot be saved or decrypted and recording activation is
  blocked.
- Environment variables always win over saved settings and lock the matching
  field in the UI. Keep deployment-managed secrets in the environment; use the
  settings page only for operational values.
- After deploy, sign in as SUPER_ADMIN, open `/settings/telephony`, run the
  Exotel test, and check that health shows the result you expect. Select the
  storage provider, run the storage test, and check the result. Do not enable
  calling or recording until the real Exotel and storage checks pass.
- The worker reads stored settings within its 10-second cache window, so a
  settings save does not need a worker restart.
- Multi-replica deployments share one database; every replica picks up changes
  after the cache window. In-process connection-test rate limits remain
  per-replica.
