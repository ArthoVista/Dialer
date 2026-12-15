# Stage 3 CRM and Lead Management Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Replace the `/leads` placeholder with a database-backed CRM: role-scoped lead CRUD, assignment, notes, activities, tags, configurable sources, duplicate review, CSV/XLSX import, and real lead metrics on the dashboard.

**Architecture:** Add additive Prisma models and lead permissions to the Stage 2 foundation. A service layer owns access scoping, duplicate protection, transactions and audit writes; server actions and pages only validate input and render. Import parsing happens in a Node route handler, rows are persisted, then mapping and processing run through idempotent server actions in bounded batches.

**Tech Stack:** Next.js 16.5 App Router, React 19, Prisma 7/PostgreSQL, Zod 4, Vitest, exceljs for XLSX, custom CSV parser, existing shadcn-style UI.

**Spec:** `project.md` section 6 plus the Stage 3 brief.

## Global Constraints

- Do not modify or recreate the Stage 2 migration; use one additive migration.
- Preserve existing auth, RBAC, users, teams, seed users and migrations.
- No campaigns, telephony, calling, recording, realtime, Redis or BullMQ.
- All lead reads and writes are scoped in the database query, not in the browser.
- Never expose password hashes; never fabricate call data.
- No source values hardcoded in UI or services; use `LeadSource`.
- Default import duplicate strategy is `SKIP`; no silent overwrite.
- Archive uses `deletedAt`; no destructive lead delete.

## Review Focus

- A manager or agent changes a lead id in the URL: the service must return not-found/forbidden without leaking data.
- Two creates for the same phone run together: a PostgreSQL advisory lock plus duplicate recheck must stop the second unless it explicitly overrides.
- An agent submits an assignment field: the service must ignore or reject it, never change ownership.
- An import is retried after a partial failure: completed rows must not be imported twice, and failed rows must stay reported.
- A phone with `+91`, `0` prefix or spaces must normalize to one key, while a different country code must stay distinct.

---

### Task 1: Schema and permissions

**Files:** `prisma/schema.prisma`, `lib/auth/permissions.ts`, migration.

**Interfaces:** Prisma enums `LeadStatus`, `LeadPriority`, `LeadActivityType`, `LeadImportStatus`, `LeadImportRowStatus`, `DuplicateStrategy`, `DuplicateReason`, `DuplicateDecision`; models `LeadSource`, `Lead`, `LeadSequence`, `LeadAssignment`, `LeadStatusHistory`, `LeadNote`, `LeadActivity`, `LeadTag`, `LeadTagAssignment`, `LeadImport`, `LeadImportRow`, `LeadDuplicateMatch`. New permissions: `leads.create`, `leads.edit`, `leads.editAssigned`, `leads.assign`, `leads.archive`, `leads.import`, `leads.manageSources`, `leads.manageTags`, `leads.tag`.

- [x] Write schema and migrate.
- [x] Update the central permission map and seed sources/tags.

### Task 2: Phone normalization, validation and access helpers

**Files:** `lib/leads/phone.ts`, `lib/validation/leads.ts`, `lib/services/leads/access.ts`.

**Interfaces:**
- `normalizePhone(raw: string): { ok: true; normalized: string; display: string } | { ok: false; message: string }`
- `leadAccessWhere(actor: Actor): Promise<Prisma.LeadWhereInput>`
- `requireLeadAccess(actor, leadId): Promise<Lead>` using the scope where.
- Zod schemas for create, update, list query, assignment, status, priority, follow-up, note, tags and source.

- [x] Unit-test normalization and validation: `+91`, `0`, spaces, invalid length, different country code.
- [x] Unit-test that agents get an `assignedToId` scope and managers get team ids.

### Task 3: Lead services

**Files:** `lib/services/leads/leads.ts`, `lib/services/leads/duplicates.ts`, `lib/services/leads/activity.ts`.

**Interfaces:**
- `createLead(actor, input, ipAddress?): Promise<{ id: string; leadNumber: string; duplicateOverride: boolean }>`
- `updateLead(actor, id, input, ipAddress?): Promise<void>` with field allowlists by permission.
- `archiveLead(actor, id, ipAddress?)`
- `listLeads(actor, query): Promise<{ leads; total; page; pageSize; pageCount }>`
- `getLeadDetail(actor, id)`
- `assignLead(actor, id, { teamId?, agentId?, reason? })`
- `changeLeadStatus(actor, id, status, reason?)`, `changeLeadPriority`
- `addLeadNote`, `addLeadTag`, `removeLeadTag`, `setNextFollowUp`
- `checkLeadDuplicates(actor, input): Promise<DuplicateMatch[]>`
- `bulkAssignLeads`, `bulkChangeStatus`, `bulkChangePriority`, `bulkAddTag`, `bulkArchive` validating every id through the scope.

- [x] Integration tests: CRUD, archive, duplicate override, assignment history, status history, notes, agent/manager scope, invalid assignment and inactive agent.
- [x] Concurrency test: two parallel creates for one phone produce one lead unless override.

### Task 4: Sources and tags services and pages

**Files:** `lib/services/leads/sources.ts`, `lib/services/leads/tags.ts`, `app/(app)/leads/sources/page.tsx`, `app/(app)/leads/tags/page.tsx`, dialogs/actions.

**Interfaces:** list/create/update/activate source; list/create/update tag; counts per source/tag. Admin/Super only for master data; editing roles can attach tags.

- [x] Integration tests for duplicate code/name and deactivation of referenced source.

### Task 5: Lead list, form and detail UI

**Files:** `app/(app)/leads/page.tsx`, `app/(app)/leads/new/page.tsx`, `app/(app)/leads/[id]/page.tsx`, `app/(app)/leads/[id]/edit/page.tsx`, `components/leads/*`, `lib/actions/leads.ts`.

**Interfaces:** server-side filters, sorting and pagination; checkbox bulk actions; create form with duplicate warning and explicit override; detail timeline, notes, tags, assignment and status/priority/follow-up actions.

- [x] Browser-test all four roles, including direct URL access and manipulated form fields.
- [x] Test bulk operations on selected ids with one out-of-scope id.

### Task 6: Import parsing and workflow

**Files:** `lib/leads/import/csv.ts`, `xlsx.ts`, `mapping.ts`, `app/api/leads/import/parse/route.ts`, `app/(app)/leads/import/page.tsx`, `components/leads/import-wizard.tsx`, `lib/actions/lead-imports.ts`, `lib/services/leads/imports.ts`, error CSV route.

**Interfaces:** `parseCsv(text): string[][]`, `parseXlsx(buffer): Promise<string[][]>`, `autoMapHeaders(headers)`, upload route returns `{ importId, headers, preview, totalRows }`; `configureImport(importId, mapping, options)` validates and stores; `processImport(importId)` idempotently processes only `MAPPED` and returns counts; `importErrorCsv(importId)`.

- [x] Unit-test CSV quoting/BOM and header aliases; integration-test duplicate skip, retry, partial failure, invalid file, unauthorized import.
- [x] XLSX test with a generated workbook.

### Task 7: Dashboard and documentation

**Files:** `app/(app)/dashboard/page.tsx`, `components/dashboard/*`, `PROJECT_STATUS.md`, `TECHNICAL_DECISIONS.md`.

**Interfaces:** `getLeadDashboardStats(actor)` returns total, new, interested, follow-up pending, by status and by source. Keep call panels labelled as sample.

- [x] Verify role-scoped counts in browser.
- [x] Run typecheck, lint, unit/integration tests and production build; update the completion report.
