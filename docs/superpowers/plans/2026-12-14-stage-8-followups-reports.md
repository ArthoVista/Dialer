# Stage 8 — Follow-ups, Call History, Reporting & Analytics Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the follow-up workspace, complete call history, role-scoped reporting/analytics with a metric-definition document, CSV exports, and a role-specific real-data dashboard — all counts from persisted data only.

**Architecture:** New `FollowUp` + `FollowUpHistory` models (additive migration, backfill from `Lead.nextFollowUpAt`). Services in `lib/services/followups/`, `lib/services/calls/` (history/detail), `lib/services/reports/` (aggregations + CSV). Existing access helpers (`leadAccessWhere`, `managedTeamIds`, campaign access) define scope; `reports.viewAll/viewTeam/viewSelf` and `calls.viewOwn/viewTeam/viewAll` gate visibility. `OVERDUE` is derived (`status=PENDING AND scheduledAt < now`), never stored. `submitDisposition` (Stage 6) additionally creates/updates the callback `FollowUp` row — no second disposition or follow-up system.

**Tech Stack:** Next.js App Router server components + server actions + route handlers (exports), Prisma/PostgreSQL (groupBy/count aggregations), existing shadcn-style components (`Panel`, `Badge`, `Button`, tables), Recharts, Zod, Vitest.

**Spec:** User brief "Stage 8 — Follow-ups, Call History, Reporting & Analytics" (this task).

## Global Constraints

- Extend, never rewrite Stages 1–7. Never reset the DB or edit applied migrations. Additive migration only.
- `project.md` is not modified.
- Every metric from persisted rows. No fabricated calls, durations, conversions or revenue. No fake historical data.
- Timezone: `Asia/Kolkata` (`DEFAULT_TIMEZONE`) for all business date boundaries; stored timestamps stay UTC.
- Preview/reservation activity is never a call. `isTestCall=true` rows are excluded from performance metrics (definition documented).
- No worker/scheduler exists: reminders = derived due/overdue + dashboard counts only. No email/SMS/WhatsApp claims. No `setInterval` engine.
- Scope is enforced in DB queries/services (never fetch-all-then-filter in the browser). Actor from session only; IDOR-safe (`NOT_FOUND` outside scope).
- CSV: same scope/filters as screen, stable headers, escaping, formula-injection guard (`' ` prefix for cells starting `= + - @ | %`), max 10,000 rows per export, no credentials/internal fields.
- Conversion rule (existing CRM, not invented): `LeadStatus.CONVERTED`. Conversion rate = converted leads (created in period, status CONVERTED) / leads created in period × 100. Document in `docs/REPORTING_METRIC_DEFINITIONS.md`.
- Answered rule: `TelephonyCall.answeredAt IS NOT NULL` (set by provider normalizer on `CALL_ANSWERED`). Answer rate = answered / eligible attempts × 100, eligible = calls in ANSWERED/COMPLETED/BUSY/NO_ANSWER/NOT_REACHABLE terminal states with `startedAt IS NOT NULL`. If no call has `answeredAt`, answer rate shows "—" (not computed).
- Average duration: mean of `durationSeconds` over calls where it is non-null. Show "—" when no such calls.
- Stop after Stage 8. Do not start Stage 9.

## Existing facts (verified by inspection)

- No `FollowUp` model. Follow-up today = `Lead.nextFollowUpAt` + `setNextFollowUp()` in `lib/services/leads/leads.ts:1031` (+ lead activity + audit). Stage 6 `submitDisposition` (`lib/services/telephony/manual-call-service.ts:696`, CALLBACK_REQUESTED at :749) calls `setNextFollowUp`.
- `LeadActivityType` already has `FOLLOW_UP_UPDATED`, `CALL_PLACED`, `CALL_DISPOSITION`.
- `TelephonyCall` fields: `agentId, leadId, campaignId, direction, status, isTestCall, startedAt, answeredAt, endedAt, durationSeconds, destinationNumber, disposition, dispositionNotes, dispositionById, dispositionAt, failureReason, providerCallId`; indexes on `(agentId, createdAt)`, `(status, createdAt)`, `(disposition, createdAt)`, `(createdAt)`. `CallStatus` includes ANSWERED/COMPLETED; `CallDisposition` includes INTERESTED/CONVERTED/CALLBACK_REQUESTED.
- Permissions already present: `reports.viewAll/viewTeam/viewSelf`, `calls.viewOwn/viewTeam/viewAll`, `leads.export`. Missing: follow-up permissions.
- Pages `/follow-ups`, `/call-history`, `/reports` are Stage 1 placeholders (26 lines each). Dashboard still renders `lib/mock/dashboard` sample data (calling activity, follow-ups, recent calls, agent activity) — Stage 8 replaces that with real data.
- `leadAccessWhere` (agent = `assignedToId`, manager = managed teams, admin = all), `managedTeamIds`, `requireLeadView` exist and are reused for follow-up/call scope. Campaign access via `campaignAccessWhere`/`requireCampaignView`.
- Reports nav visibility: `reports.viewAll|viewTeam|viewSelf`; follow-ups/call-history nav: `workspace.access`.
- Test DB + dev DB both live; integration-test pattern (seeded users `agent01…`, labelled mock provider via `ServiceOptions{provider}`, env save/restore) established in Stage 6/7 tests.

## Review Focus

1. Manager scope leak: a manager must never see another team's follow-ups/calls — even aggregate counts. Scope is applied before aggregation; test cross-team counts are 0/absent.
2. Dashboard honesty: the old mock panels must not survive anywhere on `/dashboard`; every widget shows persisted counts only, with "0" only where rows truly are zero.
3. Preview pollution: reserved leads / preview sessions must not inflate call metrics; test progressive counts stay separate from call counts.
4. Overdue correctness at day boundary in Asia/Kolkata: a PENDING follow-up scheduled earlier today is due-today, not overdue; scheduled yesterday 23:00 IST is overdue. Test both sides of IST midnight.
5. CSV injection: lead names/notes starting with `=`, `+`, `-`, `@` must be escaped, and quoted fields containing commas/newlines must round-trip.

---

### Task 1: Schema — FollowUp models, permissions, migration

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20261214130000_stage_8_followups/migration.sql` (generated diff + backfill)
- Modify: `lib/auth/permissions.ts`

**Interfaces:**
- Produces: enums `FollowUpType (SCHEDULED_CALLBACK, SALES_FOLLOW_UP, INTERESTED_LEAD, DOCUMENT_COLLECTION, MEETING_FOLLOW_UP, OTHER)`, `FollowUpStatus (PENDING, COMPLETED, CANCELLED)`, `FollowUpHistoryAction (CREATED, RESCHEDULED, COMPLETED, CANCELLED, NOTE_ADDED)`; models `FollowUp`, `FollowUpHistory`; `AuditAction += FOLLOWUP_CREATED, FOLLOWUP_RESCHEDULED, FOLLOWUP_COMPLETED, FOLLOWUP_CANCELLED` (check existing name style, must be additive end-of-enum append only before closing brace — Postgres enum append is safe).
- `FollowUp { id, leadId, agentId?, teamId?, campaignId?, callId?, type, status @default(PENDING), priority @default(MEDIUM), scheduledAt, notes?, completedAt?, completedById?, cancelledAt?, cancelledById?, cancelReason?, createdById, createdAt, updatedAt }`; indexes `(agentId, status, scheduledAt)`, `(leadId, scheduledAt)`, `(scheduledAt, status)`, `(campaignId, scheduledAt)`, `(teamId, status)`.
- `FollowUpHistory { id, followUpId, actorId?, action, fromScheduledAt?, toScheduledAt?, note?, createdAt }`; index `(followUpId, createdAt)`.
- Relations: `Lead.followUps`, `User.followUpsAssigned/created/completed/cancelled`, `Campaign.followUps`, `TelephonyCall.followUps`, `Team.followUps`.
- Permissions: `followups.viewOwn`, `followups.viewTeam`, `followups.viewAll`, `followups.manage`, `reports.export` (scope level derives from `reports.view*`; `reports.export` granted to same roles as `reports.view*`), `calls.export` not added (call-history export uses `reports.export`). AGENT gets `followups.viewOwn` + `followups.manage`; MANAGER adds `followups.viewTeam`; ADMIN/SUPER_ADMIN add `followups.viewAll` (SUPER_ADMIN gets all via `PERMISSIONS`).

- [ ] **Step 1:** Edit schema; run `npx prisma migrate diff --from-config-datasource --to-schema=prisma/schema.prisma --script` to a temp file, append backfill SQL: `INSERT INTO "FollowUp" (... ) SELECT ... FROM "Lead" WHERE "nextFollowUpAt" IS NOT NULL AND "deletedAt" IS NULL` creating one PENDING `SCHEDULED_CALLBACK` row per lead (agent = `assignedToId`, team = `assignedTeamId`, type by status CALLBACK→SCHEDULED_CALLBACK else SALES_FOLLOW_UP, priority = lead priority, notes null). Save as the migration file.
- [ ] **Step 2:** Apply via psql `ON_ERROR_STOP=1` + `_prisma_migrations` row (established method; `migrate dev` refuses). `npx prisma generate`. Deploy to test DB: `DATABASE_URL="$TDB" npx prisma migrate deploy`.
- [ ] **Step 3:** Add permissions to `PERMISSIONS` and role lists in `lib/auth/permissions.ts`. `tests/permissions.test.ts` super-admin-equals-all test still passes; extend it with follow-up role assertions.
- [ ] **Step 4:** `npx prisma validate && npx prisma migrate status` — expect "Database schema is up to date", 7 migrations.

### Task 2: Follow-up service + derived status + Lead.nextFollowUpAt sync

**Files:**
- Create: `lib/services/followups/followups.ts`, `lib/services/followups/access.ts`, `lib/services/followups/index.ts`
- Modify: `lib/services/telephony/manual-call-service.ts` (`submitDisposition` CALLBACK_REQUESTED branch, ~line 749)
- Modify: `lib/services/leads/leads.ts` (`setNextFollowUp` keeps behaviour; workspace syncs the row — see below)

**Interfaces:**
- Consumes: `leadAccessWhere`, `requireLeadView`, `managedTeamIds`, `recordAudit`, `addLeadActivity`.
- Produces:
  - `followUpScopeWhere(actor): Promise<Prisma.FollowUpWhereInput>` — ALL: `{}`; TEAM: `{ OR: [{ teamId: { in: managedTeamIds } }, { agentId: { in: teamMemberUserIds } }] }` (resolve member ids in service); SELF: `{ agentId: actor.id }`. Also intersect lead visibility? Follow-up scope is by follow-up owner/team fields (copied from lead assignment at create), documented as the scope rule.
  - `deriveFollowUpStatus(row, now): "PENDING"|"COMPLETED"|"CANCELLED"|"OVERDUE"` — pure, exported for tests.
  - `createFollowUp(actor, input { leadId, scheduledAtISO, type?, priority?, notes?, campaignId?, callId? }, ip?)` — validates lead view, future date (≥ now − 60s grace, matching `setNextFollowUp`), copies `agentId ← lead.assignedToId ?? actor.id` rule: if lead assigned to someone else and actor is that agent's manager/admin it's still the lead assignee; if unassigned, agent = actor. Writes FollowUp + history CREATED + lead activity + audit + syncs `Lead.nextFollowUpAt` = min PENDING scheduledAt for the lead (or the new one if earlier). Permission: `followups.manage`.
  - `rescheduleFollowUp(actor, followUpId, newScheduledAtISO, reason, ip?)` — reason required (min 3 chars); same row updated (history RESCHEDULED with from/to + reason; never delete); re-syncs lead pointer; audit.
  - `completeFollowUp(actor, followUpId, note?, ip?)` — sets COMPLETED + completedAt/By; history COMPLETED; syncs lead pointer (next pending or null); audit.
  - `cancelFollowUp(actor, followUpId, reason, ip?)` — reason required; CANCELLED + cancelledAt/By; history CANCELLED; sync; audit.
  - `addFollowUpNote(actor, followUpId, note, ip?)` — history NOTE_ADDED only (preserves history).
  - `listFollowUps(actor, query { bucket?: TODAY|TOMORROW|THIS_WEEK|OVERDUE|COMPLETED|CANCELLED|UPCOMING, agentId?, teamId?, campaignId?, type?, page?, pageSize? })` — server-side filter + pagination (default 25, max 100), returns rows with lead/agent/campaign/team names + derived status + total count. Bucket boundaries computed in Asia/Kolkata day/week (via `lib/services/reports/date-range.ts` from Task 5 — implement date helpers first in this task if needed; keep in `lib/reports/date-range.ts` pure module).
  - `getFollowUpCounts(actor, now?)` — { dueToday, upcoming, overdue, completedToday } for agent panel + dashboard (IST boundaries).
  - `syncLeadFollowUpPointer(tx, leadId)` — internal: earliest PENDING `scheduledAt` or null → `Lead.nextFollowUpAt`.
  - `createCallbackFollowUpFromDisposition(tx?, actor, call, callbackAtISO)` — called by `submitDisposition`: upserts one PENDING SCHEDULED_CALLBACK follow-up for the lead (agent = call agent), linked `callId`; if a pending callback follow-up for that lead+call exists, reschedule it instead of duplicating. Keeps existing `setNextFollowUp` call (pointer stays consistent).
- Duplicate prevention: creating a follow-up identical (same lead, same scheduledAt minute, same type, PENDING) returns the existing row instead of a second insert. Test it.

- [ ] **Step 1:** Write pure unit tests for `deriveFollowUpStatus` IST boundaries (`tests/followups-unit.test.ts`).
- [ ] **Step 2:** Implement access + service + date helpers; wire `submitDisposition` callback branch (additive; Stage 6/7 tests must stay green).
- [ ] **Step 3:** Integration tests (`tests/followups.integration.test.ts`): create/reschedule(needs reason)/complete/cancel/notes, duplicate prevention, history rows preserved, pointer sync, agent sees own only, manager team-only, admin all, cross-scope id → NOT_FOUND.
- [ ] **Step 4:** Run targeted vitest + `npx tsc --noEmit`.

### Task 3: Follow-up actions + `/follow-ups` workspace + agent panel

**Files:**
- Create: `lib/actions/followups.ts`, `components/followups/followup-workspace.tsx` (or keep server-rendered table + small client action forms following existing page patterns), `components/followups/followup-actions.tsx` (client: complete/reschedule/cancel/note forms)
- Modify: `app/(app)/follow-ups/page.tsx`
- Modify: `app/(app)/dialer/page.tsx` (agent follow-up panel section) and/or dashboard (Task 7 owns dashboard)

**Interfaces:**
- Consumes Task 2 service. Actions: `createFollowUpAction`, `rescheduleFollowUpAction`, `completeFollowUpAction`, `cancelFollowUpAction`, `addFollowUpNoteAction` — Zod schemas, actor from `requireUser()`, `followups.manage` enforced in service.
- Page: `searchParams` filters (bucket, agent, team, campaign, type, page) → `listFollowUps`; summary chips (Due today / Upcoming / Overdue / Completed today counts); table columns: Lead (link), Phone, Agent, Campaign, Type, Scheduled (IST display), Status badge (derived OVERDUE distinct), Priority, Notes, Actions. Empty + error states. Agent filter options limited to actor scope (own id for agent; team members for manager; all agents for admin — from existing user/team services, reuse).

- [ ] **Step 1:** Actions + Zod. **Step 2:** Page + actions UI. **Step 3:** Dialer page agent panel: due today/upcoming/overdue/completed-today counts + top rows with Open lead / Complete / Reschedule / Note; "Call" link only when manual calling gate enabled (existing gate helper; no auto-call). **Step 4:** tsc + build.

### Task 4: Call history service + `/call-history` list and detail

**Files:**
- Create: `lib/services/calls/call-history.ts`, `lib/services/calls/index.ts`, `lib/actions/call-history.ts` (none needed if page reads service directly — keep read-only, no action), `app/(app)/call-history/[id]/page.tsx`, `components/calls/call-history-table.tsx` (server component ok)
- Modify: `app/(app)/call-history/page.tsx`

**Interfaces:**
- `callScopeWhere(actor)` — ALL `{}`; TEAM: calls whose agent is in managed teams OR lead.assignedTeamId in managed teams OR campaign in managed-team campaigns (keep to agent+lead-team to stay predictable; document); SELF: `{ agentId: actor.id }` (plus initiatedById? agent sees own dialed calls: `{ OR: [{ agentId: actor.id }, { initiatedById: actor.id }] }`).
- `listCalls(actor, query { from?, to?, agentId?, teamId?, campaignId?, status?, disposition?, direction?, leadId?, search?, page?, pageSize? })` — scoped where + filters, order `createdAt desc`, pagination, returns lead name/number (or manual destination), agent name, campaign name, status, disposition, started/answered/ended, duration, providerCallId, follow-up link (first FollowUp with callId).
- `getCallDetail(actor, callId)` — NOT_FOUND outside scope; includes lead summary, agent, timeline (created→started→answered→ended), sanitized `failureReason`, disposition + notes + by/at, related follow-ups, recording status from `CallRecording.status` (display only; NO playback control/URL), webhook event count only? Spec: "Provider events where appropriate" — show event types + receivedAt (no raw payloads/credentials). Provider ref = `providerCallId`.
- Call detail also accessible from follow-up row ("Open the associated call").

- [ ] **Step 1:** Service. **Step 2:** List page with GET filters + pagination. **Step 3:** Detail page. **Step 4:** Integration tests in `tests/call-history.integration.test.ts`: own/team/all scope, date/status/disposition/campaign filters, manual-dialed (leadId null) row, pagination, IDOR NOT_FOUND for other-agent call.

### Task 5: Date-range helper + reporting services (A–F + progressive)

**Files:**
- Create: `lib/reports/date-range.ts` (pure), `lib/services/reports/overview.ts`, `lib/services/reports/calls.ts`, `lib/services/reports/leads.ts`, `lib/services/reports/followups.ts`, `lib/services/reports/campaigns.ts`, `lib/services/reports/agents.ts`, `lib/services/reports/progressive.ts`, `lib/services/reports/index.ts`

**Interfaces:**
- `resolveDateRange(preset, customFrom?, customTo?, now?) → { from: Date, to: Date, preset, label }` — presets TODAY/YESTERDAY/LAST_7/LAST_30/THIS_MONTH/PREV_MONTH/CUSTOM in IST; `to` exclusive. Pure + unit-tested incl. IST midnight/month edges. (Task 2's bucket helper reuses the same IST day-boundary functions: `istDayStart`, `istDayEnd`.)
- All report services take `(actor, range)` and apply the same scope wheres as Tasks 2/4 (leads via `leadAccessWhere`). Every count excludes `isTestCall` calls and soft-deleted leads. Aggregation via Prisma `count/groupBy/aggregate` only.
- Overview: leadsCreated, leadsAssigned (assignedToId not null among created-in-period? define:-created in period with assignee set — document), callsInitiated (rows created in period), callsCompleted (status COMPLETED), callsFailed (status FAILED), callsConnected (answeredAt not null), followUpsDue (scheduled in period, any status at schedule time — define by scheduledAt in range), followUpsCompleted (completedAt in range), overdueNow (PENDING && scheduledAt < now, as-of snapshot — label "as of now"), activeCampaigns (snapshot, not period-bound — label), leadsConverted (status CONVERTED among created-in-period).
- Call analytics: byDay (createdAt date in IST — group in service from hourly? Use `$queryRaw` with `date_trunc` in IST? Portability: fetch `createdAt` buckets via groupBy on createdAt is per-row; instead use raw SQL `SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date AS day, count(*) ... GROUP BY 1` with parameterized scope clause. Scope clause builder shared (parameterized, no string concat of user input). byStatus, byDisposition, byCampaign, byAgent groupBys; avgDuration (aggregate `_avg durationSeconds` where not null); answerRate per definition or null.
- Lead analytics: createdByDay (raw SQL same pattern), bySource, byStatus, byCampaign (via CampaignLead join count), assignment distribution (assigned vs unassigned + per-agent counts), conversionRate.
- Follow-up analytics: created/completed/pending/overdue/rescheduled (history action count)/completionRate (completed / (completed+cancelled)? Define: completed ÷ (completed + cancelled + still-pending-created-in-period)? Choose documented: completedInPeriod ÷ createdInPeriod ×100 capped display; simpler and stable: completion rate = COMPLETED with completedAt in period / follow-ups scheduled in period × 100. Document chosen formula.) + callback outcomes (dispositions on calls linked to follow-ups: group disposition of TelephonyCall where id in followUps.callId).
- Campaign analytics per campaign (in scope): lead count, campaign-lead status counts, attempts (ProgressiveAttempt + calls count documented), calls initiated/completed, disposition breakdown, follow-up counts, conversion (campaign leads whose lead CONVERTED / campaign leads ×100), agent participation (distinct agentIds on calls/attempts).
- Agent performance per agent (in scope): assigned leads (snapshot assignedToId = agent), calls initiated/completed/answered, avg duration, follow-ups completed (by completedById or agent), overdue (their pending overdue), interested dispositions count, converted leads (assigned & CONVERTED), active campaigns (CampaignAgent active rows).
- Progressive metrics: sessions started (createdAt in period), leads reserved (LeadReservation reservedAt in period), released/expired counts, attempts created, calls actually initiated (ProgressiveAttempt→call or TelephonyCall with progressiveAttempts relation in period), completed/failed, awaiting disposition (sessions DISPOSITION_REQUIRED snapshot), retry-eligible (reuse Stage 7 monitoring count logic from `progressive-engine` read-only export if available, else recompute with same eligibility where — do not duplicate eligibility logic; import existing helper).

- [ ] **Step 1:** Date-range unit tests (`tests/reports-unit.test.ts`): presets, IST boundaries, custom range validation, answerRate/avgDuration pure helpers (extract pure `computeAnswerRate(answered, eligible)`, `computeRate(n, d)` returning null on zero/invalid denominator).
- [ ] **Step 2:** Implement services with raw-SQL day buckets + groupBys.
- [ ] **Step 3:** Integration tests (`tests/reports.integration.test.ts`): seed labelled fixtures (real rows via services), assert overview numbers, byStatus, answer rate null when no answeredAt, conversion rate, follow-up completion rate, campaign + agent rows, scope isolation (manager sees team counts only), progressive reservations ≠ calls, isTestCall excluded.

### Task 6: `/reports` page + CSV exports

**Files:**
- Create: `app/api/reports/export/route.ts` (GET `?type=calls|followups|leads|campaigns|agents&preset=...&from=&to=&...filters`), `lib/reports/csv.ts` (pure: `toCsv(headers, rows)`, formula-injection guard, date formatting IST `dd MMM yyyy, hh:mm a` style matching `lib/format.ts` conventions), `components/reports/report-filters.tsx` (client GET form), `components/reports/export-buttons.tsx`
- Modify: `app/(app)/reports/page.tsx`

**Interfaces:**
- Export permission: `reports.export` AND scope from view level (self/team/all). Route re-runs the same service query with `pageSize=min(10000)`; sets `Content-Disposition: attachment; filename="arthovista-<type>-<from>-<to>.csv"`, `text/csv; charset=utf-8` (+ BOM for Excel). Rows > limit → still export first 10,000 + header row; document limit in metric doc; no silent truncation claim on screen ("Export limited to 10,000 rows").
- Columns:
  - calls: Call ID, Date (IST), Agent, Lead, Phone, Campaign, Direction, Status, Disposition, Duration (sec), Answered At, Ended At, Provider Ref.
  - followups: Follow-up ID, Lead, Phone, Agent, Team, Campaign, Type, Status (derived), Scheduled (IST), Priority, Notes, Completed At.
  - leads: Lead Number, Name, Phone, Status, Priority, Source, Assigned To, Team, Created (IST), Converted (Yes/No).
  - campaigns: Campaign, Code, Status, Leads, Calls Initiated, Calls Completed, Interested, Converted, Conversion Rate %, Follow-ups.
  - agents: Agent, Assigned Leads, Calls Initiated, Completed, Answered, Avg Duration (sec), Follow-ups Completed, Overdue, Interested, Converted Leads.
- Page: date-preset select + custom from/to (native date inputs, GET form), sections A–F + Progressive panel, tables for breakdowns, small bar lists (existing dashboard patterns; Recharts already used by calling chart — plain CSS bars acceptable and consistent with dashboard), each metric labelled; "—" where not computable. Export buttons per section.

- [ ] **Step 1:** CSV unit tests (`tests/reports-unit.test.ts` add): escaping commas/quotes/newlines, formula-injection prefix for `= + - @ | %`, stable headers.
- [ ] **Step 2:** Export route + services reuse. **Step 3:** Reports page. **Step 4:** Integration test export scope (agent export contains only own rows; manager cannot export other team) via service-level query (route tested with session cookie pattern if existing tests do so; else service-level).

### Task 7: Dashboard real-data integration

**Files:**
- Modify: `app/(app)/dashboard/page.tsx`, `components/dashboard/follow-ups-panel.tsx`, `components/dashboard/recent-calls-panel.tsx`, `components/dashboard/agent-activity-panel.tsx`, `components/dashboard/calling-activity-chart.tsx` (only if props force it)
- Delete usage of `lib/mock/dashboard` from dashboard (remove file only if no other imports; check first)

**Interfaces:**
- Replace mock sections: Calling activity → real calls-per-day (last 14 days, scoped, IST buckets, Recharts existing chart fed real data); Follow-ups panel → real due-today/overdue/completed-today rows (links to `/follow-ups`); Recent calls → latest 8 scoped TelephonyCalls (link to `/call-history/[id]`); Agent activity → real per-agent today counts (calls, completed, follow-ups completed) for manager/admin scope; plain counts for agent scope (own row only).
- Role framing: AGENT sees "Today" widgets; MANAGER "Team today"; ADMIN org-wide. Footer note updated: remove "remains Stage 1 sample data" line; state telephony figures are from persisted call records (mock/test-provider calls labelled isTestCall excluded from KPI counts where the metric doc says so).

- [ ] **Step 1:** Wire real data. **Step 2:** Remove mock import; delete mock file if unused (`grep` first). **Step 3:** tsc/build; browser-check as agent + manager.

### Task 8: Metric definitions doc + status docs

**Files:**
- Create: `docs/REPORTING_METRIC_DEFINITIONS.md`
- Modify: `PROJECT_STATUS.md`, `TECHNICAL_DECISIONS.md`, plan completion section

**Interfaces:** Every metric: name, definition, source model, inclusion, exclusion, formula, timezone (Asia/Kolkata, UTC storage), limitations. Plus: follow-up lifecycle, OVERDUE derivation, scope rules per role, export rules/limit, test-call exclusion, preview/reservation ≠ call, reminder limitations (no worker → in-app indicators only; future worker requirement documented), answering/connected caveats (answeredAt only from provider CALL_ANSWERED event; without real Exotel events answer rate may be "—").

- [ ] **Step 1:** Write doc. **Step 2:** Update PROJECT_STATUS (Stage 8 section) + TECHNICAL_DECISIONS (§15).

### Task 9: Verification gates + browser tests

- [ ] `npx prisma validate`, `npx prisma migrate status`, `npx tsc --noEmit`, `npm run lint`, `npx vitest run` (all suites; expect prior 155 + new), `npm run build`.
- [ ] Browser (dev server 127.0.0.1:3000): Super Admin `/follow-ups` (backfilled rows visible), create/reschedule/complete a follow-up; `/call-history` filters; `/reports` presets + CSV download check (content); agent01 scope (own only, dialer panel, dashboard today widgets); manager.a team scope + cross-team 404/empty; 390px no horizontal overflow on the three pages. Stop server after.
- [ ] Final message: §18 completion report items 1–16, explicit statement whether any real Exotel call was made (none — no credentials), metrics from persisted/mock-provider test rows only where labelled.

## Self-review notes

- Spec §3 categories/statuses → Task 1 enums + Task 2; OVERDUE derived ✓. §4 agent workspace → Task 3 panel + Task 7 dashboard ✓. §5 reminders → derived counts, documented limitation ✓. §6 call history → Task 4 ✓. §7 A–F → Task 5/6 ✓. §8 progressive → Task 5 progressive service ✓. §9 metric doc → Task 8 ✓. §10 exports → Task 6 ✓. §11 dashboard → Task 7 ✓. §12 indexes → Task 1; aggregations → Task 5 ✓. §13 permissions → Task 1 (`followups.*`, `reports.export`); existing `calls.view*`/`reports.view*` reused ✓. §15 tests → Tasks 2/4/5/6 + Task 9 gates ✓.
- Type consistency: service names in Tasks 5/6 (`resolveDateRange`, `listFollowUps`, `listCalls`, `getCallDetail`, `followUpScopeWhere`, `callScopeWhere`) used identically across tasks.
- No new dialer algorithm, no notifications, no recording playback, no PDF — per §16 boundaries.

## Completion (Stage 8, 2026-12-14)

- Task 1 done: FollowUp/FollowUpHistory models, enums, indexes, audit actions, backfill migration 20261214130000_stage_8_followups; permissions reports.export + followups.viewOwn/viewTeam/viewAll/manage.
- Task 2 done: follow-up service (create/reschedule/complete/cancel/note/history/counts, derived OVERDUE, pointer sync, callback creation from Stage 6 dispositions), date-range + CSV helpers.
- Task 3 done: /follow-ups workspace + dialer agent panel; actions with reason-required reschedule/cancel.
- Task 4 done: scoped call history list + detail (sanitized timeline/events, recording status only).
- Task 5 done: reports services (overview, call/lead/follow-up/campaign/agent/progressive) with IST boundaries, test-call exclusion, answer-rate null semantics.
- Task 6 done: /reports page + CSV exports (calls/followups/leads/campaigns/agents; same scope; 10,000-row cap with paging through the 100-row UI clamp; formula-injection guard).
- Task 7 done: dashboard mock data removed; real scoped widgets (calls today, overdue, upcoming follow-ups, recent calls, agent activity, recent dispositions, 14-day total-calls chart).
- Task 8 done: docs/REPORTING_METRIC_DEFINITIONS.md, PROJECT_STATUS.md, TECHNICAL_DECISIONS.md section 14.
- Task 9 done: prisma validate + migrate status pass (7 migrations); tsc + lint clean; full suite 184 passed (17 files, 29 new Stage 8 tests) with no regressions; production build passes; browser verification with the manager session (dashboard, reports, follow-ups, call history, CSV export).
- No real Exotel call was made: no Exotel credentials are configured in this environment. Metrics use persisted rows only; test-database fixtures are labelled mocks.
- Stopped before Stage 9 per instruction.
