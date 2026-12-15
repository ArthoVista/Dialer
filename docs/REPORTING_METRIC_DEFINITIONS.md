# Reporting Metric Definitions — ArthoVista Cloud Dialer

Every number in `/reports`, the dashboard, and CSV exports comes from
persisted PostgreSQL rows. There is no fabricated history. "—" means the
metric cannot be calculated reliably from the available data; it is never
silently replaced with zero.

## Global rules

- **Timezone:** stored timestamps are UTC. All "today / this week / period"
  boundaries are **Asia/Kolkata** calendar days converted to UTC
  (`lib/reports/date-range.ts`). Day buckets use
  `(createdAt AT TIME ZONE 'Asia/Kolkata')::date`.
- **Scope (applied before aggregation, in the database):**
  - Agent: only rows where the agent is the assignee/caller.
  - Manager: rows belonging to teams they manage (lead `assignedTeamId`,
    follow-up `teamId`/team members, calls by team members).
  - Admin / Super Admin: organization-wide.
- **Test calls:** `TelephonyCall.isTestCall = true` rows are excluded from
  every performance metric (they still appear in call history, labelled).
- **Soft-deleted leads** (`deletedAt IS NOT NULL`) are excluded from lead
  metrics.
- **Reservations are not calls.** Preview-mode activity creates no call
  rows and never counts toward call metrics.
- **Mock-provider test rows** exist only in the test database. In the dev
  database, counts come from whatever real rows exist; with no Exotel
  credentials configured, real call volume is zero and reports show that.
- **Retry:** each retry is a separate `TelephonyCall` row and counts as its
  own attempt. Completed-call counts count rows, not leads.
- **Duplicate webhook events** never create extra calls: webhooks link to
  the existing `TelephonyCall` by provider id.

## Follow-up metrics

Source model: `FollowUp` (+ `FollowUpHistory` for actions).

| Metric | Definition | Inclusion | Formula |
|---|---|---|---|
| Follow-ups due (period) | Follow-ups scheduled in the period | `scheduledAt` in range, any status | count |
| Follow-ups created | Rows created in the period | `createdAt` in range | count |
| Follow-ups completed | Rows completed in the period | `status=COMPLETED`, `completedAt` in range | count |
| Pending now | Open follow-ups not yet due | `status=PENDING`, `scheduledAt >= now` | count (snapshot) |
| Overdue now | Open follow-ups past their time | `status=PENDING`, `scheduledAt < now` | count (snapshot) |
| Cancelled | Rows cancelled in the period | `status=CANCELLED`, `cancelledAt` in range | count |
| Rescheduled | Reschedule actions in the period | `FollowUpHistory.action=RESCHEDULED`, `createdAt` in range | count of actions (one row can be rescheduled twice) |
| Completion rate | Completed ÷ scheduled in period × 100 | numerator as above; denominator = rows with `scheduledAt` in range | `computeRate`; null ("—") when denominator is 0 |
| Callback outcomes | Dispositions on calls linked to a follow-up | `TelephonyCall.followUps` non-empty, disposition set | group by disposition |

Lifecycle: `PENDING → COMPLETED | CANCELLED`; `OVERDUE` is derived, never
stored. Rescheduling updates the same row and appends a history entry with
the reason, so history is auditable and nothing is deleted.

## Call metrics

Source model: `TelephonyCall`. All exclude `isTestCall=true`.

| Metric | Definition | Inclusion | Formula |
|---|---|---|---|
| Calls initiated | Call rows created in the period | `createdAt` in range | count |
| Calls completed | Rows whose final status is COMPLETED | as above + `status=COMPLETED` | count |
| Calls failed | Rows whose final status is FAILED | as above + `status=FAILED` | count |
| Calls connected (answered) | Calls the provider confirmed answered | `answeredAt IS NOT NULL` (set only on the provider `CALL_ANSWERED` event) | count |
| Answer rate | Answered ÷ eligible attempts × 100 | eligible = status in ANSWERED/COMPLETED/BUSY/NO_ANSWER with `startedAt` set | `computeRate`; **null ("—") when no answered calls exist**, because the data cannot reliably distinguish answered from unanswered |
| Average duration | Mean talk time | rows with `durationSeconds IS NOT NULL` only | `AVG(durationSeconds)`, rounded; null when no such rows |
| Calls by day/status/disposition/campaign/agent | Group counts in the period | same base filter | groupBy |

Limitations: `durationSeconds` and `answeredAt` are only as reliable as
provider events. Without a real Exotel connection there are few or no
answered calls, so answer rate and average duration correctly show "—".

## Lead metrics

Source model: `Lead` (soft-deleted excluded). CRM status rules are the
existing Stage 3 meanings; conversion is **not** redefined here.

| Metric | Definition | Formula |
|---|---|---|
| Leads created | `createdAt` in period (in scope) | count |
| Leads assigned | Of those created, `assignedToId IS NOT NULL` | count |
| Leads converted | Of those created, `status = CONVERTED` | count |
| Conversion rate | Converted ÷ created × 100 | `computeRate`; null when created = 0 |
| Leads by source / status / campaign | Group counts (campaign via `CampaignLead`) | groupBy |
| Assignment distribution | Assigned vs unassigned; per-agent assigned counts | count / groupBy |

Note: a lead created in an earlier period that converts now does not count
in this period's conversion numerator. The rate is a cohort rate (created
in period), documented here so it stays reproducible.

## Campaign metrics

Source models: `Campaign`, `CampaignLead` (distinct from CRM status),
`TelephonyCall`, `ProgressiveAttempt`, `FollowUp`.

| Metric | Definition | Formula |
|---|---|---|
| Campaign leads | Active `CampaignLead` rows per campaign | count grouped by campaign-lead status (QUEUED/IN_PROGRESS/COMPLETED/SKIPPED/EXCLUDED) |
| Attempts | `ProgressiveAttempt` rows in period (manual dials are counted as calls initiated, not attempts) | count |
| Calls initiated / completed | `TelephonyCall` rows for the campaign in period | count |
| Interested | Calls with disposition INTERESTED in period | count |
| Follow-ups | Follow-up rows tagged with the campaign | count |
| Converted leads | Campaign leads whose CRM lead is CONVERTED | count |
| Conversion rate | Converted ÷ campaign leads × 100 | `computeRate` |
| Agent participation | Distinct agents with non-test calls in period | count distinct `agentId` |

## Agent performance

Per agent in scope, for the selected period: assigned leads (current
snapshot, `assignedToId = agent`, leads in scope), calls initiated /
completed / answered, average duration (non-null durations only),
follow-ups completed (`completedBy` period is not used; counted by the
follow-up's `agentId` with `completedAt` in period), overdue follow-ups
(snapshot of that agent's pending past-due rows), interested dispositions,
converted leads (assigned and CONVERTED, snapshot), active campaign
participation (`CampaignAgent.isActive`).

Agents are ranked by calls initiated in the period only. No composite
score is invented.

## Progressive dialer metrics

Source models: `ProgressiveSession`, `LeadReservation`,
`ProgressiveAttempt`, `TelephonyCall` (via attempt link).

| Metric | Definition |
|---|---|
| Sessions started | `ProgressiveSession.createdAt` in period |
| Leads reserved | `LeadReservation.reservedAt` in period (any later status) |
| Leads released / expired | Reservation rows in period whose status is RELEASED / EXPIRED |
| Attempts created | `ProgressiveAttempt` rows in period |
| Calls actually initiated | `TelephonyCall` rows linked from an attempt (`progressiveAttempts` non-empty), in period — reservations and preview activity never count here |
| Calls completed / failed | Same link, by final status |
| Awaiting disposition now | Sessions in DISPOSITION_REQUIRED (snapshot) |
| Retry-eligible now | Stage 7 monitoring eligibility for the single in-scope campaign; "—" (null) when more than one campaign is in scope, rather than a fabricated org-wide number |

Distinctions preserved: reserved ≠ presented ≠ initiated ≠ answered ≠
completed. Preview mode produces reservations and sessions only.

## Exports

- Types: calls, follow-ups, leads, campaigns, agents (CSV).
- Permission: `reports.export` plus the role's report scope, enforced in
  the export services exactly as on screen. An agent can only export their
  own rows; a manager only their teams'.
- Limit: 10,000 rows per export, enforced server-side. The on-screen
  report says so; exports never silently truncate without the limit being
  documented here and in the UI.
- Safety: values are quoted per CSV rules; cells starting with
  `= + - @ | %` are prefixed with `'` to block spreadsheet formula
  injection. No passwords, tokens, or provider credentials are included.
- Dates are formatted for the business user (IST display) via the shared
  formatter.

## Reminder limitations

There is no background worker or scheduler in this project. Reminders are
therefore limited to in-app indicators: due-today/overdue counts and
badges computed from `scheduledAt` at request time. No push, SMS, email or
WhatsApp reminder is sent. Automated notifications require a future
worker (e.g. a queue consumer polling `FollowUp` where
`scheduledAt <= now` and `status = PENDING`) — documented here, not built.

## Data limitations

- Without Exotel credentials and a verified real call, `answeredAt`,
  durations, and provider events are absent or sparse; answer rate and
  average duration show "—" instead of invented values.
- Recording playback is not offered: no verified secure recording
  retrieval exists. Call detail shows recording *status* only.
- Historical demo/sample numbers were removed from the dashboard in
  Stage 8; every widget reads persisted rows.
