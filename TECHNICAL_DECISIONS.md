# ArthoVista Dialer — Technical Decisions

Record of significant decisions. `project.md` remains the product source of truth. `DESIGN.md` is unchanged.

## 1. Application Foundation

- Next.js 16.5.1 App Router, React 19, TypeScript strict mode.
- Tailwind CSS v4 through `@tailwindcss/turbopack`, semantic tokens in `app/globals.css`.
- shadcn-style Radix primitives copied into `components/ui`.
- Server Components by default; client components only where interaction needs them.
- IBM Plex Sans, light mode only, navy sidebar and one blue accent. See `DESIGN.md`.
- No new dependencies were added for Stage 3 (custom CSV parser + existing `exceljs`); no heavy editor dependency for scripts (structured textarea sections in Stage 4).

## 2. Authentication and Sessions

### Custom database sessions, not Auth.js or Clerk

Auth.js adapter compatibility with the current Next.js release and custom user roles added risk without benefit. A small database session implementation gives explicit control over revocation, team scoping and audit.

- Random 32-byte token in an HTTP-only cookie.
- Only an HMAC-SHA256 hash of the token is stored, so a database leak does not expose usable session tokens.
- `SameSite=Lax`, `Secure` in production, seven-day expiry.
- Maximum five sessions per user; deactivation and password reset delete all.
- Every request validates the session against PostgreSQL; there is no stateless JWT fallback.
- `AUTH_SECRET` must contain at least 32 characters.

### Argon2id

`@node-rs/argon2` with OWASP parameters: 19 MiB memory, two iterations, one lane. Parameters are encoded in each hash, so they can be raised later without breaking existing passwords. Unknown emails still run a dummy verify.

### Login protection

Database-backed counters avoid new infrastructure. Five failures per email or 25 per IP in 15 minutes block further attempts. Errors always say "Email or password is not correct." Failed and successful attempts are logged.

## 3. Authorisation

- `lib/auth/permissions.ts` is the single permission matrix. Services call `requirePermission`; pages and navigation use `can`/`canAny` for presentation.
- Role-specific behavior never relies on hidden navigation. Every server action and service rechecks the actor.
- Admins can manage only Managers and Agents. Super Admins can manage everyone except themselves through admin actions. The last active Super Admin cannot be deactivated.
- Team managers are identified by `Team.managerId`; a manager can manage only those teams. Agents belong to one team through unique `TeamMember.userId`.

## 4. Prisma and Data Model

- Prisma 7.10.1 requires a driver adapter; `@prisma/adapter-pg` uses the same PostgreSQL connection.
- Client output lives in `lib/generated/prisma` and is gitignored.
- UUID primary keys avoid predictable identifiers in URLs.
- Soft deactivation for users; no destructive user deletion UI.
- One primary team per user is a deliberate current constraint. Relaxing it to multiple memberships requires replacing the unique `userId` with a composite key and updating team-scoped queries.
- Migrations are additive and never reset the database.

## 5. Presence

- Presence is database state plus append-only `AgentStatusEvent` history.
- The server validates transitions; the UI offers only Available, Break, Paused and Offline. Call states are reserved for the dialer stage.
- Heartbeats update `lastHeartbeatAt` while the tab is visible. This is a weak signal: a closed tab stops heartbeats but does not change the stored status. A future scheduled sweep will mark stale agents offline; Socket.IO will push changes to other users.
- Logout and deactivation force offline and close the open history entry.

## 6. Rendering and Caching

The authenticated layout reads the session cookie and presence on every request. Next.js Cache Components would require Suspense boundaries around every session read, so `cacheComponents` and `partialPrefetching` are disabled. All workspace routes render dynamically. This is intentional; the alternative was a static shell that immediately blocks on cookies.

## 7. Audit

Audit writes are best-effort and never block the user request; failures are logged. Only identifiers and non-secret changed values are stored. Passwords, hashes, tokens and full customer records are excluded.

## 8. Testing

- Vitest for unit tests: permission matrix, role guards, presence transitions, validation and Argon2.
- A separate PostgreSQL database (`TEST_DATABASE_URL`) for service integration tests, migrated with `prisma migrate deploy`.
- Browser checks use the packaged local Chromium.

## 9. CRM Leads (Stage 3)

- **Phone normalisation** (`lib/leads/phone.ts`): strips spaces/dashes/parentheses; `0091`, leading `0` and bare 10-digit Indian numbers normalise to `+91…`; other country codes must include `+`. The normalised value is the duplicate key.
- **Duplicate safety**: `pg_advisory_xact_lock(hashtext('lead-phone:<normalized>'))` inside the create transaction, then a recheck. Two concurrent creates for one phone produce one lead unless an explicit override is recorded (`LeadDuplicateMatch`, decision `OVERRIDDEN`).
- **Lead numbers**: singleton `LeadSequence` row incremented inside the create transaction; `LD-000001` format.
- **Access scope** (`lib/services/leads/access.ts`): `leadAccessWhere` is applied in every query. Agents get `assignedToId = actor`; managers get `assignedTeamId IN (teams where managerId = actor)`; Admin/Super Admin get all. `requireLeadView` returns `NOT_FOUND` for out-of-scope ids so existence is never leaked.
- **Agent field allowlist**: agents may edit assigned leads but not `CONVERTED`/`LOST`, not assignment fields, not source. Field allowlists are enforced in the service.
- **Import**: custom CSV parser (BOM, quoted commas/newlines) + `exceljs` for XLSX; legacy `.xls` rejected. Files are parsed and stored as `LeadImportRow` records before any lead is created. Processing runs in chunks of 25, one transaction per row, claiming rows by status so retries are idempotent. Default duplicate strategy is `SKIP`; `ALLOW` records an override. Error CSV is generated from stored rows via an authenticated route.
- **Archive** is `deletedAt`; no destructive lead delete. Assignment and status history are append-only.

## 10. Campaigns (Stage 4)

- **Data model**: `Campaign`, `CampaignAgent`, `CampaignTeam`, `CampaignLead`, `CampaignRule`, `CampaignSchedule`, `CallingScript`. One additive migration after Stage 3. Enums: `CampaignType`, `CampaignStatus`, `CampaignPriority`, `CampaignLeadStatus`, `LeadPriorityMode`. `AuditAction` extended with campaign actions.
- **Campaign lead association**: `CampaignLead` is a separate association with its own status (`QUEUED/IN_PROGRESS/COMPLETED/SKIPPED/EXCLUDED`), independent of the CRM `Lead.status`. Adding a lead never changes CRM assignment (`assignedToId`/`assignedTeamId`). A lead may belong to many campaigns; uniqueness is per campaign for active associations (partial unique index on active rows, plus service checks). CRM lead removal from a campaign never deletes the `Lead` row.
- **Assignment strategy**: `CampaignAgent`/`CampaignTeam` use `isActive` flags (soft removal) so history is preserved; duplicate active assignment per campaign+agent/team is rejected in the service and by a partial unique index. Inactive users/teams are rejected. Presence must not be `AVAILABLE` merely to be assigned — availability is a dialer-stage check.
- **Lifecycle state machine** (server-enforced, `canTransition`): `DRAFT→SCHEDULED`, `DRAFT→ACTIVE`, `SCHEDULED→ACTIVE`, `SCHEDULED→PAUSED`, `ACTIVE→PAUSED`, `PAUSED→ACTIVE`, `ACTIVE→COMPLETED`, `PAUSED→COMPLETED`, `COMPLETED→ARCHIVED`. `ARCHIVED` is terminal. Activation only changes state: no calls, jobs or distribution. Activation requires at least one eligible (active, non-excluded) campaign lead and at least one active assigned team or agent.
- **Rules and schedules**: `CampaignRule` (one per campaign) stores `maxAttempts`, `retryIntervalMinutes`, `leadPriorityMode`, callback/follow-up flags, `respectDoNotCall`, timezone and JSON configuration. `CampaignSchedule` stores one row per day of week with `HH:mm` start/end validated server-side (`endTime > startTime`). These are configuration only in Stage 4; no dialing behavior reads them. Schedules are not proof of regulatory compliance.
- **Timezone**: default `Asia/Kolkata`, configurable per campaign. Stored as IANA name on campaign, rule and schedule. Validated against a whitelist/`Intl` availability in Zod. No scheduler worker exists in Stage 4, so no automatic activation occurs.
- **Script versioning**: `CallingScript` rows are immutable versions (`version` increments per campaign, unique per campaign+version). Editing creates a new version; `isActive` marks the single active version (enforced in the service within a transaction). Agents see only the active version and cannot edit.
- **Campaign RBAC** (existing central system, no parallel system): new permissions `campaigns.viewAll`, `campaigns.viewTeam`, `campaigns.viewAssigned`, `campaigns.create`, `campaigns.edit`, `campaigns.activate`, `campaigns.assignAgents`, `campaigns.assignLeads`, `campaigns.manageRules`, `campaigns.manageScripts`, while keeping `campaigns.view`/`campaigns.manage` for compatibility. Super Admin/Admin have all; Manager has team-scoped view plus assignment of their own team's agents/leads; Agent has assigned-only view. Scope is applied in Prisma `where` clauses; out-of-scope campaign ids return `NOT_FOUND`.
- **Transactions**: campaign creation (campaign + rule + schedules + teams + agents + leads) runs in one Prisma transaction; any failure rolls back, so no partial campaign is left.
- **Dashboard**: only real role-scoped campaign counts (active, scheduled, total campaign leads, by status). No fabricated call data.

## 11. Telephony — Exotel POC (Stage 5)

- **Capability evidence first.** `docs/EXOTEL_CAPABILITY_MATRIX.md` separates official-documentation findings from account findings. Only documentation was available: this environment has no Exotel credentials, so nothing is marked VERIFIED and no real call was placed. Browser WebRTC is a separate Exotel product (IP-PSTN intermix) needing account-manager onboarding, provisioned SIP credentials, and an AppID/AppSecret; it is BLOCKED, not assumed from the REST API.
- **Provider abstraction.** `lib/telephony/` defines a provider interface (health, initiate call, call details, webhook normalize/verify). The Exotel adapter (`lib/telephony/exotel/`) implements Voice v1 Connect + Call Details with HTTP Basic auth in the Authorization header. Services and routes depend on the interface, so a second provider can be added without rewrites.
- **Credentials stay server-side.** Config is read from environment variables only, validated as a set (names reported, values never displayed or logged). Missing credentials produce an honest NOT_CONFIGURED state everywhere; the health check runs the documented authenticated Calls list read and records its real result.
- **Webhook security.** Exotel publishes no HMAC signature for StatusCallbacks; the documented controls are HTTPS, source-IP verification, payload validation, and idempotency. We validate with Zod, persist before acknowledging, deduplicate by a hashed event key (CallSid + event kind + status + update time), keep the first terminal state for out-of-order deliveries, and optionally require a shared secret header we control. Unknown call ids never invent call records.
- **Recordings.** Exotel recording URLs are temporary pre-signed links. We store only the file-name reference and availability status — never binaries in PostgreSQL and never the signed URL. Download-to-private-storage is deferred until a real account call proves URL lifetime.
- **Test calls are fenced.** A POC test call needs its own permission, an explicit enable flag, a configured caller ID and agent number, and a destination equal to the single verified test number. It never touches CRM leads or campaigns. Importing a lead number never implies consent to call; TRAI/DND/consent/calling-hour compliance remains a business obligation verified with Exotel and advisers — the app guarantees none of it.
- **Presence vs telephony readiness.** Application presence (Stage 2) is unchanged. Telephony readiness is a separate stored/derived status; without verified WebRTC registration it can only be NOT_CONFIGURED or DISCONNECTED. Logout cleans up telephony sessions best-effort.
- **Migration note.** The Stage 5 migration was generated with `prisma migrate diff` from the live database and applied with `prisma db execute` plus a migration-history row, because the Stage 4 migration file had been amended after it was applied and `migrate dev` demanded a reset. No data was lost; `prisma migrate status` is clean and the test database applies all four migrations with `migrate deploy`.

## 12. Manual Dialer (Stage 6)

- **Reuse, not duplication.** The dialer is one new service (`lib/services/telephony/manual-call-service.ts`) plus server actions and `/dialer` UI, built on the Stage 5 telephony models/provider/webhook pipeline. No parallel call models, permissions system, follow-up system or provider client were created. The service accepts an injectable provider via options so tests substitute a clearly labelled mock; production defaults to the real Exotel adapter.
- **Phone-bridge, honestly labelled.** Exotel Voice v1 Connect Two Numbers dials the agent’s phone first, then bridges the customer and presents the configured caller ID. The UI says this explicitly and never claims browser audio, WebRTC or a microphone path. Browser/WebRTC remains blocked on Exotel account onboarding (Stage 5 matrix).
- **Separate production gate.** `EXOTEL_MANUAL_CALLING_ENABLED` (default `false`) gates CRM dialing independently of the Stage 5 test-call flag. Both flags off is the safe state. The gate is checked server-side before any provider request, alongside Stage 5 credential validation (API key/token/SID, caller ID, agent number, callback URL).
- **Call states are provider-returned only.** INITIATING (internal record, request in flight) → QUEUED (provider accepted; `Call.Sid` stored) → RINGING/IN_PROGRESS (StatusCallback/Call Details) → first terminal (COMPLETED/BUSY/NO_ANSWER/CANCELLED); FAILED only when the initiation request itself fails or times out. API acceptance is never displayed as “Connected”. Duration comes from provider timestamps. The UI polls persisted server state (`router.refresh`, 15 s while active) and offers Refresh status; no Socket.IO/Redis and no fabricated live timer.
- **No hang-up control.** Voice v1 documents no REST hang-up (capability matrix row 7), so the UI deliberately shows no hang-up button and explains the handset ends the call; the terminal callback records the outcome. No mute/hold/transfer controls were invented.
- **Guard order before every call:** `calls.dial` permission → presence AVAILABLE → telephony configured + manual-calling gate + optional Asia/Kolkata calling window → destination resolution (lead scope via `leadAccessWhere`, campaign membership via campaign scope; out-of-scope ids return NOT_FOUND) → DND (`LeadStatus.DND` is the existing DND flag; there is no separate opt-out column) → Indian-only validation (`+91`, 10-digit mobile after normalisation) → one active call per agent. Initiation attempts are audited (`CALL_INITIATED` / `CALL_INITIATION_FAILED`). Manual numbers are DND-checked only against leads inside the caller’s scope, so the check leaks nothing outside scope. A CRM number is never treated as consent; TRAI/DLT compliance is a business obligation, not an app guarantee.
- **Dispositions are separate from CRM status.** Terminal calls only; the `CallDisposition` enum stores outcome, notes, submitter and time on the call. Submission writes a `CALL_DISPOSITION` lead activity and updates `lastContactedAt`, but never overwrites the provider status and never auto-changes the lead’s CRM status. CALLBACK_REQUESTED with a date-time reuses `setNextFollowUp` — no duplicate follow-up system.
- **Scoped history.** `listCallHistory` applies server-side filters: Agent own, Manager team, Admin/Super Admin all, with pagination and status/disposition/campaign/date filters. Nothing is fetched-wide and filtered in the browser. Permissions: `dialer.view`, `calls.dial`, `calls.viewOwn`, `calls.disposition` (all roles), `calls.viewTeam` (Manager+), `calls.viewAll` (Admin+), enforced in the service and actions; the actor is always the session.
- **Migration note.** Same additive method as Stages 4–5: schema diff generated against the live DB, applied with psql + a migration-history row (never a reset; `migrate dev` still refuses because the applied Stage 4 file was later amended). Test DB applies all five migrations via `migrate deploy`.


## 14. Progressive dialing (Stage 7)

- **Preview-first, hard gates.** Real automatic calling requires ALL of: `EXOTEL_PROGRESSIVE_CALLING_ENABLED=true` (Stage 7's own flag, default false, independent of `EXOTEL_MANUAL_CALLING_ENABLED`), Exotel credentials, account verification `EXOTEL_ACCOUNT_CALL_VERIFIED=true` (admin-set only after an actual successful real Exotel call; credentials never imply verification; mocks never set it), persisted provider health (`TelephonyProvider.lastHealthCheckOk`), agent endpoint, campaign ACTIVE, explicit enrollment, presence AVAILABLE, real telephony readiness, no other active call, eligible+reserved lead, DND + calling window. Any failure ⇒ preview mode: reserve and show, never call. No real Exotel call has been made (no credentials in this environment), so verification stays false.
- **Atomic reservation.** Selection runs in a Prisma transaction with `FOR UPDATE SKIP LOCKED` over `CampaignLead` joined to the existing `leadAccessWhere` scope, exclusion subqueries (active reservation, active call), and a strategy ORDER BY (FIFO/OLDEST_FIRST/NEWEST_FIRST/PRIORITY_FIRST). CLIENT query-then-update is never used. A partial unique index on active reservations per campaign lead is the backstop; an agent already holding an active reservation gets the same one back (double-click safe). Reservations never change CRM `assignedToId`; reservation TTL 5 minutes; expiry never releases a reservation whose call is active. The next lead is never selected while a call is active, and campaign pause/stop is re-checked immediately before initiation (Stage 6's one-active-call guard remains final).
- **Sessions.** `ProgressiveSession` one open per agent+campaign (service-enforced, stopped history preserved). Join never sets presence AVAILABLE. Pause/resume/stop, logout and the existing presence/lifecycle hooks stop sessions safely. `NOT_JOINED` is the absence of a row in the UI.
- **Config.** Stored as columns on `CampaignRule` (`dialingMode` MANUAL/PROGRESSIVE, `selectionStrategy`, pacing and agent toggles), Zod-validated with safe defaults and upper limits (maxAttempts ≤ 20, retry interval 1–10080 min, daily per-lead limit ≤ 50). ROUND_ROBIN is deliberately not offered (assignment model has no rotation state) rather than faked. Manager pause/resume execution reuses the campaign ACTIVE↔PAUSED lifecycle (audited), not a separate execution flag; pausing blocks new reservations/initiations immediately and never fakes a hang-up of a live phone-bridge call.
- **Reuse, no duplicates.** Progressive initiation delegates to Stage 6 `initiateManualCall`; completion delegates to `submitDisposition` (Stage 6 disposition model + `setNextFollowUp` for CALLBACK_REQUESTED). Progressive code adds only session/reservation/attempt records. CRM lead status is never auto-changed.
- **Retry/pacing (auditable).** Every completed attempt writes a `ProgressiveAttemptHistory` row: outcome, disposition, retry delay, next-eligible time. NO_ANSWER/BUSY/NOT_REACHABLE retry after the configured interval within attempt and daily limits; WRONG_NUMBER excluded; NOT_INTERESTED/CONVERTED terminal for the campaign lead (no auto-retry); CALLBACK_REQUESTED defers to the follow-up time; DND/opt-out/unknown/unresolved never retry. No rapid retry loops.
- **No worker yet (honest).** No Redis/BullMQ is deployed, so the engine is invoked one step at a time by server actions (`advanceSession`) and the agent clicks Next/Resume; no `setInterval` engine exists and continuous background execution is not claimed. Production real calling requires a persistent worker invoking the same idempotent service functions and re-checking pause/stop immediately before initiation. Preview/testing works with no worker.
- **RBAC/security.** `progressive.view` (all), `progressive.configure`/`control`/`enroll` (Super Admin/Admin/Manager) in the central matrix, enforced server-side in services/actions; campaign/team/lead scope via existing access services; out-of-scope ids return NOT_FOUND; actor always from the session; audits for config, enrollment, session lifecycle, reservations, releases and call initiation/failure; phone numbers masked in the agent panel.
- **Compliance.** Imported/CRM numbers are not consent. TRAI/NDNC, consent, permitted calling hours and Exotel requirements must be verified with Exotel/advisers; the software guarantees no regulatory compliance.

## 14 Stage 8 — Follow-ups, call history, reporting

- Follow-up is now a real FollowUp row (Stage 3 only had Lead.nextFollowUpAt). nextFollowUpAt remains as a pointer synced to the earliest PENDING row, so Stage 3/6/7 code keeps working. Rescheduling updates the same row and appends FollowUpHistory with a required reason; rows are never deleted. OVERDUE is derived (PENDING + scheduledAt < now), never stored, because no worker exists.
- Scope is copied at creation: agent/team from the lead assignment. Follow-up scope mirrors lead scope (agent own, manager managed teams, admin all) and is applied in the database before aggregation.
- Stage 6 dispositions still call setNextFollowUp; CALLBACK_REQUESTED additionally creates/reschedules one SCHEDULED_CALLBACK FollowUp linked to the call via createCallbackFollowUp (best-effort after the pointer sync).
- Call history reuses callAccessWhere from Stage 6; Stage 8 adds filters (date/agent/team/campaign/status/disposition/direction/lead), pagination, and a detail view with sanitized provider-event types. No raw webhook payloads are exposed. Recording shows status only — no playback without verified secure retrieval.
- Reporting uses Prisma count/groupBy/aggregate plus two parameterized raw-SQL IST day-bucket queries. All business day boundaries are Asia/Kolkata; timestamps stay UTC. Test calls (isTestCall) are excluded from performance metrics but visible (labelled) in history.
- Answered = answeredAt set only by the provider CALL_ANSWERED event. Answer rate is null (shown as —) when no answered calls exist. Average duration uses non-null durationSeconds only.
- Conversion is the existing CRM rule (LeadStatus.CONVERTED), measured as a cohort rate over leads created in the period; campaign conversion uses campaign leads whose CRM lead is CONVERTED. Campaign-lead status stays separate from CRM status.
- CSV exports reuse the same scoped services as the screens, cap at 10,000 rows server-side, quote per CSV rules, and prefix formula-leading cells (= + - @ | %) with an apostrophe. Permission: reports.export + role report scope.
- Dashboard mock data was deleted in Stage 8; every widget reads persisted rows scoped by role. The calling chart shows total calls per day only — no invented connected/unsuccessful split.
- No scheduler/worker was added: reminders are in-app derived counts only. A future notification worker must poll PENDING follow-ups whose scheduledAt has passed.
- Progressive reporting reuses Stage 7 tables; a reservation is never a call, and retry-eligible org-wide is shown as — unless a single campaign is in scope (Stage 7 monitoring eligibility).
- Full formulas: docs/REPORTING_METRIC_DEFINITIONS.md.

## 13. Not implemented (deferred stages)

Predictive/power/bulk dialing, automatic lead distribution across unrelated campaigns, agent gamification, full recording playback, WebRTC browser calling until Exotel enables it on the account, Socket.IO, Redis/BullMQ workers, WhatsApp, Google/Meta Ads APIs. Stage 4 campaign configuration triggers nothing beyond the manual “Call” link added in Stage 6.

## 15. Stage 9 production-hardening decisions

- **Deployment shape:** one persistent Node process (`next start`) behind an HTTPS reverse proxy, one PostgreSQL database, and an optional second persistent process for the maintenance worker. No Kubernetes/Socket.IO. Vercel serverless is documented as unsuitable for the worker/timers. See `docs/PRODUCTION_DEPLOYMENT.md`.
- **No Redis/BullMQ:** the project carries no Redis dependency and no Redis server is configured in this environment. Required jobs are low-volume, naturally idempotent SQL sweeps (reservation expiry, stale presence, expired-session prune). The worker (`scripts/worker.ts`) is a plain Node interval process with jitter, bounded batches, per-step failure isolation and graceful shutdown; it never initiates calls or sends reminders. A queue remains a future option only if sending-type jobs ever appear.
- **Rate limiting split:** login stays database-backed (multi-process safe). Import/export/dial/heartbeat/webhook limits are in-process fixed-window counters — correct for the documented single-app-process deployment and recorded as a limitation for multi-replica futures.
- **Security headers/CSP** are built by `lib/security/headers.ts` and applied in `next.config.ts`. CSP allows inline scripts/styles (Next.js requirement), self-hosted fonts (`next/font`), `frame-ancestors 'none'`; `unsafe-eval` only outside production. Verified on the production build in the browser with zero console errors.
- **Logging:** `lib/observability/logger.ts` — JSON lines with correlation ids and key-name redaction; error names only, never messages/payloads. Audit failures and auth failures route through it.
- **Health:** public `/api/health` returns coarse booleans (db up/down with 200/503, telephony configured/ready, worker configured/not_configured from env). Telephony readiness is reported separately from app health and stays `false` until every Exotel gate passes.
- **Env validation** (`lib/env.ts`) errors on `DATABASE_URL`/`AUTH_SECRET` naming variables only; Exotel absence is a warning so preview mode keeps booting. `DATABASE_POOL_MAX` sizes the pg pool (default 10).
- **Progressive hardening:** session-state check (PAUSED/STOPPED/ERROR) added at the top of `initiateProgressiveCall`; reservation release/expiry updates are status-guarded. All real-call gates remain `false` by default; no predictive dialing, no concurrency increase.
- **Migration 20261214140000** adds only the `REPORT_EXPORTED` audit enum value (additive, applied to dev + test DBs with a recorded migration row; checksum recorded as `stage9` because the SQL was applied via psql exactly as in Stage 8).

## Stage 10 — Call recording decisions

- **Recording is a lifecycle, not a boolean.** The callback proves only that a temporary URL existed. The row starts `PENDING` (or `NOT_AVAILABLE` when storage is absent) and becomes `AVAILABLE` only after the worker downloads the audio from the documented Call Details API, validates the host, and uploads it to private storage.
- **No new provider surface.** We use the existing Voice v1 Connect (`Record=true`) and Call Details (`RecordingUrl`). No undocumented recording endpoint and no invented callback. Exotel publishes no callback signature; the existing optional shared secret, strict validation, idempotency and host allowlist remain defence in depth.
- **Private storage interface, S3 driver.** `lib/recordings/storage.ts` defines the port; `lib/recordings/s3-storage.ts` implements SigV4 PUT/HEAD/DELETE and query-signed GET without a new dependency. The browser only ever receives a short-lived signed URL after server-side authorization; object keys stay server-side.
- **Retention is worker-driven.** `RECORDING_RETENTION_DAYS` (default 90) sets `retentionExpiresAt` at availability. The sweep deletes the object then marks `DELETED`; a failed delete leaves the row `AVAILABLE` for a retry. Legal hold is explicitly not implemented.
- **Permissions:** `recordings.view/play/download/delete/manage_retention`. Admin and above may download; managers and agents are scoped by the existing call scope. Agents may play their own calls but do not receive `recordings.download`.
- **Recording stays off by default.** `EXOTEL_RECORDING_ENABLED=false` and empty storage values keep the feature `NOT_CONFIGURED`; no recording is requested and no storage is claimed.

## Stage 11 — Editable telephony settings decisions

- **One registry, one effective environment.** `lib/settings/registry.ts` lists every editable field with its environment variable, type, default, secret flag and edit permission. `lib/settings/effective-env.ts` overlays saved values onto `process.env` only where the environment variable is unset. Existing Exotel, dialer, webhook and recording code keeps reading the same variable names, so no second configuration system exists. The environment is read live; stored values are cached for 10 seconds and invalidated on save.
- **Environment wins and locks the field.** This is deterministic and prevents a database row from silently overriding a deployment safety flag. Locked fields are read-only in the UI.
- **Secrets are encrypted, never round-tripped.** AES-256-GCM with a 32-byte key from `SETTINGS_ENCRYPTION_KEY`. Ciphertext format `v1.iv.tag.ciphertext`. APIs return `hasValue` and a fixed "Saved — hidden" indicator only. Empty secret input means "keep the saved value"; changing it requires a new value.
- **The stored secrets are the same secrets the providers use.** The S3 client and Exotel client read credentials from the effective environment, so a settings save changes the next request without a restart. `resetRecordingStorageCache()`/config invalidation prevents a stale driver.
- **Activation is separate from saving.** `PATCH` rejects the three activation flags; dedicated endpoints require a typed confirmation phrase and check server-side prerequisites. That keeps "credentials saved" separate from "provider connected" and "recording approved".
- **Verification is scoped to the tested configuration.** Changing any storage field clears `storageVerifiedAt` and the real-recording attestation. A failed storage probe never sets verification. Saving Exotel credentials resets the health check to `CONNECTING` with a note.
- **Audit without values.** Settings changes audit group names and field names only, never plaintext, ciphertext or credentials.
- **New operational gates are additive.** Presence requirement (default on) and telephony readiness (default off) are configurable; the workspace concurrent-call cap defaults to 20 so existing single-call behaviour is unchanged in practice. DND, lead scope, campaign enrollment, calling window and one-call-per-agent gates are untouched.
- **Worker status stays honest.** No heartbeat table exists, so health reports `Unknown` rather than inferring liveness.

## Stage 12 — Multi-provider recording storage decisions

- **One shared S3-compatible driver, four provider adapters.** AWS S3, Cloudflare R2, Backblaze B2 and Wasabi all support the four needed operations over S3-compatible APIs (PUT, HEAD, DELETE, query-signed GET). The existing custom SigV4 client was kept, extended with retries (transient network/429/5xx), explicit timeout classification, a shared probe and signed playback/download aliases. No new AWS SDK dependency was added. Provider adapters only supply endpoint, region, bucket, credentials and addressing style.
- **Provider config resolution is separate from the driver.** `lib/recordings/storage/storage-config.ts` maps each provider's env/DB fields to one normalized config, validates Wasabi regions and R2 account IDs, and enforces endpoint rules (HTTPS, default port, no credentials/query, public host only, provider domain unless `RECORDING_ALLOW_CUSTOM_STORAGE_ENDPOINT=true`) to prevent SSRF.
- **Active provider vs stored provider.** New uploads use `RECORDING_STORAGE_PROVIDER`; playback, download and retention resolve the provider saved on `CallRecording.storageProvider` each time. Provider switching affects only new recordings; existing audio is not migrated and metadata is not rewritten. Missing old-provider config fails safely (clear playback error; retention keeps the row AVAILABLE with a retry reason) and never falls back to the active provider.
- **Probe-based verification.** The connection test writes a unique `_healthcheck/telephony-<provider>-...` object, verifies HEAD, generates a short-lived signed URL and fetches it server-side, deletes it and confirms deletion with HEAD; cleanup runs even on intermediate failure. Results are structured and sanitized. Changing the provider or any storage field clears `storageVerifiedAt`, the stored last-test result and the real-recording attestation.
- **No schema change.** `CallRecording.storageProvider` (VARCHAR 32) already stores the provider id; settings reuse the `TelephonySetting` key/value model with new fixed keys for the last test status. Existing `s3` data and API permissions are unchanged.

