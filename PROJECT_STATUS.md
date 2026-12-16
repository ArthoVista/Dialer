# ArthoVista Dialer — Project Status

**Last updated:** 14 December 2026
**Current stage:** Stage 9 complete — Production Hardening, Security, Deployment & Operational Readiness (application hardening implemented/tested; telephony still blocked — no Exotel credentials, no real call). Historical: Stage 8 complete — Follow-ups, Call History, Reporting & Analytics (real persisted data only; no real Exotel call — no credentials configured). Stage 7 complete — Progressive Dialer (preview/queue mode; real automatic calling gated off until Exotel is verified) — Manual Dialer (guarded Exotel Voice v1 phone-bridge click-to-call; no real call placed — no Exotel credentials configured)
**Product source of truth:** `project.md` (not modified)

Stages 1–5 are complete. Stage 6 adds a scoped manual dialer with lead search, dial pad, server-side initiation through the documented Exotel Connect flow, provider-returned call states, dispositions, and scoped call history. No real Exotel call was made: this environment has no Exotel credentials, so the dialer correctly reports NOT_CONFIGURED and blocks every call. Stopped before Stage 7 per instruction.
---

# Stage 8 — Follow-ups, Call History, Reporting & Analytics

**Status:** complete. All metrics come from persisted rows; no real Exotel call was made (no credentials in this environment).

## What shipped

- **FollowUp model** (migration 20261214130000_stage_8_followups, backfills PENDING rows from Lead.nextFollowUpAt): types SCHEDULED_CALLBACK/SALES_FOLLOW_UP/INTERESTED_LEAD/DOCUMENT_COLLECTION/MEETING_FOLLOW_UP/OTHER; stored statuses PENDING/COMPLETED/CANCELLED; OVERDUE derived (PENDING + past scheduledAt). Rescheduling keeps the same row, requires a reason, and appends FollowUpHistory — nothing is deleted. Lead.nextFollowUpAt stays synced as a pointer to the earliest PENDING row. Stage 6 CALLBACK_REQUESTED dispositions also create/reschedule a linked callback FollowUp (createCallbackFollowUp). Services: lib/services/followups/. Actions: lib/actions/followups.ts.
- **/follow-ups workspace:** counts (due today/upcoming/overdue/completed today), bucket + agent/team/campaign/type filters, server pagination, create form, complete/reschedule (reason required)/cancel (reason required)/note actions, open lead, open linked call. Agent panel on /dialer shows the same counts and top items; a due follow-up never auto-dials.
- **Call history:** /call-history list (date/agent/team/campaign/status/disposition/direction/lead filters, pagination, manual numbers shown) and /call-history/[id] detail (timeline, sanitized provider event types, disposition, failure reason, linked follow-ups, recording status only — no playback). Scope via existing Stage 6 callAccessWhere.
- **Reports (/reports):** IST date presets (today/yesterday/last 7/last 30/this month/previous month/custom) + overview, call analytics (answer rate null when no answered data), lead analytics (conversion = existing CRM CONVERTED cohort rate), follow-up analytics, campaign analytics (campaign-lead status kept separate from CRM status), agent performance, progressive metrics (reservations never counted as calls). Formulas: docs/REPORTING_METRIC_DEFINITIONS.md.
- **CSV exports:** /api/reports/export?type=calls|followups|leads|campaigns|agents with the same scope/filters, 10,000-row server cap, stable headers, quoting, and formula-injection guard. Permission reports.export.
- **Dashboard:** mock data deleted (lib/mock/dashboard.ts removed). Widgets now show persisted calls today, overdue follow-ups, upcoming follow-ups, recent calls, agent activity today, recent dispositions, and a 14-day total-calls chart (no invented connected split).
- **Reminders:** in-app derived counts/badges only. No worker exists, so no push/SMS/email/WhatsApp reminders are sent; the future worker requirement is documented in REPORTING_METRIC_DEFINITIONS.md.

## Verification (Stage 8 close)

- prisma validate + migrate status pass (7 migrations). tsc/lint/build pass.
- Tests: 184 passed (17 files), including 29 new Stage 8 tests (16 unit + 13 integration; labelled mock fixtures in the test DB only). No existing suite regressed.
- Browser (dev server, manager session): dashboard real-data widgets, /reports LAST_30 (overview + answer-rate — semantics), /follow-ups (counts, filters, create form), /call-history (filters, no overflow), and the follow-ups CSV export via /api/reports/export all verified. Agent and Super Admin browser passes were not repeated in this session.
- Browser verification by role is recorded in the final Stage 8 report.

Stopped before Stage 9 per instruction.

# Stage 7 — Progressive Dialer

**Status:** complete. Preview/queue mode fully working; real automatic calling stays disabled until Exotel is verified (see gates below). **No real progressive call was made — no Exotel credentials exist in this environment.**

## Architecture

- `lib/services/progressive/` — `progressive-rules-service` (pure eligibility/retry/config validation), `progressive-gate` (independent real-calling gate, persisted health only), `lead-selection-service` (non-locking preview query + strategy ORDER BY), `lead-reservation-service` (atomic reservation in a transaction with `FOR UPDATE SKIP LOCKED`, 5-minute TTL, safe expiry), `agent-readiness-service`, `progressive-session-service`, `progressive-call-service` (delegates to Stage 6 `initiateManualCall`/`submitDisposition` — no duplicate Exotel client, disposition or follow-up), `progressive-engine` (one-step `advanceSession` orchestrator + manager-scoped real-count monitoring), `progressive-config-service` (config + pause/resume execution), `index.ts` barrel.
- `lib/actions/progressive.ts` — Zod-validated server actions (session view, join/pause/resume/stop, next lead, call reserved lead, release, complete call, config, pause/resume execution). The actor always comes from the session; no client-supplied agent id is accepted.
- `components/dialer/progressive-panel.tsx` — agent panel on `/dialer`: mode badge (Preview vs Real calling), presence, session state, campaign select + Join, reserved-lead card with expiry, Get next lead / Call reserved lead / Release / Pause-Resume / Stop, disposition form when `DISPOSITION_REQUIRED`. Polls persisted state via `router.refresh` — no fabricated timer.
- `components/campaigns/progressive-controls.tsx` — manager configuration on the campaign detail **Progressive** tab: dialing mode, selection strategy, attempt/retry/pacing limits, agent-pause and telephony-ready toggles, plus pause/resume campaign execution. Agents cannot see this tab.

## Workflow

Manager configures progressives settings and activates the campaign → agent explicitly joins (never auto-AVAILABLE) → system verifies presence AVAILABLE + telephony readiness (`requireTelephonyReady`) → atomically reserves the next eligible lead → shows the lead → initiates a call only if every gate passes → waits for real provider events → agent dispositions → campaign lead progress updated → pacing delay, then next lead only when ready. The next lead is never selected while a call is active; one agent = one active call at a time.

## Lead selection and eligibility

Strategies: `FIFO`, `OLDEST_FIRST`, `NEWEST_FIRST`, `PRIORITY_FIRST`. **Round-robin is not implemented** (documented, not faked — the assignment model has no rotation state). Eligibility (checked in SQL and again in service): lead in campaign, campaign lead `QUEUED`/`IN_PROGRESS`, lead active and not soft-deleted, Indian mobile (`91` + 10 digits starting 6–9), not DND (`LeadStatus.DND`), attempts below `maxAttempts` and the optional daily per-lead limit, retry interval elapsed, `nextFollowUpAt` due, no active reservation, no active call, no other agent's active reservation, and lead visible to the agent via the existing `leadAccessWhere`. CRM-assigned ownership is never changed by a reservation.

## Reservation and locking

Selection runs inside a Prisma transaction: `SELECT ... FOR UPDATE SKIP LOCKED` over `CampaignLead` joined to the visible `Lead` scope, exclusion subqueries for active reservations/active calls, strategy ORDER BY, `LIMIT 1`. A partial unique index (`LeadReservation_active_unique` on `campaignLeadId WHERE status='ACTIVE'`) is the hard backstop. Double-click-safe: an agent with an existing active reservation gets that same reservation back. TTL is 5 minutes; expiry releases only reservations with no associated call; campaign pause/stop re-checks immediately before any initiation; the existing one-active-call-per-agent check in Stage 6 remains the final guard.

## Feature gates (all must pass before any automatic call)

1. `EXOTEL_PROGRESSIVE_CALLING_ENABLED=true` (Stage 7's own flag, default false), 2. Exotel credentials configured, 3. manual calling configured and enabled (`EXOTEL_MANUAL_CALLING_ENABLED`), 4. account verification (`EXOTEL_ACCOUNT_CALL_VERIFIED=true`, set by an administrator only after an actual successful real Exotel call — credentials never imply verification), 5. persisted provider health (`TelephonyProvider.lastHealthCheckOk`), 6. agent/campaign/session/reservation/DND/calling-window checks. Any failure ⇒ **PREVIEW mode**: leads are reserved and shown, the provider is never called. The UI distinguishes Preview / Queue-reservation / Real calling.

## Dispositions and retries

Reuses Stage 6 dispositions and `setNextFollowUp` (CALLBACK_REQUESTED). Outcomes: INTERESTED → campaign lead `QUEUED` (may retry after interval within limits, with follow-up if set); NOT_INTERESTED/CONVERTED → `COMPLETED` (no automatic retry); WRONG_NUMBER → `EXCLUDED`; NO_ANSWER/BUSY/NOT_REACHABLE → retry after the configured interval within attempt/daily limits; CALLBACK_REQUESTED → `IN_PROGRESS`, eligible again only at the callback time. DND/opt-out/unknown/unresolved states are never retried. Every attempt records a `ProgressiveAttemptHistory` row (disposition, retry delay, next eligible time, session id) — auditable retry history. No rapid retry loops; CRM lead status is never auto-changed.

## Monitoring

Campaign Progressive tab shows real persisted counts only: enrolled/available/on-call/waiting agents, reserved leads, calls initiated/completed/failed, leads awaiting disposition, retry-eligible leads, DND-blocked leads. Reserved leads are clearly distinguished from dialed leads; initiated from completed.

## Permissions and security

`progressive.view` (all roles), `progressive.configure` / `progressive.control` / `progressive.enroll` (Super Admin/Admin/Manager). Enforced server-side in services and actions; campaign/team/lead scope reuses the existing access services; out-of-scope ids return `NOT_FOUND`; audits for config, enrollment, pause/resume/stop, reservation, release, call initiation and failure. Phone numbers are masked in panels (last 4 digits only).

## Background processing / infrastructure requirement

There is **no persistent worker in Stage 7**: the engine is action-invoked (`advanceSession`, reservation expiry) and the agent drives it by clicking Next/Resume/Stop while polling persisted state. No in-memory timer/`setInterval` engine was built, and continuous unattended background dialing is **not claimed**. Production use behind `EXOTEL_PROGRESSIVE_CALLING_ENABLED` requires a persistent worker (e.g. Redis + BullMQ) invoking the same service functions idempotently, with campaign pause/stop re-checked immediately before initiation.

## Compliance limitations

A CRM or imported number is not proof of consent. TRAI/NDNC, consent, permitted calling hours and Exotel account requirements must be verified with Exotel and advisers before production use; this software guarantees no regulatory compliance.

## Verification

| Check | Result |
| --- | --- |
| `npx prisma validate` / `migrate status` | Pass; 6 migrations, schema up to date |
| `npx tsc --noEmit` | Pass |
| `npm run lint` | Pass (a tests-only unused-var warning was fixed) |
| `npx vitest run` | 155 passed (15 files), incl. 14 progressive unit + 15 progressive integration tests against a **labelled mock provider** (a mock pass is not proof of a real call) |
| `npm run build` | Pass (`/dialer` listed) |
| Browser checks | See Stage 7 report in the chat (agent preview reserve/release; manager Sales-A scope; no real call possible — no credentials) |

## Database

Migration `20261214120000_stage_7_progressive_dialer` (additive; generated by Prisma diff against the live DB, applied via psql + history row — same method as Stages 4–6; test DB via `migrate deploy`). New enums `ProgressiveSessionStatus` (READY, PAUSED, WAITING, LEAD_RESERVED, CALL_INITIATING, CALL_ACTIVE, DISPOSITION_REQUIRED, STOPPED, ERROR) and `LeadReservationStatus` (ACTIVE, RELEASED, EXPIRED, CONSUMED); `AuditAction` += 12 progressive actions; `CampaignRule` += dialing mode/selection strategy/pacing/agent columns; new models `ProgressiveSession`, `LeadReservation`, `ProgressiveAttempt` (+ `TelephonyCall`/`CampaignLead`/`Lead`/`User` relations). No existing models duplicated; Stage 6 tables untouched.

## Known limitations (Stage 7)

- No Exotel credentials in this environment: real-calling mode cannot be exercised or verified; preview mode is the working path. `EXOTEL_PROGRESSIVE_CALLING_ENABLED` and `EXOTEL_ACCOUNT_CALL_VERIFIED` stay false.
- No background worker: the agent must click Next/Resume; continuous unattended dialing needs the documented Redis/BullMQ worker.
- `ROUND_ROBIN` selection unsupported (no rotation state in the assignment model); predictive/power dialing out of scope.
- Reservation scope follows the existing lead-access scope (`assignedToId` or assigned team); leads assigned to teammates in the same team are visible to the joined agent by design of the existing scope.
- No REST hang-up, WebRTC, transfer, conferencing, IVR, recording playback, AI voice or WhatsApp — all out of scope per Stage 5/6 evidence.

**Stopped after Stage 7. Do not start Stage 8 without explicit instruction.**

---


---

# Stage 6 — Manual Dialer

## Architecture

- `lib/services/telephony/manual-call-service.ts` — the dialer domain service, reusing Stage 5 models (`TelephonyCall`, `TelephonyWebhookEvent`, `CallRecording`), the `TelephonyProvider` interface + Exotel adapter (`POST /v1/Accounts/{sid}/Calls/connect`), Stage 5 webhook processing (`processExotelWebhook`, idempotent / out-of-order safe / first-terminal-wins), `leadAccessWhere` / `requireLeadView`, phone normalisation (`lib/leads/phone.ts`), presence transitions, audit, and `setNextFollowUp`. Provider is injectable via service options so tests use a labelled mock; the default is the real Exotel adapter.
- `lib/actions/dialer.ts` — Zod-validated server actions (search, details, initiate, refresh, disposition). The actor always comes from the session; no client-supplied agent id is accepted.
- `app/(app)/dialer/page.tsx` (server) + `components/dialer/dialer-workspace.tsx` (client): agent identity + presence switcher, telephony gate banner, searchable lead selector, lead details panel, dial pad (India `+91` default), explicit **Call Now** with destination shown and confirmation, persisted call status with **Refresh status**, disposition form, and 15-second `router.refresh` polling while a call is active (persisted state only — no fabricated timer).
- `app/(app)/campaigns/[id]/page.tsx`: lead rows now offer “Call” (`/dialer?leadId=…&campaignId=…`) when the user holds `calls.dial`.

## Exotel flow (re-verified against developer.exotel.com, 14 Dec 2026)

Manual click-to-call uses the documented Voice v1 Connect Two Numbers form (`From` = configured agent number, `To` = destination in E.164, `CallerId`, `Record`, `StatusCallback` + events). Exotel dials the agent’s phone first, then bridges the customer and presents the caller ID — this is a **phone-bridge** call, never browser/WebRTC audio, and the UI labels it as such. A successful REST response stores the real `Call.Sid` and our status becomes QUEUED — never “Connected”. RINGING / IN_PROGRESS / COMPLETED / BUSY / NO_ANSWER / CANCELLED arrive only via StatusCallback webhooks or the Call Details API. Voice v1 has **no documented REST hang-up**, so there is deliberately no hang-up button; the UI explains the handset ends the call.

## Call-state mapping

Provider events map to the existing `TelephonyCallStatus` enum: INITIATING (record created, request in flight) → QUEUED (provider accepted, `Call.Sid` stored) → RINGING / IN_PROGRESS (callbacks / Call Details) → COMPLETED / BUSY / NO_ANSWER / CANCELLED (first terminal wins); FAILED only when the provider request itself errors or times out, with a sanitized `failureReason`. Duration is computed from provider timestamps only.

## Dispositions

Terminal calls only. Enum: INTERESTED, NOT_INTERESTED, CALLBACK_REQUESTED, NO_ANSWER, BUSY, WRONG_NUMBER, NOT_REACHABLE, CONVERTED, OTHER. Stored on the call with notes, submitter and timestamp; provider status is never overwritten and the CRM lead status is never auto-changed. Submission writes a `CALL_DISPOSITION` lead activity and `lastContactedAt`; CALLBACK_REQUESTED with a date-time reuses the existing follow-up system (`setNextFollowUp`). Initiation writes a `CALL_PLACED` activity. Audits: `CALL_INITIATED`, `CALL_INITIATION_FAILED`, `CALL_DISPOSITION_SUBMITTED`.

## Database

Migration `20261214070000_stage_6_manual_dialer` (additive; generated by Prisma diff against the live DB and applied via psql + migration-history row, same method as Stage 5; test DB via `migrate deploy`). `CallDisposition` enum added; `LeadActivityType` += CALL_PLACED, CALL_DISPOSITION; `AuditAction` += CALL_INITIATED, CALL_INITIATION_FAILED, CALL_DISPOSITION_SUBMITTED; `TelephonyCall` += `destinationNumber`, `disposition`, `dispositionNotes`, `dispositionById`, `dispositionAt` (+ relation/index). No models were duplicated.

## Permissions

`dialer.view`, `calls.dial`, `calls.viewOwn` (all roles); `calls.viewTeam` (+Super Admin/Admin/Manager); `calls.viewAll` (Super Admin/Admin); `calls.disposition` (all roles). Enforced in the service layer, not only the UI. Recent-call history is server-side scoped: Agent own, Manager team, Admin/Super Admin all; filters and pagination are server-side.

## Calling safeguards (checked before every call, in order)

Permission → presence must be AVAILABLE → telephony configured + `EXOTEL_MANUAL_CALLING_ENABLED=true` + caller ID / agent number / callback URL present → optional Asia/Kolkata calling window (`EXOTEL_CALLING_WINDOW_*`, unset = no check) → destination resolution with lead-scope and campaign-membership checks → DND (`LeadStatus.DND`; no opt-out column exists) → Indian-number validation → one active call per agent. Every initiation attempt is audited. A number in the CRM is never treated as consent; the UI carries a notice that consent, DND, calling hours and TRAI/DLT obligations must be verified with Exotel and advisers before production use — this app guarantees no TRAI compliance.

## Known limitations (Stage 6)

- No Exotel credentials exist in this environment, so no real API call or phone call has been made; the dialer shows NOT_CONFIGURED / CALLING DISABLED honestly. Browser WebRTC remains blocked on Exotel onboarding (Stage 5 matrix).
- No REST hang-up exists for Voice v1 (see above); no mute/hold/transfer/browser-audio controls.
- Indian numbers only (`+91`) in this stage; manual numbers are DND-checked only against leads inside the caller’s own scope, so nothing leaks outside scope.
- Status updates arrive by polling `router.refresh` (15 s while active) and Refresh status; no Socket.IO/Redis.

## Verification

| Check | Result |
| --- | --- |
| `npx prisma validate` / `migrate status` | Pass; 5 migrations, schema up to date |
| `npx tsc --noEmit` | Pass |
| `npm run lint` | Pass |
| `npx vitest run` | 126 passed (13 files) — includes 6 dialer unit + 17 dialer integration tests against a **mocked** provider (labelled mock; not proof of a real call) |
| `npm run build` | Pass (`/dialer` listed) |
| Browser checks | See report below |
| Real Exotel call | **Not performed — no credentials.** The complete guarded workflow blocks with NOT_CONFIGURED |

## Next

Stage 7 — only when explicitly instructed. Stopped after Stage 6.

---

# Stage 5 — Exotel Telephony Integration POC

## Capability verification

`docs/EXOTEL_CAPABILITY_MATRIX.md` records official-documentation evidence (developer.exotel.com, checked 2026-12-14) vs account findings. Summary:

- **Documented, not account-verified:** HTTP Basic auth (key/token), Voice v1 Connect Two Numbers, Voice v2/v3 CCM agent connect (v2 deprecated; needs dashboard co-workers + device ON), StatusCallback webhooks (form fields, `terminal`/`answered` events, 200 within 15s, up to 2 retries), recording via `Record=true` + temporary URL in callback/Call Details, Call Details v1/v3, error format, 200 req/min rate limit.
- **BLOCKED:** Browser WebRTC (IP-PSTN intermix) — requires explicit Exotel account-manager onboarding, provisioned SIP credentials, AppID/AppSecret, SDK. No evidence this account has it. Browser calling on our account is **not** verified and is never claimed in the UI.
- **NEEDS_CONFIRMATION:** Webhook signature (Exotel publishes **no HMAC**; documented controls are HTTPS + IP checks + validation + idempotency — we add an optional shared-secret check as defense in depth), REST hangup for Voice v1 (none documented), account concurrency caps.
- **Exact missing inputs:** API key/token/Account SID, account region host, an owned ExoPhone, a verified test number + agent From number, WebRTC enablement decision, webhook IP ranges, plan limits.

## Architecture

- `lib/telephony/types.ts` + `provider.ts` — provider-agnostic interface (health, initiate, details, normalize, verify).
- `lib/telephony/exotel/` — `config.ts` (server env validation), `auth.ts` (Basic header, constant-time secret compare), `client.ts` (Voice v1 connect + call details + health read; credentials in Authorization header only), `errors.ts` (sanitized errors, no raw bodies to browser), `normalizers.ts` (status/timestamp mapping, recording file-name reference only), `webhooks.ts` (optional shared-secret verification + Zod payload validation).
- `lib/services/telephony/` — status + health check + guarded test call (`telephony-service.ts`), agent readiness + logout cleanup (`agent-connection-service.ts`), persist-first idempotent webhook processing (`call-event-service.ts`).
- Routes: `GET /api/telephony/health` (session + `telephony.view`), `POST /api/telephony/webhooks/exotel` (public webhook, verified + validated + idempotent → 200).
- UI: `/settings/telephony` (Super Admin/Admin via `telephony.view`): provider status, per-variable set/missing (names only), last health check, webhook counts, own telephony readiness separate from presence, browser-calling/recording capability text, disabled-until-verified test call panel, setup steps, compliance notice. No fake connected state anywhere.

## Database

Migration `20261214060000_stage_5_telephony_poc` (additive, generated by Prisma diff against the live DB because the Stage 4 migration file had been amended after apply; applied with `prisma db execute` + migration row — no reset, no data loss; test DB migrated with `migrate deploy`). Models: `TelephonyProvider`, `AgentTelephonySession`, `TelephonyCall` (unique provider+call id), `TelephonyWebhookEvent` (unique provider+event id), `CallRecording` (reference only — no binaries, no stored signed URLs). Audit actions: `TELEPHONY_HEALTH_CHECKED`, `TELEPHONY_TEST_CALL_REQUESTED`, `TELEPHONY_TEST_CALL_FAILED`.

## Permissions

`telephony.view`, `telephony.manage`, `telephony.testCall` — Super Admin all; Admin all three; Manager/Agent none (settings page 404s; agents use the readiness service only, scoped to self/team).

## Behaviour

- Without credentials everything reports NOT_CONFIGURED honestly; health check writes the failed result + audit and never fabricates success.
- Test call requires permission + `EXOTEL_TEST_CALL_ENABLED=true` + caller ID + agent number + destination exactly equal to the configured `EXOTEL_TEST_NUMBER`. It creates a real INITIATED record, calls Exotel once, stores the real provider result, and audits. Currently impossible (no credentials) — by design.
- Webhook: unknown CallSid events are stored as IGNORED with no invented call row; duplicates are idempotent; first terminal state wins on out-of-order delivery; recording URLs reduce to a file-name reference.

## Verification

| Check | Result |
| --- | --- |
| `npx prisma validate` / `migrate status` | Pass; 4 migrations, schema up to date |
| `npx tsc --noEmit` | Pass |
| `npm run lint` | Pass |
| `npx vitest run` | 103 passed (11 files) — includes 15 telephony unit + 13 telephony integration tests |
| `npm run build` | Pass (`/settings/telephony`, `/api/telephony/health`, `/api/telephony/webhooks/exotel` listed) |
| Webhook live check (local fixtures, documented shape) | Missing CallSid → 400; valid fixture → 200 stored IGNORED (unknown call); duplicate → 200, still one row. **Not** a real Exotel delivery |
| Browser — Super Admin | `/settings/telephony` shows NOT CONFIGURED with the three missing variable names; health check click records the honest failure (`TELEPHONY_HEALTH_CHECKED` audit row verified in DB); test call panel disabled |
| Browser — Manager | Direct `/settings/telephony` URL returns 404 |
| Real Exotel account test | **Not performed — no credentials exist.** A mocked/fixture test is not proof of Exotel integration |

## Known limitations (Stage 5)

- No browser/WebRTC calling, no CCM device lifecycle, no REST hangup — all blocked on account verification (see capability matrix).
- Recording retrieval/download to private storage is deferred until a real call proves URL lifetime on this account.
- Webhook source-IP allowlisting needs Exotel's current IP ranges from support.

## Next

Stage 6 — only when explicitly instructed, and only after real Exotel credentials pass the health check. Stopped after Stage 5.

---

# Stage 4 — Completed

## Database models

Migration: `20261214044958_stage_4_campaigns` (additive; Stage 2/3 migrations untouched). Partial unique indexes appended for active associations: `CampaignAgent_active_unique`, `CampaignTeam_active_unique`, `CampaignLead_active_unique`.

Models added: `Campaign`, `CampaignAgent`, `CampaignTeam`, `CampaignLead`, `CampaignRule`, `CampaignSchedule`, `CallingScript`.

Enums: `CampaignType` (INBOUND/OUTBOUND/CALLBACK/FOLLOW_UP/CUSTOM), `CampaignStatus` (DRAFT/SCHEDULED/ACTIVE/PAUSED/COMPLETED/ARCHIVED), `CampaignPriority` (LOW/MEDIUM/HIGH/URGENT), `CampaignLeadStatus` (QUEUED/IN_PROGRESS/COMPLETED/SKIPPED/EXCLUDED), `LeadPriorityMode` (FIFO/PRIORITY_FIRST/RECENT_FIRST). `AuditAction` extended with 18 campaign actions. `CampaignLead.removedById` is a plain UUID column (no relation).

## Permissions

Central permissions in `lib/auth/permissions.ts`: `campaigns.view`, `campaigns.manage` (kept), plus `campaigns.viewAll`, `campaigns.viewTeam`, `campaigns.viewAssigned`, `campaigns.create`, `campaigns.edit`, `campaigns.activate`, `campaigns.assignAgents`, `campaigns.assignLeads`, `campaigns.manageRules`, `campaigns.manageScripts`.

| Role | Campaign access |
| --- | --- |
| Super Admin | All campaigns; all permissions |
| Admin | All campaigns; all permissions except `viewTeam`/`viewAssigned` |
| Manager | Campaigns assigned to a team they manage (`viewTeam`); assign own-team agents/leads; no cross-team access |
| Agent | Only campaigns where actively assigned (`viewAssigned`); view active script and own campaign leads; no create/edit/activate/configure |

Scope is enforced in Prisma `where` clauses (`campaignAccessWhere`); out-of-scope campaign ids return NOT_FOUND (no IDOR leak). Managers cannot assign teams/agents outside their teams; inactive users/teams are rejected.

## Routes

| Route | State |
| --- | --- |
| `/campaigns` | Counts (total/active/paused/draft), search, status/type/priority/date filters, server pagination/sorting |
| `/campaigns/new` | 6-step wizard: basic → leads → teams/agents → rules → schedule → review (Save as Draft / Schedule / Create and Activate). Duplicate code rejected server-side; DND excluded by default; select-all-matching supported |
| `/campaigns/[id]` | Header + lifecycle actions, metrics, tabs: Overview, Leads, Agents, Teams, Calling Script, Rules & Schedule, Activity. Agents see Overview/Leads/Calling Script only |
| `/campaigns/[id]/edit` | Edit basic details (403→404 without `campaigns.edit`) |
| `GET /api/campaigns/lead-candidates` | Session + permission checked lead candidates for the wizard |

## Behaviour

- **Lifecycle** (server-enforced): `DRAFT→SCHEDULED`, `DRAFT→ACTIVE`, `SCHEDULED→ACTIVE`, `SCHEDULED→PAUSED`, `ACTIVE→PAUSED`, `PAUSED→ACTIVE`, `ACTIVE→COMPLETED`, `PAUSED→COMPLETED`, `COMPLETED→ARCHIVED`. ARCHIVED is terminal. Activation requires ≥1 eligible (QUEUED/IN_PROGRESS, active) campaign lead and ≥1 assigned team or agent. Activation changes state only — no calls, jobs or distribution.
- **Creation is transactional** (campaign + rule + schedules + teams + agents + leads in one transaction); failures roll back with no partial campaign.
- **Campaign leads**: status separate from CRM status; duplicate active associations prevented (service + partial unique index); DND rejected when `respectDoNotCall` is on; removal is soft (`isActive=false`, history kept) and never deletes the CRM lead; CRM assignments are never changed by campaign operations.
- **Assignments**: `CampaignAgent`/`CampaignTeam` soft-removal with history preserved; re-assignment reactivates the historical row.
- **Rules/schedule**: validated server-side (maxAttempts 1–20, retry 1–10080 min, priority modes, IANA timezone, schedule end>start). Default timezone `Asia/Kolkata`. Configuration only — nothing dials.
- **Scripts**: immutable versions, unique per campaign+version; editing creates a new version; single active version enforced in a transaction; agents view the active version only.
- **Audit**: every campaign event recorded via the existing audit system (created/updated/scheduled/activated/paused/completed/archived, leads/agents/teams added/removed, rules/schedule/script changes). No secrets logged.

## Dashboard

Role-scoped campaign panel added (`getCampaignDashboardStats`): active campaigns, scheduled campaigns, total campaign leads, campaigns by status. No fake call data; Stage 1 calling panels remain labelled sample data.

## Verification

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | Pass (exit 0) |
| `npm run lint` | Pass |
| `npx vitest run` | 75 passed (9 files) — includes 9 campaign unit + 6 campaign integration tests |
| `npm run build` | Pass |
| Browser — Super Admin | `/campaigns` lists both seeded campaigns; detail page renders header/metrics/tabs; wizard duplicate-code submit rejected with “already exists” and no campaign created |
| Browser — Agent (`agent01`) | Sees only the assigned Sales A campaign; active script visible on the Calling Script tab; direct `/campaigns/new` URL returns 404 |
| Browser — Manager (`manager.a`) | Sees only the Sales A campaign; direct URL to the Sales B campaign returns 404 |

## Seed

Idempotent sample campaigns added: `CMP-SALES-A-OUTBOUND` (ACTIVE, Sales A, agent01, 4 leads, rule + Mon–Fri schedule + active script) and `CMP-SALES-B-DRAFT` (DRAFT, Sales B, agent11, 3 leads). Re-running the seed does not duplicate them.

## Known limitations (Stage 4)

- Campaign-lead row actions (status/priority/remove) require `campaigns.assignLeads`; agents view campaign leads read-only.
- Schedules are configuration only; no scheduler worker performs automatic activation (by design — later stage).
- `getPageTitle` covers campaign detail/edit routes; no mobile-width pass for new screens.

## Next

Stage 5 — only when explicitly instructed. Stopped after Stage 4.

---

# Stage 3 — Completed

## Database models

Migration: `20261213164322_stage_3_crm_leads` (additive; Stage 2 migration untouched)

Models added: `LeadSource`, `Lead`, `LeadSequence`, `LeadAssignment`, `LeadStatusHistory`, `LeadNote`, `LeadActivity`, `LeadTag`, `LeadTagAssignment`, `LeadImport`, `LeadImportRow`, `LeadDuplicateMatch`.

Enums: `LeadStatus`, `LeadPriority`, `LeadActivityType`, `LeadImportStatus`, `LeadImportRowStatus`, `DuplicateStrategy`, `DuplicateReason`, `DuplicateDecision`. `AuditAction` extended with lead actions.

## Permissions

Central permissions in `lib/auth/permissions.ts`: `leads.viewAll`, `leads.viewTeam`, `leads.viewAssigned`, `leads.create`, `leads.edit`, `leads.editAssigned`, `leads.assign`, `leads.archive`, `leads.import`, `leads.manageSources`, `leads.manageTags`, `leads.tag`, `leads.export`.

| Role | Lead access |
| --- | --- |
| Super Admin | All leads; all lead permissions |
| Admin | All leads; all lead permissions except Super-Admin-only management |
| Manager | Leads assigned to a team they manage; create/edit/assign/tag/export within scope; no import; no source/tag master data |
| Agent | Only leads assigned to them; edit assigned leads (status excludes CONVERTED/LOST), no create/import/assign/archive |

## Routes

| Route | State |
| --- | --- |
| `/leads` | Server-side search, filters, sorting, pagination, bulk selection |
| `/leads/new` | Create form with server duplicate check and explicit override |
| `/leads/[id]` | Detail, assignment, status/priority/follow-up, tags, notes, activity timeline |
| `/leads/[id]/edit` | Edit form with role field allowlist |
| `/leads/sources` | Source CRUD, activate/deactivate (Admin/Super Admin) |
| `/leads/tags` | Tag CRUD, activate/deactivate (Admin/Super Admin) |
| `/leads/import` | CSV/XLSX upload wizard: parse → map → validate → process |
| `/leads/import/[id]` | Import report with problem rows |
| `POST /api/leads/import/parse` | Authenticated parse route (leads.import) |
| `GET /api/leads/imports/[id]/errors` | Authenticated error CSV download |

## Behaviour

- Phone normalisation (`+91`, `0`, spaces stripped; E.164-like key). Human-readable `LD-000001` from singleton `LeadSequence`.
- PostgreSQL advisory lock `hashtext('lead-phone:<normalized>')` in the create transaction; duplicate recheck inside the lock. Different countries stay distinct.
- Assignment history, status history, notes and activity timeline are append-only; archive is `deletedAt`, never destructive delete.
- Import: custom CSV parser (quotes/BOM) + `exceljs`; `.xls` rejected. Rows persisted first, processed in chunks of 25, one transaction per row, idempotent via row status claim. Default duplicate strategy `SKIP`.
- CRM assignments are never changed by campaign logic in Stage 4; campaign lead status is separate from CRM lead status.

## Dashboard

Live role-scoped lead KPIs (`lib/services/leads/leads.ts` → `getLeadDashboardStats`): total, new, interested, follow-up pending, by status, by source. Stage 1 calling panels remain labelled sample data.

## Verification

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | Pass (exit 0) |
| `npm run lint` | Pass |
| `npx vitest run` | 60 passed (7 files) at Stage 3 close (75 passed after Stage 4 tests were added) |
| Browser — Manager | `manager.a@arthovista.test` sees 6 Sales A leads only; Sales B lead `LD-000007` URL returns 404 (no leak) |
| Browser — Super Admin | `/leads/sources` lists 10 sources; `/leads/tags` lists 7 tags; error CSV download 200 with FAILED row; XLSX browser import completed (1 imported, 1 invalid flagged) |

## Seed

10 sources, 7 tags, 18 sample leads (including one DND lead, Ritika Sen, Sales B). Dev password `ArthoVista!Dev2026`.

## Known limitations (Stage 3)

- Import error rows for invalid rows show name/phone as `—` (normalized data is null for invalid rows).
- No mobile-width or screen-reader pass for new screens.

## Next

Stage 4 — Campaign Management (this session), then stop.

---

# Earlier stages (summary)

## Stage 1 — Foundation
Design system (`DESIGN.md`), application shell, dashboard sample panels, placeholder routes. No calling simulated.

## Stage 2 — Auth, RBAC, users, teams, presence
PostgreSQL + Prisma 7.10.1 (`@prisma/adapter-pg`), migration `20261213153950_stage_2_auth_rbac_teams`. Custom database sessions (Argon2id, HMAC-hashed 32-byte tokens, HTTP-only SameSite=Lax, 7-day, max 5 sessions). Central permission matrix; Admins manage only Manager/Agent accounts; last active Super Admin protected; self-management blocked.

- `/team/users`, `/team/users/[id]`: user CRUD, role/status filters, activation, password reset.
- `/team`, `/team/[id]`: team CRUD, manager assignment, one primary team per agent (`TeamMember.userId` unique).
- Presence: `OFFLINE/AVAILABLE/ON_CALL/WRAP_UP/BREAK/PAUSED`, server-validated transitions, 60-second heartbeats, append-only `AgentStatusEvent` history; logout/deactivation force offline.
- Audit: logins, user/team changes, role/password events. No secrets logged.
- Cache Components disabled (authenticated layout reads cookies every request).

Accounts: `superadmin@arthovista.test`, `admin@arthovista.test`, `manager.a@arthovista.test` (Sales A), `manager.b@arthovista.test` (Sales B), `agent01…agent30@arthovista.test` (1–10 Sales A, 11–20 Sales B, 21–25 Sales C). Password `ArthoVista!Dev2026`.

# Stage 9 — Production Hardening, Security, Deployment & Operational Readiness

**Status:** complete (application side). Plan: `docs/plans/stage-9-production-hardening.md`. Deployment: `docs/PRODUCTION_DEPLOYMENT.md`. Go-live: `docs/GO_LIVE_CHECKLIST.md`. **No real Exotel call was made and telephony is NOT production-verified** — all Exotel flags remain `false` and no credentials exist in this environment.

## What shipped

- **Security headers/CSP** (`lib/security/headers.ts`, wired in `next.config.ts`): nosniff, `X-Frame-Options: DENY`, strict referrer, permissions policy, HSTS in production, CSP with `frame-ancestors 'none'` (`unsafe-eval` outside production only). Verified by curl + browser on the production build: Reports page renders with zero console errors; headers present on `/login` and `/api/health`.
- **Structured logging** (`lib/observability/logger.ts`): one JSON line per event with level/event/correlationId and key-name redaction (password/token/secret/authorization/phone/apiKey...), 300-char truncation. The 4 ad-hoc `console.error` sites (login/logout/audit) now log event names + error names only.
- **Rate limiting** (`lib/auth/rate-limit.ts`): DB-backed login limits unchanged (5/email + 25/IP per 15 min). New in-process fixed-window limits: import 10/h/user, export 20/h/user, dial 60/h/user, heartbeat 120/min/user, webhook 300/min/IP → HTTP 429 + Retry-After. Honest limitation: single-process assumption, documented.
- **Webhook hardening**: 64 KiB Content-Length cap → 413 before parsing (verified live), 64-field form cap, correlation-id logging on rate-limit/processing failure. Existing optional shared-secret, Zod caps, persist-then-process idempotency and first-terminal-wins unchanged.
- **Env validation** (`lib/env.ts`): startup fails naming variables only (`DATABASE_URL`, `AUTH_SECRET` ≥32); missing Exotel keys are warnings so preview mode still boots. `DATABASE_POOL_MAX` added to the pg pool (default 10).
- **Export audit**: every successful CSV export writes a `REPORT_EXPORTED` audit row (new additive enum value, migration `20261214140000_stage_9_audit_actions`; 8 migrations total, dev + test DBs applied, data preserved).
- **Progressive safety fixes**: `initiateProgressiveCall` now rejects PAUSED/STOPPED/ERROR sessions before any gate/provider path (tested with a counting mock provider: 0 calls). Reservation release/expiry updates are status-guarded (`status:"ACTIVE"`) so a concurrent consume is never overwritten.
- **Maintenance worker** (`lib/services/maintenance/`, `scripts/worker.ts`, `npm run worker`): separate persistent process, refuses to start without `WORKER_ENABLED=true`, jittered interval, graceful SIGTERM/SIGINT, structured logs. Sweep = expire stale reservations + offline stale presence (>5 min heartbeat) + delete expired sessions + prune >30d login attempts + derived overdue-follow-up count (read-only) + stuck-webhook count (no auto-reprocess). **Never dials, never reserves, never sends reminders.** Redis/BullMQ deliberately not adopted (no dependency, no server configured; jobs are idempotent SQL sweeps) — rationale in TECHNICAL_DECISIONS §15. **Verified live locally**: ran against the dev DB for two sweeps (`maintenance_sweep_done` JSON lines), then stopped. It is not running in any production anywhere.
- **Health endpoints**: new public `GET /api/health` (200 db up / 503 db down, telephony configured+ready booleans, worker configured/not_configured from env only — no secrets, no topology). Existing admin `/api/telephony/health` unchanged.
- **Performance**: hot-filter indexes already present (verified); no N+1 fix was needed in services. `scripts/load-test.mjs` added as a reproducible local smoke probe. **Load-test verdict: NOT RUN to completion in this session** — the probe script exists and is documented, but no 30-concurrent run was executed against the production build, so no capacity claim is made. (The manager browser session itself served dashboard/reports fine under the production build; that is not a load test.)

## Verification (Stage 9 close)

- `npx prisma validate` pass; `npx prisma migrate status` up to date (8 migrations). `npx tsc --noEmit` pass. `npm run lint` clean. `npm run build` pass.
- Tests: **197 passed (19 files)**, including 13 new Stage 9 tests (9 unit: headers/CSP, redaction, correlation ids, env validation, rate-limit windows; 4 integration: sweep cleanup+idempotency with zero calls created, paused-session initiate blocked with 0 mock-provider calls, export audit row, health payload states). Baseline was 184; +13, no regressions.
- Live checks on the production build (`next start` on 127.0.0.1:3000, then stopped): `/api/health` 200 `{status:"ok",db:"up",telephony:{configured:false,...},worker:"not_configured"}`; security headers on `/login`; oversized webhook POST → 413; unauthenticated export → 401.
- Browser (manager session, production build): `/reports?preset=TODAY` rendered fully with **zero console errors** under the new CSP; 390px-wide smoke on Reports passed.
- **Dashboard wart RESOLVED (Final Production Verification, 2026-12-14):** root cause was the segment streaming swap never running in the packaged Chromium for the only page with a `loading.tsx` boundary; server sent complete data. Fix: removed `app/(app)/dashboard/loading.tsx`. Verified on a clean production build for all four roles (12/12 widgets, no fallback, 0 console errors) plus a 30-agent authenticated load run (3,494 requests, 0 errors, p95 704 ms) and a real pg_dump→scratch-restore with matching row counts. Full evidence: `docs/GO_LIVE_CHECKLIST.md`. One minor FAIL found: `POST /api/presence/heartbeat` lacks an Origin check (fix before go-live).
- Worker: verified locally for 2 sweeps + clean startup refusal without `WORKER_ENABLED`. Not externally verified in any deployed environment.

## Classification of Stage 9 deliverables

- Implemented and tested: headers/CSP, logger+redaction, rate limits, webhook caps, env validation, export audit, progressive/session + reservation-guard fixes, health endpoint, migration 8.
- Implemented, not externally verified: maintenance worker (verified locally only; not deployed), deployment architecture (documented; no host provisioned).
- Documented, not implemented: automated backups (pg_dump procedure only), external uptime/log alerting, load-test execution at 30 concurrency (script provided, run not completed), Redis/BullMQ (rejected with rationale).
- Blocked by external dependency: all Exotel go-live items (no account/credentials/caller ID/webhook verification/concurrency confirmation/real test call). Telephony readiness remains **false**.

Stopped after Stage 9 per instruction. No Stage 10 started.

## Stage 10 — Call recording (added)

- Recording for manual and progressive outbound calls behind `EXOTEL_RECORDING_ENABLED` and private storage; both flows use the same initiation path.
- Lifecycle: `NOT_AVAILABLE`, `PENDING`, `PROCESSING`, `AVAILABLE`, `FAILED`, `DELETED` (legacy `EXPIRED` only). A row becomes `AVAILABLE` only after the worker downloads the provider audio, validates the host, and stores it privately.
- Migration `20261214160000_stage_10_call_recording` is additive: enum values, recording metadata columns, two indexes, five audit actions. 9 migrations applied.
- Playback/download: `GET /api/recordings/[id]`, `/playback`, `/download`. Server-side role + call scope, signed URL (default 300 s), audit on every grant. Agents can play own calls; managers team + self; Admin/Super Admin all; download permission excludes agents.
- UI: recording column in `/call-history`, recording panel with player/download on `/call-history/[id]`; honest states for pending/processing/failed/deleted/not available.
- Worker: bounded recording ingest (5 attempts with backoff) plus retention purge; both no-op when unconfigured.
- Not done: real Exotel recording verification, legal hold, delete UI, browser playback automation.

## Stage 11 — Editable telephony settings (added)

- `/settings/telephony` is now editable for authorized administrators instead of read-only environment status.
- New `TelephonySetting` model (groups `EXOTEL`, `CALLING`, `RECORDING`, `STORAGE`) with additive migration `20261214170000_stage_11_telephony_settings`. Secrets use AES-256-GCM with `SETTINGS_ENCRYPTION_KEY`; plaintext is never stored or returned.
- Precedence is explicit: a set environment variable locks the field and wins; otherwise the database value applies; then the field default. Safety flags cannot be overridden by a database row.
- New APIs: `GET`/`PATCH /api/settings/telephony`, `GET /health`, `POST /test-exotel`, `/test-storage`, `/recording`, `/calling`. Zod validation, RBAC, no-store, audit, and a 10/minute connection-test limit.
- Permissions added: `telephony.credentials` and `telephony.recording` (SUPER_ADMIN only). ADMIN keeps operational calling edits and the health view; MANAGER and AGENT get 404 on the page and 403 on the APIs.
- Activation is a separate confirmed action. Calling needs credentials, caller ID, agent number, webhook, both calling hours and a passed connection test. Recording additionally needs Exotel recording confirmation, private storage, a passed storage probe, recorded compliance approval and a verified real recording.
- Existing safety gates are unchanged and still run per call: DND, lead scope, presence requirement, telephony readiness (optional), campaign enrollment, calling window, one active call per agent. A new workspace concurrent-call cap (default 20) adds to the one-call rule.
- Integration health shows Unknown / Not available for checks that never ran. Worker status is reported Unknown because no heartbeat is stored.
- Tests: 14 unit + 19 integration added (authorization, encryption, masking, env locking, activation blockers, mocked Exotel and storage tests, audit without secrets).
- Not done: real Exotel connection test, real S3 probe, real recorded-call activation, worker heartbeat.

## Stage 12 — Multi-provider recording storage adapter (added)

- `lib/recordings/storage/` adds a provider abstraction: types, config resolution with HTTPS/public-host endpoint validation, shared S3-compatible SigV4 driver with structured connection probe, AWS S3 / Cloudflare R2 / Backblaze B2 / Wasabi adapters, and a factory. `lib/recordings/s3-storage.ts` remains a backward-compatible re-export.
- `RECORDING_STORAGE_PROVIDER` accepts `s3`, `r2`, `backblaze` and `wasabi`. Existing `s3` configuration, keys and `CallRecording.storageProvider` values remain valid; no database migration was needed.
- New recordings use the active provider. Playback, download and retention resolve the provider stored on each recording row; old-provider configuration is required while old recordings exist; missing old-provider configuration gives a clear error and never looks in the new provider. No automatic migration or metadata rewrite.
- `/settings/telephony` Recording tab adds a provider selector, provider-specific fields, active provider display, last test result and safe failure reason. Secrets stay encrypted, masked as "Saved — hidden", and never returned. Changing provider or any storage field voids storage verification, last test result and the real-recording attestation.
- Ingest now verifies the uploaded object with HEAD before marking a recording AVAILABLE; retry behavior and lifecycle are otherwise unchanged.
- Verification (local only): typecheck, lint, Prisma validate/migrate status, full test suite and production build. New tests use mocked HTTP responses only; no real cloud provider was contacted and no real storage probe was run.

