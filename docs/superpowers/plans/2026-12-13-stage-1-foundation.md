# Stage 1: Foundation, Design System and Application Shell — Implementation Plan

> **For agentic workers:** Use the `executing-plans` skill. Steps use checkbox
> (`- [ ]`) tracking.

**Goal:** Deliver a runnable Next.js shell with a documented design system, a
polished mock-data dashboard and placeholder routes for every module.

**Architecture:** One `app/(app)` route group renders a client shell (sidebar +
top bar) around server-rendered pages. Design tokens live in Tailwind v4 theme
variables. Dashboard data comes from a typed mock module so the UI contract is
ready for later API calls.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4,
Radix UI primitives, Lucide, Recharts, IBM Plex Sans.

**Spec:** `project.md`, Stage 1 brief.

## Global Constraints

- Do not implement auth, database, Prisma, telephony, queues or API logic.
- Use TypeScript strict mode; avoid `any`.
- Server Components by default; client only for interaction.
- No mock data inside UI components.
- No dead buttons; placeholder controls must state their stage.
- Desktop-first and responsive down to 390 px.
- All routes: `/dashboard`, `/dialer`, `/leads`, `/campaigns`, `/follow-ups`,
  `/call-history`, `/reports`, `/team`, `/settings`.

## Review Focus

- A collapsed sidebar must still be operable and labelled (tooltips, aria).
- The chart must render on first paint, not after a manual resize.
- Tables must stay readable on narrow screens without breaking the layout.
- Status must never rely on color alone.
- Keyboard users must reach every control and see focus.

---

### Task 1: Scaffold and tokens

**Files:** `package.json`, `next.config.ts`, `tsconfig.json`, `app/layout.tsx`,
`app/globals.css`, `lib/utils.ts`

- [x] Create the Next.js TypeScript + Tailwind app.
- [x] Add IBM Plex Sans via `next/font`.
- [x] Define semantic tokens and base styles.
- [x] Add `cn()` utility.
- [x] Verify `tsc --noEmit`.

### Task 2: UI primitives

**Files:** `components/ui/*`

- [x] Add button, badge, input, table, skeleton, separator.
- [x] Add Radix dialog, sheet, dropdown menu, tooltip, avatar.
- [x] Keep variants in CVA and merge classes with `cn()`.

### Task 3: Domain types and mock layer

**Files:** `types/dashboard.ts`, `lib/mock/dashboard.ts`, `lib/mock/session.ts`,
`lib/navigation.ts`

- [x] Define KPI, activity, call, agent and follow-up interfaces.
- [x] Provide one `DashboardData` fixture and a placeholder user.
- [x] Define grouped navigation with optional role hints and a page title map.

### Task 4: Application shell

**Files:** `app/(app)/layout.tsx`, `components/layout/*`, `app/page.tsx`

- [x] Build collapsible navy sidebar with active state and tooltips.
- [x] Add mobile sheet navigation.
- [x] Build sticky top bar: breadcrumb, search, availability, notifications,
  profile.
- [x] Add content container, skip link and page header.
- [x] Verify collapse (264 → 76 px) and mobile sheet at 390 px.

### Task 5: Dashboard

**Files:** `app/(app)/dashboard/page.tsx`, `app/(app)/dashboard/loading.tsx`,
`components/dashboard/*`, `components/shared/panel.tsx`

- [x] KPI strip from mock metrics.
- [x] Recharts composed chart with initial dimension and tooltip.
- [x] Recent calls table with status badges.
- [x] Agent activity and follow-up panels.
- [x] Loading skeleton.
- [x] Verify chart renders 14 bars and 2 lines; table readable at 1440 px.

### Task 6: Route placeholders

**Files:** `app/(app)/{dialer,leads,campaigns,follow-ups,call-history,reports,team,settings}/page.tsx`

- [x] Each route: metadata title, page header, description, empty state and
  planned stage.
- [x] Verify all routes return 200 with the correct `h1` and title.

### Task 7: Documentation and verification

**Files:** `DESIGN.md`, `PROJECT_STATUS.md`, `TECHNICAL_DECISIONS.md`,
`.env.example`

- [x] Document the implemented design system with exact tokens.
- [x] Record status, structure, dependencies, checks and known limits.
- [x] Record technical decisions and deviations.
- [x] Run typecheck, lint, production build and browser checks.
