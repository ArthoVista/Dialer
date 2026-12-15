# Stage 6 — Manual Dialer Implementation Plan

Date: 2026-12-14
Source of truth: `project.md` (not modified). Prior stages 1–5 complete.

## 0. Verified facts this stage builds on

- Exotel Voice v1 `POST /v1/Accounts/{sid}/Calls/connect` (form: `From`, `To`, `CallerId`, `Record`, `StatusCallback`, `StatusCallbackEvents[]`, `CustomField`) is documented at developer.exotel.com. It dials `From` (agent phone) first, then bridges `To` (customer). This is a **phone-bridge call**, not browser audio.
- Existing server client `lib/telephony/exotel/client.ts` already implements Connect + Call Details with Basic auth. No new provider logic is needed.
- **No documented REST hang-up for Voice v1** (capability matrix row 7). The dialer must not show a hang-up button that does nothing; it explains the handset ends the call.
- StatusCallback webhooks + idempotent processing already exist (Stage 5). Reuse them.
- No `EXOTEL_*` credentials exist in `.env`. Every call path must fail honestly with `NOT_CONFIGURED` until an administrator configures the account. No fake provider responses, no simulated CONNECTED.
- Phone normalization exists: `lib/leads/phone.ts` `normalizePhone` (India default, `+91`).
- Lead visibility: `lib/services/leads/access.ts` `leadAccessWhere` / `requireLeadView`. Reuse; never re-filter in the browser.
- DND in this schema is `LeadStatus.DND`. There is no separate opt-out column.
- Follow-up scheduling exists: `setNextFollowUp` in `lib/services/leads/leads.ts` (updates `Lead.nextFollowUpAt` + activity + audit). Reuse for callback dispositions; do not build a second system.
- Presence exists: `getOrCreatePresence` / `changePresence` in `lib/services/presence.ts`. Required state to dial: `AVAILABLE`.

## 1. Database (additive migration only)

All additive. Generate with `prisma migrate diff` from the live DB (Stage 5 method), apply with `prisma db execute` + migration-history row. Never reset.

- New enum `CallDisposition`: INTERESTED, NOT_INTERESTED, CALLBACK_REQUESTED, NO_ANSWER, BUSY, WRONG_NUMBER, NOT_REACHABLE, CONVERTED, OTHER.
- `LeadActivityType` += `CALL_PLACED`, `CALL_DISPOSITION`.
- `AuditAction` += `CALL_INITIATED`, `CALL_INITIATION_FAILED`, `CALL_DISPOSITION_SUBMITTED`.
- `TelephonyCall` += `disposition CallDisposition?`, `dispositionNotes String? @db.VarChar(2000)`, `dispositionById String? @db.Uuid`, `dispositionAt DateTime?`, `destinationNumber String? @db.VarChar(20)` (normalized digits; needed to show manual-dial history; never written to logs).
- Relations on `User`: `callDispositions TelephonyCall[] @relation("TelephonyCallDisposition")`; `TelephonyCall.dispositionBy` relation.
- Indexes: `@@index([disposition])` optional; existing `[agentId, createdAt]` covers history.

## 2. Configuration

Server env only, validated as names (never values shown/logged):

- Reuse: `EXOTEL_API_KEY`, `EXOTEL_API_TOKEN`, `EXOTEL_ACCOUNT_SID`, `EXOTEL_SUBDOMAIN`, `EXOTEL_CALLER_ID`, `EXOTEL_AGENT_FROM_NUMBER`, `EXOTEL_WEBHOOK_URL` (with existing `NEXT_PUBLIC_APP_URL`/`APP_URL` fallback).
- New gate: `EXOTEL_MANUAL_CALLING_ENABLED=false` — production calling stays off until account verification. Independent of the Stage 5 test-call flag.
- Optional calling window: `EXOTEL_CALLING_WINDOW_START_HOUR`, `EXOTEL_CALLING_WINDOW_END_HOUR` (Asia/Kolkata, 0–23). Unset = no window check. Pure helper `isWithinCallingWindow` (unit-tested).
- Extend `getExotelConfigStatus` with `manualCallingEnabled`, window fields. Update `.env.example` (placeholders only).

## 3. Permissions

Add to `PERMISSIONS` and map:

- `dialer.view` — SUPER_ADMIN, ADMIN, MANAGER, AGENT.
- `calls.dial` — SUPER_ADMIN, ADMIN, MANAGER, AGENT.
- `calls.viewOwn` — all four roles.
- `calls.viewTeam` — SUPER_ADMIN, ADMIN, MANAGER.
- `calls.viewAll` — SUPER_ADMIN, ADMIN.
- `calls.disposition` — all four roles.

Enforcement lives in services, never only in UI. The acting agent is always `actor.id` from the session; client input may not carry an agent id.

## 4. Service layer — `lib/services/telephony/manual-call-service.ts`

Provider adapter is injectable (`opts.provider`) so tests use a labelled mock. Default: `getTelephonyProvider()`.

### `getDialerWorkspace(actor)`
Returns: presence, telephony gate view (configured, manualCallingEnabled, callerIdConfigured, agentFromConfigured, callbackConfigured, missing variable names, window state), caller's active call (non-terminal), and capability flags (`phoneBridge: true`, `hangupSupported: false`, `browserCalling: false`).

### `searchDialerLeads(actor, query)`
`leadAccessWhere(actor)` + `deletedAt: null` + name/email/company/phone match, max 20, minimal fields (id, fullName, phone display, companyName, status, assignedTo name, lastContactedAt). Out-of-scope leads are invisible, not errors.

### `getDialerLeadDetails(actor, leadId)`
`requireLeadView` (NOT_FOUND for out-of-scope), plus source name, assigned agent name, latest 3 notes, and previous calls for this lead filtered by the caller's call-history scope.

### `initiateManualCall(actor, input, ip?)`
Input: `{ leadId?, campaignId?, destinationNumber?, useAlternatePhone? }` (Zod-checked in the action; re-validated here).

Guard order (each failure writes a `CALL_INITIATION_FAILED` audit with a safe reason code, never phone numbers, then throws a sanitized `AppError`):

1. `calls.dial` permission.
2. Presence must be `AVAILABLE`.
3. Configured credentials, else `NOT_CONFIGURED` message naming missing variables.
4. `EXOTEL_MANUAL_CALLING_ENABLED=true`, else disabled message.
5. `EXOTEL_CALLER_ID` set; `EXOTEL_AGENT_FROM_NUMBER` set; callback URL resolvable.
6. Calling window (if configured) includes now (Asia/Kolkata).
7. Destination:
   - With `leadId`: `requireLeadView`; reject archived; reject `LeadStatus.DND`; destination = lead phone or alternate when requested.
   - With `campaignId` (requires lead): campaign-lead row must exist, be active, not removed; campaign access checked with existing campaign scope rules. Campaign never bypasses lead scope (lead check runs first). No auto-distribution, no next-lead dialing.
   - Manual number: `normalizePhone`; reject if it matches the normalized phone of a `DND` lead inside the caller's lead scope (no leak outside scope).
   - Indian numbers only in Stage 6 (normalized must start `91`).
8. One active call per agent: any non-terminal call (`INITIATED, QUEUED, RINGING, IN_PROGRESS, ANSWERED, UNKNOWN`) blocks a new initiation.
9. Create `TelephonyCall` row: INITIATED, agent = actor, initiator = actor, lead/campaign as resolved, `destinationNumber` normalized digits, `isTestCall=false`.
10. `provider.initiateCall({ from: agentFrom, to: +digits, callerId, record: false, statusCallbackUrl, customField: call.id })`.
    - Success: store `providerCallId`, mapped status; audit `CALL_INITIATED`. Return call view. UI must say "provider accepted the request", never "connected".
    - `ProviderError`/timeout/any throw: call → FAILED with sanitized `failureReason`, audit `CALL_INITIATION_FAILED`, throw safe error. No raw provider body reaches the browser.

### `refreshCallStatus(actor, callId)`
Scoped fetch; if the call has a provider id and is non-terminal, call `getCallDetails` and apply updates unless the stored state is already terminal (first terminal state wins, consistent with webhooks). Returns the call view. This is the one supported control besides handset hang-up.

### `submitDisposition(actor, callId, { disposition, notes, callbackAt? }, ip?)`
- `calls.disposition` permission; scoped fetch (NOT_FOUND outside scope).
- Call must be terminal (COMPLETED, FAILED, BUSY, NO_ANSWER, CANCELED), else INVALID.
- Transaction: set disposition fields + `dispositionById/At`; if lead linked: `lastContactedAt = now`, add `LeadActivity` type `CALL_DISPOSITION` (summary carries disposition label + call id prefix, no phone).
- If `CALLBACK_REQUESTED` and `callbackAt` given: reuse `setNextFollowUp(actor, leadId, callbackAtISO, ip)` (validates future date, own audit/activity). No duplicate follow-up system.
- Audit `CALL_DISPOSITION_SUBMITTED`. Provider status and CRM lead status are never overwritten by a disposition.

### `listCallHistory(actor, { page, pageSize, status?, disposition?, q?, from?, to? })`
Server-side scope via `callAccessWhere(actor)`:
- `calls.viewAll` → all calls.
- `calls.viewTeam` → own calls + calls of members of teams the actor manages.
- else own calls only.
Filters + pagination (pageSize clamped 1–50). Returns `{ items, total, page, pageSize }` with lead name/company, agent name, campaign name/code, status, disposition, duration.

### `getCallForActor(actor, callId)` / `callAccessWhere(actor)` (exported for tests and webhook reuse checks)
Scoped fetch; NOT_FOUND outside scope (IDOR-safe).

## 5. Webhooks

Reuse `processExotelWebhook` unchanged. Confirm: callbacks update the call by `providerCallId`; duplicates idempotent; first terminal wins; unknown ids create no call rows; duration from provider timestamps only. No UI timer is fabricated from local clocks.

## 6. Actions — `lib/actions/dialer.ts`

Zod schemas, session actor from `requireSession`, rate limiting on initiation (existing util if present), errors mapped through shared `handleActionError`. Actions: `searchDialerLeadsAction`, `getDialerLeadAction`, `initiateManualCallAction`, `refreshDialerCallAction`, `submitDispositionAction`. No action accepts an agent id.

## 7. UI — `/dialer`

Server page (`app/(app)/dialer/page.tsx`): requires `dialer.view`; loads workspace + first history page from searchParams (`status`, `disposition`, `page`, `q`).
Accepts `?leadId=&campaignId=` preselection from campaign pages (validated again server-side at call time).

Client workspace (`components/dialer/dialer-workspace.tsx`):

- Header: agent identity, presence badge + presence switcher (existing action), telephony readiness badge (NOT CONFIGURED / DISABLED / READY — names only).
- Left column: lead search (debounced server action) with results showing name, phone, company, CRM status, assigned agent, last contacted; manual-number mode.
- Center: selected lead panel (phone, alternate, email, company, source, status, assignee, latest notes, previous scoped calls) or manual entry; dial pad (0–9, backspace, clear) with `+91` chip; editable number display prefilled from the selected lead.
- Call block: destination shown plainly, explicit confirm step for **Call Now** (prevents accidental/double calls; button locks while submitting). Disabled with reasons when: not configured, gate disabled, agent endpoint missing, presence not AVAILABLE, invalid/DND number, active call exists.
- Call status panel: persisted status label (INITIATING/QUEUED/RINGING/IN_PROGRESS/…), started-at time, duration only when provider reported it, **Refresh status** button, and the honest note: "Exotel Voice v1 has no hang-up API. End the call on your phone handset." Poll `router.refresh()` every 15s only while a call is active/non-terminal.
- Disposition form for the latest terminal call: disposition select, notes, callback datetime when CALLBACK_REQUESTED, note that CRM status does not change automatically.
- Recent calls: scoped table (lead/dialed number, agent, start, duration, provider status, disposition, campaign) with filters + pagination via URL params.
- Phone-bridge labelling everywhere: "Your phone rings first; Exotel then calls the customer. This is not browser audio."
- Compliance note: number in CRM ≠ consent; no TRAI/DND guarantee.

Campaign pages: add a "Call" link per lead row on the campaign detail page pointing to `/dialer?leadId=…&campaignId=…` (only when the viewer can dial).

## 8. Tests

- `tests/dialer-unit.test.ts`: calling-window helper (inside/outside/overnight), Indian-only destination rule, active-status set, disposition enum labels.
- `tests/dialer.integration.test.ts` (mock provider, clearly labelled; env set inside the file and restored):
  - Happy-path initiation stores provider id + QUEUED; audit written.
  - Duplicate active call blocked.
  - Missing credentials / disabled gate / missing caller ID / missing agent number / missing callback URL each block before any provider call.
  - Presence OFFLINE/BREAK blocks; AVAILABLE passes.
  - DND lead blocked via lead and via manual number; out-of-scope lead → NOT_FOUND.
  - Impersonation impossible: created call's agent is always the actor.
  - Provider failure and provider timeout → call FAILED with sanitized reason, safe error thrown.
  - Manual number initiation (no lead) works; invalid and non-Indian numbers rejected.
  - Campaign association stored; lead-not-in-campaign rejected; campaign does not bypass lead scope.
  - Disposition: non-terminal rejected; terminal accepted with notes; lead activity written; lead CRM status unchanged; CALLBACK_REQUESTED + date sets `nextFollowUpAt` via existing service; other agent's call → NOT_FOUND.
  - History scope: agent own-only, manager team-only, admin all; IDOR `getCallForActor`.
  - Webhook (Stage 5 service) moves a dialer call QUEUED → COMPLETED with duration; duplicate webhook is a no-op.
  - `refreshCallStatus` applies mock Call Details; terminal state not overwritten.

## 9. Verification

`prisma validate`, `prisma migrate status`, `tsc --noEmit`, `lint`, `vitest run`, `build`.
Browser: `/dialer` as Agent (NOT_CONFIGURED banners, dial pad, own-scope search, honest blocked call), Manager, Admin; narrow viewport check. State clearly that no real Exotel call was tested (no credentials) and mock tests are not proof of a real call.

## 10. Docs

Update `PROJECT_STATUS.md`, `TECHNICAL_DECISIONS.md`, `.env.example`; tick this plan only after checks pass. Completion report per §15 of the brief (14 items). STOP after Stage 6.

## Completion (2026-12-14)

- [x] §1 Database: migration `20261214070000_stage_6_manual_dialer` applied (dev via psql + history row; test DB via `migrate deploy`); `migrate status` = 5 migrations.
- [x] §2 Configuration: `EXOTEL_MANUAL_CALLING_ENABLED`, calling-window hours added to config + `.env.example` (placeholders).
- [x] §3 Permissions: `dialer.view`, `calls.dial`, `calls.viewOwn`, `calls.viewTeam`, `calls.viewAll`, `calls.disposition`.
- [x] §4 Service: `manual-call-service.ts` (gate, search, details, initiate, refresh, disposition, history) + exports.
- [x] §5 Webhooks: Stage 5 processing reused unchanged; dialer test proves QUEUED → COMPLETED with duplicate no-op.
- [x] §6 Actions: `lib/actions/dialer.ts` (Zod, session actor, no agent-id input).
- [x] §7 UI: `/dialer` page + workspace; campaign “Call” link. No hang-up button (no documented REST hang-up); Refresh status is the supported control.
- [x] §8 Tests: `dialer-unit.test.ts` (6) + `dialer.integration.test.ts` (17, labelled mock provider — not proof of a real call).
- [x] §9 Verification: prisma validate, migrate status, tsc, lint, vitest (126 passed), build — see PROJECT_STATUS.md.
- [x] §10 Docs: PROJECT_STATUS.md, TECHNICAL_DECISIONS.md, .env.example updated. STOP after Stage 6.
