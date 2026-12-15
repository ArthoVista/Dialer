# Stage 5 Exotel Telephony Integration POC Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Prove what Exotel supports from official docs, build a secure modular integration layer (config, client, webhook, health check), store POC telephony records, and show real status in Settings — with no dialer UI and no fake calls.

**Architecture:** `lib/telephony/` provider abstraction + Exotel client (server-only); `lib/services/telephony/` services own RBAC, persistence, idempotency, audit; `app/api/telephony/` health + webhook routes; Settings → Telephony page shows config/health status only. No credentials in `.env` → status `NOT_CONFIGURED`, health check reports that honestly, test call disabled.

**Tech Stack:** Next.js 16.5, React 19, Prisma 7/PostgreSQL, Zod 4, Vitest.

**Spec:** Stage 5 brief; official docs at developer.exotel.com (verified 2026-12-14).

## Global Constraints

- Additive migration only; never reset DB or modify `project.md`/`DESIGN.md`.
- No manual/progressive/predictive dialer, distribution, queues, dispositions, call-history UI, Socket.IO, Redis/BullMQ.
- No fake connected state, fake call records, or fake recordings.
- Server-only credentials; never log tokens, Authorization headers, full phone numbers, or recording URLs in audit/logs.
- Webhook: Exotel documents **no HMAC signature** for StatusCallback. Verification = optional shared secret header/token check we configure + strict payload validation + idempotency. Never claim a signature exists.
- Importing a lead phone number does not prove consent to call. The app does not guarantee TRAI/DND compliance; business must verify with Exotel and advisers before production calling.

## Review Focus

- Webhook with unknown CallSid (not a POC test call): persist event as unmatched, never create a fake call record.
- Duplicate terminal webhook after FAILED: keep first terminal state; no duplicate recording rows.
- Test-call action by Manager/Agent or without verified test number: rejected server-side.
- Config half-set (key without token): report missing names only, never values.
- Agent views another agent's telephony session: NOT_FOUND.

---

### Task 1: Capability matrix + plan + env docs
**Files:** `docs/EXOTEL_CAPABILITY_MATRIX.md`, `.env.example`.
- [x] Verify official docs: Voice v1 Connect (two numbers), Voice v2/v3 CCM Connect Agent (deprecated v2), StatusCallback payload/retries, Call Details v1/v3, recording via `Record=true` + callback/Details URL (pre-signed, temporary), Basic auth (key/token), regions (api.exotel.com / api.in.exotel.com / ccm-api.exotel.com), IP-PSTN WebRTC (explicit onboarding, SIP creds, token API on integrationscore host), rate limit 200/min.
- [x] Write capability matrix with statuses; account findings = BLOCKED (no credentials in `.env`).
- [x] Update `.env.example` with only verified vars + POC test settings.

### Task 2: Schema + migration
**Files:** `prisma/schema.prisma`, migration `stage_5_telephony_poc`.
- [x] Enums: `TelephonyProviderName` (EXOTEL), `TelephonyConnectionStatus` (NOT_CONFIGURED/DISCONNECTED/CONNECTING/CONNECTED/ERROR), `TelephonyCallDirection` (OUTBOUND/INBOUND), `TelephonyCallStatus` (INITIATED/QUEUED/RINGING/IN_PROGRESS/ANSWERED/COMPLETED/FAILED/BUSY/NO_ANSWER/CANCELED/UNKNOWN), `TelephonyWebhookStatus` (RECEIVED/PROCESSED/IGNORED/FAILED/DUPLICATE), `CallRecordingStatus` (PENDING/AVAILABLE/FAILED/EXPIRED); AuditAction += TELEPHONY_HEALTH_CHECKED, TELEPHONY_TEST_CALL_REQUESTED, TELEPHONY_TEST_CALL_FAILED.
- [x] Models: `TelephonyProvider`, `AgentTelephonySession`, `TelephonyCall`, `TelephonyWebhookEvent`, `CallRecording` with indexes + relations to User/Lead/Campaign.
- [x] Permissions: `telephony.view`, `telephony.manage`, `telephony.testCall` (Super Admin all; Admin view+manage+testCall; Manager/Agent none for settings; agents use own-status service only).
- [x] `prisma migrate dev --name stage_5_telephony_poc`.

### Task 3: Provider layer + config + client
**Files:** `lib/telephony/types.ts`, `provider.ts`, `exotel/{config,client,auth,webhooks,normalizers,errors}.ts`.
- [x] `getExotelConfig()` returns `{ configured, missing: string[], config? }` — names only, never values logged.
- [x] Basic auth header builder server-only; regions via `EXOTEL_SUBDOMAIN` (default api.exotel.com).
- [x] `connectTwoNumbers()` (Voice v1 POST /Calls/connect, form-encoded) + `getCallDetails()` (v1 GET) client methods; typed errors with safe messages (`ExotelApiError` status/code, no raw body with secrets).
- [x] `verifyWebhookRequest()` — shared-secret check when `EXOTEL_WEBHOOK_SECRET` set (header `x-exotel-webhook-secret` or `?token=`), constant-time compare; payload Zod validation; idempotency key = CallSid + EventType/Status + DateUpdated hash.
- [x] Normalizer: Exotel status → internal `TelephonyCallStatus`; timestamps parsed as Asia/Kolkata (`YYYY-MM-DD HH:mm:ss`, no suffix → treat as +05:30).

### Task 4: Services
**Files:** `lib/services/telephony/{telephony-service,agent-connection-service,call-event-service}.ts`, `index.ts`.
- [x] `getTelephonyStatus(actor)` — provider row + last health check + webhook counts; settings.manage only.
- [x] `runHealthCheck(actor)` — settings.manage; if not configured → record stored status, audit, return NOT_CONFIGURED (no fake success). If configured → authenticated GET Calls.json; store result.
- [x] `processExotelWebhook(fields)` — persist event first, idempotent create (unique key), normalize, update/create POC call only from known test-call path or existing providerCallId, recording row without storing binary/URL long-term (store provider ref only), mark PROCESSED/DUPLICATE/FAILED.
- [x] `requestTestCall(actor, to)` — telephony.testCall + `EXOTEL_TEST_CALL_ENABLED=true` + verified `EXOTEL_TEST_NUMBER` allowlist (to must equal it); creates INITIATED TelephonyCall, calls provider, stores provider CallSid or sanitized failure; audit. Never auto-called.
- [x] Agent sessions: `upsertAgentSession`, `markDisconnectedOnLogout` (called from logout), `getAgentTelephonyStatus(actor, userId)` — self or manager-of-team or settings.manage; else NOT_FOUND. Status derived honestly: NOT_CONFIGURED when provider unconfigured; DISCONNECTED otherwise (no fake CONNECTED until WebRTC verified).

### Task 5: API routes + actions + UI
**Files:** `app/api/telephony/health/route.ts`, `app/api/telephony/webhooks/exotel/route.ts`, `lib/actions/telephony.ts`, `app/(app)/settings/telephony/page.tsx`, `components/telephony/*`, navigation title.
- [x] Health route: session + telephony.view; returns safe status JSON (no secrets).
- [x] Webhook route: public POST, accepts form-encoded + JSON per `StatusCallbackContentType`; verify → persist → process → 200 quickly; invalid → 401/400 safe body.
- [x] Settings page: provider, config status per variable (set/missing names only), account verification status (from last health check), last health check time/result, webhook status + setup URL instructions, browser calling = NOT VERIFIED/BLOCKED text, recording availability text, admin health-check button, test-call panel disabled unless fully configured + enabled + number verified. Compliance notice text.
- [x] Small telephony status line in Settings for own status (agents cannot open settings; show own status via profile? No — keep to settings page + service for later; do not add fake header indicator beyond real stored status shown on settings page for admins. For agents, telephony status endpoint exists via service; UI only where permission allows.)

### Task 6: Tests, docs, verification
- [x] Unit: config validation/missing creds, error mapping, normalizer statuses/timestamps, webhook verification, idempotency key.
- [x] Integration: webhook valid/duplicate/unknown/missing fields/out-of-order/repeated, RBAC/IDOR, agent session isolation, test-call authorization rejection (not configured / not allowlisted / wrong role), health-check not-configured path.
- [x] Migrate test DB; run `prisma validate`, `migrate status`, `tsc`, `lint`, `vitest`, `build`.
- [x] Browser: settings/telephony as Super Admin (missing-creds state), Admin, Manager/Agent restrictions.
- [x] Update `PROJECT_STATUS.md`, `TECHNICAL_DECISIONS.md`; tick this plan.
