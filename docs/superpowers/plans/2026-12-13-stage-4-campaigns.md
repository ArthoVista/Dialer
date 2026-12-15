# Stage 4 Campaign Management Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Database-backed campaign configuration and management (CRUD, lifecycle, leads/teams/agents, rules/schedules, versioned scripts, audit, dashboard metrics) with no telephony or dialing.

**Architecture:** Additive Prisma models; service modules under `lib/services/campaigns/` own RBAC scoping in Prisma `where` clauses, transactions and audit; server actions validate with Zod and delegate; pages are Server Components mirroring Stage 3 lead pages.

**Tech Stack:** Next.js 16.5, React 19, Prisma 7/PostgreSQL, Zod 4, Vitest.

**Spec:** `project.md` + Stage 4 brief.

## Global Constraints

- Additive migration only; never reset DB, delete migrations, or modify `project.md`; preserve `DESIGN.md`.
- No Exotel/WebRTC/click-to-call/dialing/distribution/call attempts/Socket.IO/Redis/BullMQ/workers/WhatsApp/Ads APIs.
- Activation changes state only; never starts calls or jobs.
- Campaign lead status is separate from CRM lead status; removing associations never deletes CRM leads.
- Default timezone `Asia/Kolkata`; DND leads excluded by default; inactive users/teams rejected.
- Every mutation re-checks permission + scope server-side; out-of-scope campaign ids return NOT_FOUND.

## Review Focus

- Manipulated campaign id by agent/manager of another team: NOT_FOUND, no leak.
- Duplicate active campaign lead/agent/team association and duplicate campaign code: rejected.
- DND lead added directly via service/action: rejected when `respectDoNotCall` is on.
- Activation with no eligible leads or no team/agent assignment: rejected; ARCHIVED reactivation rejected.
- Schedule with endTime <= startTime, invalid timezone, out-of-range maxAttempts/retry interval: rejected.

---

### Task 1: Schema, migration, permissions
**Files:** `prisma/schema.prisma`, `lib/auth/permissions.ts`, `lib/campaigns/constants.ts`, migration.
- [x] Add enums `CampaignType`, `CampaignStatus`, `CampaignPriority`, `CampaignLeadStatus`, `LeadPriorityMode`; models `Campaign`, `CampaignAgent`, `CampaignTeam`, `CampaignLead`, `CampaignRule`, `CampaignSchedule`, `CallingScript`; extend `AuditAction`.
- [x] Add granular permissions (`campaigns.viewAll/viewTeam/viewAssigned/create/edit/activate/assignAgents/assignLeads/manageRules/manageScripts`), keep `campaigns.view`/`campaigns.manage`.
- [x] Run `prisma migrate dev --name stage_4_campaigns`.

### Task 2: Validation and access helpers
**Files:** `lib/validation/campaigns.ts`, `lib/services/campaigns/access.ts`.
- [x] Zod schemas: campaign create/update, list query, rules (maxAttempts 1–20, retry 1–10080, priority mode enum, IANA timezone), schedule (day 0–6 Mon–Sun, HH:mm end>start), lead status/priority, script sections.
- [x] `campaignAccessWhere`, `requireCampaignView` (NOT_FOUND), `assertCampaignScope` for mutations.

### Task 3: Campaign services
**Files:** `lib/services/campaigns/campaigns.ts`, `index.ts`.
- [x] Transactional `createCampaign` (campaign+rule+schedules+teams+agents+leads), `updateCampaign`, `listCampaigns` (scoped, filters, sort, pagination, counts), `getCampaignDetail`, `transitionCampaign` with state machine + activation readiness, `getCampaignDashboardStats`, wizard options/candidate-lead queries (CRM scope, DND excluded by default).

### Task 4: Lead association, assignments, rules/schedules, scripts
**Files:** `lib/services/campaigns/leads.ts`, `assignments.ts`, `scripts.ts`.
- [x] Add/remove/status/priority for campaign leads; duplicate-active and DND guards; CRM rows untouched.
- [x] Assign/remove agents and teams with active checks, manager team limits, soft-removal history.
- [x] `updateRulesAndSchedule` (validated, transactional), script create/version/activate/list; agents view active only.

### Task 5: Actions and UI
**Files:** `lib/actions/campaigns.ts`, `app/(app)/campaigns/**`, `components/campaigns/**`, dashboard, navigation titles.
- [x] `/campaigns` listing with counts, search/filters, pagination/sorting, create button gated by permission.
- [x] `/campaigns/new` 6-step wizard (basic, leads, teams/agents, rules, schedule, review) with server validation.
- [x] `/campaigns/[id]` tabs: Overview, Leads, Agents, Teams, Calling Script, Rules & Schedule, Activity; lifecycle actions; `/campaigns/[id]/edit`.
- [x] Dashboard role-scoped campaign metrics panel.

### Task 6: Seed, tests, docs, verification
- [x] Idempotent sample campaigns in seed.
- [x] Unit tests (`tests/campaigns-unit.test.ts`) + integration tests (`tests/campaigns.integration.test.ts`): CRUD, duplicate code, RBAC/IDOR, lead association (DND, duplicate, CRM untouched), assignments, rules/schedules, lifecycle, scripts.
- [x] Migrate test DB; run typecheck, lint, tests, production build, browser checks for four roles.
- [x] Update `PROJECT_STATUS.md`, `TECHNICAL_DECISIONS.md`; tick this plan.
