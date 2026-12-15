# Stage 2: Authentication, RBAC, Users and Teams — Implementation Plan

> **For agentic workers:** Use `executing-plans`. Steps use checkbox tracking.

**Goal:** Add real PostgreSQL persistence, secure database-backed authentication,
centralized role permissions, user and team management, and initial agent
presence to the Stage 1 shell.

**Architecture:** Prisma 7 with a `pg` driver adapter and a generated client in
`lib/generated/prisma`. Sessions live in PostgreSQL and are referenced by an
HMAC-hashed random token in an HTTP-only cookie. Permission checks happen in
server components, server actions and route handlers. The existing shell receives
the session user and role-filtered navigation from the server.

**Tech Stack:** Next.js 16.5.1, React 19, TypeScript, Prisma 7.10.1,
`@prisma/adapter-pg`, PostgreSQL, Zod 4, `@node-rs/argon2` (Argon2id), Vitest 5.

**Spec:** `project.md` and the Stage 2 brief.

## Global Constraints

- Only Stage 2 modules: auth, users, teams, presence, audit.
- No leads, campaigns, dialer, calls, telephony, Redis, BullMQ or Socket.IO.
- Server-side authorization on every protected action and endpoint.
- No password hashes or secrets in responses, logs or audit metadata.
- Preserve Stage 1 layout and design tokens. No redesign.
- Development seed data only; production seeding guarded.
- Never claim email reset works; it is prepared as a TODO only.

## Data Model

- `User` (UUID), `Session`, `Team`, `TeamMember` (unique `userId`), `AgentPresence`,
  `AgentStatusEvent`, `AuditLog`, `LoginAttempt`; enums `Role`, `AgentStatus`,
  `AuditAction`.
- Email stored lowercase and unique. Soft deactivation via `isActive`.
- Indexes: role/status, session expiry, team manager, presence status, status
  history, audit entity and time, login attempt windows.

## Tasks

### Task 1: Database foundation

**Files:** `prisma/schema.prisma`, `prisma.config.ts`, `lib/db.ts`, `.env.example`

- [x] Install Prisma 7, adapter, `pg`, Zod, Argon2, Vitest.
- [x] Define schema and generate the client.
- [ ] Run the initial migration against PostgreSQL.
- [x] Singleton Prisma client with driver adapter.
- [x] Environment template with `DATABASE_URL`, `DIRECT_URL`, `AUTH_SECRET`,
  `APP_URL`, `SEED_PASSWORD`.

### Task 2: Auth and RBAC core

**Files:** `lib/auth/*`, `lib/validation/*`

- [ ] Argon2id hashing with OWASP parameters.
- [ ] Session create/read/destroy with HMAC token hashing, HTTP-only cookie,
  expiry and inactive-user rejection.
- [ ] Central permission map and `can`/`requirePermission` helpers.
- [ ] Role hierarchy guard for user management.
- [ ] DB-backed login rate limit and generic errors.
- [ ] Audit helper with sanitized metadata.

### Task 3: Login and session UI

**Files:** `app/(auth)/login/*`, `app/(app)/layout.tsx`, layout components

- [ ] Login page with validation, show/hide password, pending state.
- [ ] Protect the `(app)` route group server-side.
- [ ] Role-filtered sidebar, real user in top bar, working sign out.
- [ ] Functional profile menu and presence menu.

### Task 4: Users

**Files:** `app/(app)/team/users/*`, `lib/actions/users.ts`,
`lib/services/users.ts`, `components/users/*`

- [ ] List with search, role/status filters and pagination.
- [ ] Create, edit, role change, activate/deactivate.
- [ ] Detail page, admin password reset, last login and created date.
- [ ] Block duplicate email, self-escalation and admin-to-super-admin changes.

### Task 5: Teams

**Files:** `app/(app)/team/*`, `lib/actions/teams.ts`,
`lib/services/teams.ts`, `components/teams/*`

- [ ] Team list scoped by role; create/edit/activate.
- [ ] Detail page with manager, counts and members.
- [ ] Assign manager, add/remove agents, one primary team per user.
- [ ] Manager cannot touch another team.

### Task 6: Presence and audit

**Files:** `lib/presence/*`, `lib/actions/presence.ts`,
`app/api/presence/heartbeat/route.ts`

- [ ] Persisted status with validated transitions.
- [ ] Status history rows on each change.
- [ ] Heartbeat endpoint and client ping; documented limitations.
- [ ] Audit login, logout, user and team administration, password changes.

### Task 7: Seed and verification

**Files:** `prisma/seed.ts`, `tests/*`, docs

- [ ] Idempotent development seed: 1 super admin, 1 admin, 2 managers,
  30 agents, 3 teams. Production guard.
- [ ] Unit tests for permissions, transitions, hashing, validation, hierarchy.
- [ ] Auth, RBAC, user and team browser tests.
- [ ] Typecheck, lint, production build, migration status.
- [ ] Update `PROJECT_STATUS.md`, `TECHNICAL_DECISIONS.md`, `.env.example`.
