# Artho Vista — Cloud Dialer & Sales CRM
## Complete Product Requirements, Technical Architecture & Implementation Guide

**Project:** Artho Vista Sales Dialer  
**Product Type:** Multi-Agent Browser-Based Cloud Dialer + CRM  
**Initial Capacity:** 30 Sales Agents  
**Calling Method:** Browser-Based WebRTC  
**Dialing Modes:** Manual Click-to-Call + Progressive Dialing  
**Primary Telephony Provider:** Exotel  
**Frontend:** Next.js + TypeScript  
**Backend:** Node.js + TypeScript  
**Database:** PostgreSQL + Prisma  
**Queue & Caching:** Redis + BullMQ  

---

# 1. PROJECT OVERVIEW

## 1.1 Project Objective

Build a centralized cloud-based sales dialer and CRM for Artho Vista that allows multiple sales agents to make outbound calls to customers directly from their web browsers.

The platform should provide:

- Centralized lead management.
- Multiple sales agents and managers.
- Scheme-wise sales campaigns.
- Browser-based outbound calling.
- Manual and automatic progressive dialing.
- Automatic lead assignment.
- Call recording and call history.
- Follow-up scheduling.
- Real-time agent monitoring.
- Campaign analytics.
- Agent performance reports.
- WhatsApp follow-up integration.
- Role-based access control.

The application should be designed for an initial team of 30 agents, with an architecture that can scale as the sales team grows.

## 1.2 Core Business Workflow

The primary business workflow is:

Lead Generation → Lead Import → Campaign Creation → Agent Assignment → Customer Calling → Call Disposition → Follow-up → Conversion.

Leads can originate from:

- Artho Vista website enquiry forms.
- Google Ads.
- Meta/Facebook Lead Ads.
- WhatsApp enquiries.
- Google Sheets.
- Excel/CSV uploads.
- Manual entry.
- Future CRM integrations.

## 1.3 Product Philosophy

This application is not just a dialer.

It is a complete internal sales management platform.

The CRM should be the central source of truth for leads, agents, assignments, campaigns, calls and follow-ups.

The telephony provider should handle actual audio connections and telephone network connectivity.

---

# 2. TECHNOLOGY STACK

Use the following technology stack.

| Layer | Technology |
|---|---|
| Frontend | Next.js App Router |
| Language | TypeScript |
| Styling | Tailwind CSS |
| UI Components | shadcn/ui |
| Icons | Lucide React |
| Backend | Node.js / TypeScript |
| API | REST API |
| Real-time | Socket.IO |
| Database | PostgreSQL |
| ORM | Prisma |
| Authentication | Auth.js or Clerk |
| Queue | BullMQ |
| Cache | Redis |
| Telephony | Exotel WebRTC SDK |
| File Storage | S3-compatible object storage |
| Charts | Recharts |
| Validation | Zod |
| Forms | React Hook Form |
| Deployment | Vercel + Persistent Node.js Hosting |
| Error Monitoring | Sentry |

## Important architecture decision

Use a modular monolith initially.

Do not start with microservices.

Maintain separate modules for authentication, CRM, campaigns, telephony, calling engine, reporting and notifications.

Use separate worker processes for background tasks.

Keep the telephony integration provider-independent so another calling provider can be integrated in the future.

---

# 3. SYSTEM ARCHITECTURE

The architecture should contain these layers.

## 3.1 Frontend Layer

Build three separate role-based workspaces:

1. Admin Dashboard.
2. Manager Dashboard.
3. Agent Dashboard.

All workspaces should share common UI components and authentication.

## 3.2 Backend Layer

Create the following backend modules:

- Authentication Module.
- User and Team Management Module.
- Lead Management Module.
- Campaign Management Module.
- Lead Distribution Engine.
- Telephony Integration Module.
- Call Orchestration Module.
- Agent Presence Management.
- Follow-up Management.
- Call Recording Management.
- Analytics and Reporting.
- Notification Management.
- Audit Logging.

## 3.3 Infrastructure Layer

Use:

- PostgreSQL for permanent application data.
- Redis for caching, distributed locks and queue coordination.
- BullMQ for background jobs.
- Socket.IO for real-time application updates.
- Private object storage for call recordings and documents.

## 3.4 Telephony Layer

Use Exotel as the initial telephony provider.

The system must support browser-based WebRTC calling.

Do not implement calling through the agent's personal mobile phone.

The agent should use:

- Desktop or laptop.
- Supported browser.
- Headset with microphone.
- Internet connection.

The customer should receive a normal telephone call.

The browser should establish its audio connection using the supported Exotel WebRTC SDK.

### Critical provider dependency

Before implementing the complete telephony module, confirm:

- Exotel WebRTC access for the account.
- Client WebSDK availability.
- Browser-based outbound PSTN calling.
- Agent registration and credential generation.
- Subscriber provisioning.
- Call initiation method.
- Supported call controls.
- Recording availability.
- Webhook configuration.
- Concurrent calling capacity.

Do not assume ordinary Exotel REST API access automatically enables browser calling.

Create a small working telephony proof of concept before building the full dialer.

---

# 4. USER ROLES AND PERMISSIONS

Implement strict Role-Based Access Control (RBAC).

## 4.1 Super Admin

Full access to the application.

Permissions:

- Manage administrators.
- Manage managers.
- Manage agents.
- Manage teams.
- Manage campaigns.
- Manage all leads.
- View all calls.
- Access call recordings.
- View reports.
- Configure integrations.
- Configure system settings.
- Manage DND lists.
- Access audit logs.

## 4.2 Admin

Permissions:

- Create and manage campaigns.
- Upload leads.
- Assign leads.
- Manage agents.
- Manage teams.
- Monitor calling activities.
- View reports.
- Access authorized recordings.
- Configure calling scripts.
- Manage dispositions.

## 4.3 Manager

Managers should only access their assigned teams.

Permissions:

- View assigned team.
- Monitor agent availability.
- View active calls.
- View team leads.
- Review authorized recordings.
- Monitor follow-ups.
- View agent performance.
- Export team reports.

Managers must not access unrelated teams.

## 4.4 Agent

Agents should only access their assigned leads and permitted campaigns.

Permissions:

- Login and logout.
- Set availability.
- Access assigned campaigns.
- View assigned leads.
- Make outbound calls.
- Use mute and hold.
- End calls.
- Add notes.
- Save dispositions.
- Schedule follow-ups.
- View own call history.
- View own performance statistics.

Agents must not access other agents' leads or recordings unless explicitly authorized.

---

# 5. APPLICATION MODULES

# 5.1 ADMIN DASHBOARD

Create a professional dashboard with a sidebar navigation.

### Sidebar

- Dashboard
- Agents
- Teams
- Campaigns
- Leads
- Call History
- Follow-ups
- Call Recordings
- Reports & Analytics
- Scripts
- DND Management
- Integrations
- Settings

### Dashboard Statistics

Display:

- Total Leads.
- New Leads Today.
- Total Agents.
- Available Agents.
- Agents on Calls.
- Paused Agents.
- Total Calls Today.
- Connected Calls.
- Missed Calls.
- Failed Calls.
- Average Talk Time.
- Total Talk Time.
- Conversion Rate.

### Dashboard Charts

Include:

1. Calls per day.
2. Connected versus unanswered calls.
3. Agent performance comparison.
4. Campaign-wise performance.
5. Lead status distribution.
6. Conversion trends.
7. Follow-up completion.

### Live Agent Monitoring

Display a real-time table:

| Agent | Team | Status | Campaign | Current Call | Duration |
|---|---|---|---|---|---|
| Agent 01 | Sales A | Available | PMEGP | - | - |
| Agent 02 | Sales A | On Call | CGTMSE | Active | 04:25 |
| Agent 03 | Sales B | Paused | MUDRA | - | - |

Live updates should happen through Socket.IO.

---

# 5.2 AGENT DASHBOARD

The agent dashboard is the most important workspace.

Design it for continuous usage during an entire sales shift.

### Agent Sidebar

- Dashboard.
- My Campaigns.
- Dialer.
- My Leads.
- Follow-ups.
- Call History.
- Performance.
- Profile and Settings.

### Agent Dashboard Statistics

Display:

- Calls Today.
- Connected Calls.
- Interested Leads.
- Follow-ups Due.
- Conversions.
- Total Talk Time.

### Availability Controls

Agents can select:

- Available.
- Paused.
- Break.
- Offline.

The backend must validate agent state transitions.

### Dialer Workspace

Build a dedicated dialer interface with three columns.

**Left Column — Lead Queue**

Display:

- Assigned campaign.
- Next available leads.
- Lead priority.
- Lead status.
- Search.
- Filters.
- Lead queue count.

**Center Column — Calling Interface**

Display:

- Customer name.
- Customer phone number.
- Business name.
- Business type.
- Scheme requirement.
- Lead source.
- Call status.
- Call timer.
- Call controls.

Calling controls:

- Call.
- End Call.
- Mute.
- Hold.
- Resume.
- Audio device selection.

**Right Column — CRM Panel**

Display:

- Customer details.
- Business requirements.
- Previous call history.
- Previous notes.
- Scheme information.
- Calling script.
- Call disposition.
- Follow-up scheduling.

The agent should not have to navigate to another page while on a call.

### Call Disposition Form

After each call, require the agent to select an outcome.

Suggested dispositions:

- Interested.
- Not Interested.
- Callback Required.
- No Answer.
- Busy.
- Switched Off.
- Invalid Number.
- Converted.
- Do Not Call.

Include:

- Notes.
- Next follow-up date.
- Next follow-up time.
- Lead status.
- Optional reason.

Some outcomes should require additional fields.

For example:

- Callback requires a scheduled date and time.
- Do Not Call must create a global suppression entry.
- Converted should update the lead pipeline.
- Interested should allow consultation follow-up.

After saving the outcome, automatically show the next eligible lead if the agent is using progressive dialing.

---

# 5.3 MANAGER DASHBOARD

Create a separate manager workspace.

Features:

- Team overview.
- Active agents.
- Available agents.
- Agents on calls.
- Paused agents.
- Team call statistics.
- Agent performance.
- Campaign performance.
- Follow-up tracking.
- Call recording review.
- Conversion reporting.

Managers should be able to filter by:

- Date.
- Agent.
- Team.
- Campaign.
- Scheme.
- Call outcome.

---

# 6. LEAD MANAGEMENT CRM

Build a complete lead management module.

## 6.1 Lead Fields

Each lead should contain:

- Customer name.
- Primary phone number.
- Alternate phone number.
- Email.
- Business name.
- Business type.
- Business location.
- Required scheme/service.
- Business requirement.
- Investment requirement.
- Lead source.
- Campaign.
- Assigned agent.
- Assigned team.
- Priority.
- Lead status.
- Last contacted date.
- Next follow-up date.
- Created date.
- Updated date.

## 6.2 Lead Sources

Support:

- Website.
- Google Ads.
- Meta Ads.
- WhatsApp.
- Google Sheets.
- Excel Import.
- Manual Entry.
- Referral.
- Other.

Preserve source and campaign attribution when importing leads.

## 6.3 Lead Status Pipeline

Use the following statuses:

- New.
- Assigned.
- Contacted.
- Interested.
- Follow-up.
- Converted.
- Not Interested.
- Invalid.
- Do Not Call.

Display leads in both table and Kanban formats.

## 6.4 Lead Import

Support CSV and Excel imports.

Import workflow:

1. Upload file.
2. Read file headers.
3. Allow column mapping.
4. Validate phone numbers.
5. Detect duplicates.
6. Preview records.
7. Show invalid records.
8. Confirm import.
9. Import valid leads.
10. Generate import report.

Never silently discard invalid rows.

## 6.5 Duplicate Detection

Use normalized E.164 phone numbers.

Provide configurable duplicate handling:

- Skip duplicate.
- Update existing record.
- Import as a separate record only with explicit authorization.

Do not allow two agents to actively call the same lead simultaneously.

---

# 7. CAMPAIGN MANAGEMENT

Campaigns are the foundation of the sales calling workflow.

Create a separate campaign management module.

## 7.1 Initial Artho Vista Campaigns

Support these campaign categories:

- PMEGP.
- CGTMSE.
- MUDRA.
- Startup India.
- BIRAC BIG.
- AHIDF.
- PM-FME.
- Stand-Up India.
- NAIFF.
- Website Development.
- Digital Marketing.
- Other Services.

Administrators should be able to create additional campaigns without changing application code.

## 7.2 Campaign Configuration

Each campaign should contain:

- Campaign name.
- Description.
- Campaign type.
- Scheme/service.
- Campaign status.
- Assigned agents.
- Assigned teams.
- Associated leads.
- Calling mode.
- Calling script.
- Lead priority.
- Maximum call attempts.
- Retry rules.
- Follow-up rules.
- Calling schedule.
- Start date.
- End date.

## 7.3 Campaign Status

- Draft.
- Active.
- Paused.
- Completed.
- Archived.

## 7.4 Campaign Calling Rules

Allow administrators to configure:

- Manual or progressive dialing.
- Maximum attempts per lead.
- Retry delay.
- Wrap-up duration.
- Calling schedule.
- Agent assignment strategy.
- Lead priority.
- Callback handling.

Respect customer consent, suppression status and permitted calling hours.

---

# 8. TELEPHONY INTEGRATION — EXOTEL WEBRTC

This is the core technical component.

Build a dedicated provider integration module.

Suggested structure:

`lib/telephony/`

- `provider.interface.ts`
- `exotel/exotel.provider.ts`
- `exotel/exotel.client.ts`
- `exotel/exotel.webhooks.ts`
- `exotel/exotel.types.ts`
- `exotel/exotel.mapper.ts`

## 8.1 Provider Interface

Create a provider abstraction with operations such as:

- Initialize agent.
- Register agent.
- Get agent credentials.
- Initiate outbound call.
- Hang up.
- Mute.
- Unmute.
- Hold.
- Resume.
- Get call status.
- Get recording reference.
- Process provider webhook.

Implement only the methods supported by the actual selected provider SDK.

Do not invent SDK functions or assume that every call control is available through the REST API.

## 8.2 Browser SDK Integration

The browser should:

1. Request microphone permission.
2. Initialize the supported WebRTC SDK.
3. Register the agent.
4. Establish a connection with the telephony platform.
5. Show connection status.
6. Allow outbound calls.
7. Display call status.
8. Handle disconnects.
9. Reconnect when appropriate.

Use the official Exotel SDK documentation for exact package installation, initialization and method names.

## 8.3 Secure Credential Management

Never expose:

- Exotel API key.
- Exotel API token.
- Account-level credentials.
- Private signing secrets.

Store these in server-side environment variables.

Use short-lived agent-specific credentials wherever supported.

## 8.4 Browser Call Workflow

Agent Login → Agent Authentication → SDK Initialization → Agent Registration → Lead Selection → Call Initiation → Customer Connection → Call Events → Call Completion → Disposition.

The application must store its internal call record before initiating the provider call.

## 8.5 Call Controls

Support:

- Call.
- Hangup.
- Mute.
- Unmute.
- Hold.
- Resume.
- Audio input selection.
- Audio output selection.
- Call timer.
- Connection status.

Use actual provider SDK capabilities and browser APIs.

---

# 9. MANUAL DIALER

Manual mode allows an agent to select a lead and initiate an outbound call.

Workflow:

1. Agent selects campaign.
2. Agent opens lead.
3. System checks eligibility.
4. System reserves the lead.
5. Agent clicks Call.
6. Backend creates call attempt.
7. Browser SDK initiates call.
8. Customer is connected.
9. Call status updates.
10. Agent ends call.
11. Agent enters disposition.
12. System saves call result.
13. Lead is released or retained according to its follow-up state.

An agent must not start multiple simultaneous customer calls unless explicitly supported by a future authorized feature.

---

# 10. PROGRESSIVE DIALER

Progressive dialing should automatically initiate one customer call at a time for an available agent.

This is the first automated calling mode.

## 10.1 Workflow

1. Agent selects a progressive campaign.
2. Agent changes status to Available.
3. Backend checks campaign eligibility.
4. Lead allocation service finds the next eligible lead.
5. System atomically reserves the lead.
6. Lead appears on the agent screen.
7. Browser SDK initiates the call.
8. Call events update the backend.
9. Agent handles the conversation.
10. Agent saves disposition.
11. System applies follow-up rules.
12. Agent receives the next lead.

## 10.2 Lead Allocation Rules

Implement:

- Campaign-specific lead selection.
- Priority-based ordering.
- Fair distribution.
- Agent availability validation.
- Duplicate prevention.
- Active lead locking.
- Callback priority.
- Maximum retry enforcement.
- DND suppression.
- Campaign pause handling.

## 10.3 Concurrency Management

Use PostgreSQL transactions and Redis coordination.

Do not let every browser independently fetch and claim the next lead.

The backend must be the authoritative allocation service.

Implement:

- Atomic lead reservations.
- Reservation expiration.
- Idempotent call requests.
- Active call constraints.
- Database row locking.
- Stale reservation cleanup.

Use PostgreSQL as the source of truth.

Redis is a coordination and performance layer, not the only place where lead ownership is stored.

## 10.4 Progressive Dialer Controls

Agent controls:

- Start Dialing.
- Pause Dialing.
- Resume Dialing.
- Switch to Manual Mode.

Admin controls:

- Pause Campaign.
- Resume Campaign.
- Stop Campaign.
- Change campaign priority.
- Change calling rules.

Never initiate another call after an agent has been paused or the campaign has been stopped.

---

# 11. AGENT STATE MANAGEMENT

Implement a server-controlled agent state machine.

States:

- OFFLINE.
- AVAILABLE.
- DIALING.
- RINGING.
- ON_CALL.
- WRAP_UP.
- PAUSED.

Expected flow:

OFFLINE → AVAILABLE → DIALING → RINGING → ON_CALL → WRAP_UP → AVAILABLE.

Other transitions should handle:

- Call failures.
- No answer.
- Busy.
- Network disconnection.
- Agent breaks.
- Browser closure.
- Provider disconnection.

Use heartbeat monitoring to detect inactive sessions.

Never rely exclusively on browser state to determine whether an agent is available.

---

# 12. CALL LIFECYCLE AND WEBHOOKS

Build a secure webhook endpoint:

`POST /api/webhooks/exotel`

## 12.1 Webhook Processing

Workflow:

1. Receive provider callback.
2. Verify authenticity using the supported provider verification mechanism.
3. Save raw event in webhook inbox.
4. Acknowledge promptly.
5. Process asynchronously.
6. Identify call using provider call ID.
7. Deduplicate event.
8. Normalize provider status.
9. Update internal call record.
10. Broadcast Socket.IO event.
11. Update reporting data.

## 12.2 Internal Call Status

- QUEUED.
- INITIATED.
- RINGING.
- ANSWERED.
- COMPLETED.
- BUSY.
- NO_ANSWER.
- FAILED.
- CANCELED.

Preserve raw provider statuses separately.

Do not assume webhooks arrive in chronological order.

Use idempotent processing and valid state transitions.

## 12.3 Reconciliation

Implement a scheduled worker to detect:

- Stuck calls.
- Missing terminal events.
- Expired reservations.
- Inactive agent sessions.
- Unprocessed webhooks.

Use provider call lookup where supported.

---

# 13. DATABASE ARCHITECTURE

Use PostgreSQL with Prisma.

Use UUID primary keys and proper database constraints.

Create the following models.

## 13.1 Identity

- users
- teams
- team_members
- agent_presence
- agent_sessions
- agent_status_events

## 13.2 CRM

- leads
- lead_sources
- lead_tags
- tags
- lead_notes
- lead_assignments
- lead_status_history
- lead_reservations

## 13.3 Campaigns

- campaigns
- campaign_agents
- campaign_leads
- campaign_rules
- campaign_schedules
- calling_scripts

## 13.4 Telephony

- calls
- call_events
- call_recordings
- dispositions
- call_dispositions
- provider_accounts
- provider_call_mappings

## 13.5 Operations

- follow_ups
- do_not_call_entries
- agent_breaks

## 13.6 Reliability and Auditing

- webhook_inbox
- outbox_events
- idempotency_keys
- audit_logs
- integration_logs

## 13.7 Important Relationships

- One team contains multiple agents.
- One manager can manage one or more teams.
- One campaign contains multiple leads.
- One campaign can have multiple agents.
- One lead can have multiple call records.
- One agent can handle multiple leads.
- One lead can have multiple follow-ups.
- Every call belongs to an agent and a lead.
- Every call can have multiple events.
- Every call can have one final disposition.
- Every call can have a recording reference.

Keep leads, calls and follow-ups as separate entities.

Never overwrite historical call records when a lead is updated.

## 13.8 Database Constraints

Implement:

- Unique email addresses.
- Unique provider call IDs.
- Unique provider event IDs.
- One active reservation per lead.
- One active customer call per agent.
- Foreign key integrity.
- Indexed phone numbers.
- Indexed campaign and status fields.
- Indexed follow-up dates.
- Indexed call timestamps.

For active reservations, use a PostgreSQL partial unique index.

Use Prisma migrations and version-control all schema changes.

---

# 14. API ARCHITECTURE

Use REST APIs with authenticated requests and Zod validation.

## Authentication

- POST `/api/auth/login`
- POST `/api/auth/logout`
- GET `/api/auth/me`

## Agents

- GET `/api/agents`
- GET `/api/agents/me/stats`
- PATCH `/api/agents/me/presence`
- PATCH `/api/agents/:id`

## Leads

- GET `/api/leads`
- POST `/api/leads`
- POST `/api/leads/import`
- GET `/api/leads/:id`
- PATCH `/api/leads/:id`
- POST `/api/leads/:id/assign`
- POST `/api/leads/:id/notes`

## Campaigns

- GET `/api/campaigns`
- POST `/api/campaigns`
- GET `/api/campaigns/:id`
- PATCH `/api/campaigns/:id`
- POST `/api/campaigns/:id/agents`
- POST `/api/campaigns/:id/leads`
- POST `/api/campaigns/:id/start`
- POST `/api/campaigns/:id/pause`

## Calling

- POST `/api/calls/start`
- POST `/api/calls/:id/end`
- GET `/api/calls/:id`
- GET `/api/calls/history`
- POST `/api/calls/:id/disposition`

## Dialer

- POST `/api/dialer/start`
- POST `/api/dialer/pause`
- POST `/api/dialer/resume`
- POST `/api/dialer/next-lead`

## Telephony

- POST `/api/telephony/token`
- POST `/api/webhooks/exotel`
- GET `/api/telephony/recordings/:id`

## Reporting

- GET `/api/reports/overview`
- GET `/api/reports/agents`
- GET `/api/reports/campaigns`
- GET `/api/reports/calls`

Enforce role and ownership checks on every endpoint.

---

# 15. REAL-TIME COMMUNICATION

Use Socket.IO.

Create authenticated rooms:

- `user:{userId}`
- `team:{teamId}`
- `campaign:{campaignId}`
- `role:admin`

Events:

- `agent:presence`
- `call:status`
- `lead:assigned`
- `dialer:next-lead`
- `followup:reminder`
- `manager:agent-update`
- `campaign:stats`

All events should be authorized before broadcasting.

Do not expose full customer records or recording links through unrestricted broadcasts.

Use Socket.IO for application updates only.

Do not transport actual call audio through Socket.IO.

---

# 16. FOLLOW-UP MANAGEMENT

Build a dedicated follow-up system.

Features:

- Schedule callback.
- Assign follow-up to agent.
- Select date and time.
- Follow-up reminders.
- Overdue follow-ups.
- Completed follow-ups.
- Reschedule.
- Follow-up history.

When a callback is scheduled, it should appear in the appropriate agent's queue.

Callback ownership should be preserved unless an administrator reassigns it.

Use BullMQ for scheduled notifications and background jobs.

---

# 17. CALL RECORDING

Call recording should be handled by the telephony provider.

The application should store recording references and metadata.

Features:

- Recording availability.
- Recording playback.
- Call duration.
- Agent information.
- Customer information.
- Campaign information.
- Recording access permissions.
- Retention policy.
- Download permission for authorized users.

Use private object storage.

Do not expose permanent public recording URLs.

Use short-lived signed URLs after authorization.

Verify whether the chosen Exotel integration supports the required recording configuration and APIs.

Store recordings securely and implement appropriate consent, notice, access and retention policies.

---

# 18. ANALYTICS AND REPORTING

## 18.1 Agent Metrics

- Total calls.
- Connected calls.
- Unanswered calls.
- Failed calls.
- Answer rate.
- Total talk time.
- Average talk time.
- Average wrap-up time.
- Interested leads.
- Follow-ups.
- Conversions.
- Conversion rate.

## 18.2 Campaign Metrics

- Total leads.
- Assigned leads.
- Contacted leads.
- Total attempts.
- Connected calls.
- Interested leads.
- Converted leads.
- Conversion rate.
- Cost per lead, where cost data is available.

## 18.3 Reports

Support filters:

- Today.
- Yesterday.
- Last 7 days.
- Last 30 days.
- Custom date range.
- Agent.
- Team.
- Campaign.
- Scheme.
- Lead source.

Allow CSV and Excel export.

Use server-side aggregation for larger datasets.

---

# 19. WHATSAPP INTEGRATION

Plan a future WhatsApp integration.

Potential features:

- Send scheme details.
- Send required document lists.
- Send consultation information.
- Send follow-up messages.
- Send website links.
- Track message delivery.

Use an authorized WhatsApp Business API provider.

Use approved message templates where required.

Maintain consent and opt-out records.

Do not use unofficial WhatsApp automation.

---

# 20. AI FEATURES — FUTURE PHASE

Do not make AI features part of the first MVP.

Design the system so these can be added later.

Potential features:

- Automatic call transcription.
- AI call summaries.
- Customer intent detection.
- Lead scoring.
- Call quality evaluation.
- Sales script adherence.
- Conversation insights.
- Automatic follow-up suggestions.
- Scheme recommendation.

AI should not independently make financial eligibility promises or guarantee government scheme approval.

All scheme-related information should be reviewed and maintained by authorized Artho Vista personnel.

---

# 21. SECURITY AND COMPLIANCE

Security is mandatory.

Implement:

- Secure authentication.
- Role-based access control.
- Server-side permission checks.
- HTTPS.
- Secure session handling.
- Password hashing where password authentication is used.
- Rate limiting.
- Input validation.
- Webhook authenticity verification.
- API credential protection.
- Audit logging.
- Recording access restrictions.
- Customer data masking.
- Secure file uploads.
- Database backups.
- Session expiration.
- Protection against duplicate calls.

## Indian Telecom Compliance

Before production deployment, verify current requirements with the telecom provider and appropriate compliance adviser.

Account for:

- TRAI commercial communication requirements.
- Applicable DLT registration.
- Approved commercial calling arrangements.
- DND restrictions.
- Customer consent.
- Calling-hour restrictions.
- Approved caller identity.
- Suppression lists.
- Recording notices and applicable privacy requirements.

A phone number imported from a spreadsheet or received through an advertisement is not automatically proof of valid calling consent.

Implement a global Do Not Call mechanism.

A customer opting out must be excluded from future campaigns unless an applicable lawful basis and process permit otherwise.

---

# 22. DEPLOYMENT ARCHITECTURE

Recommended infrastructure:

| Component | Hosting |
|---|---|
| Next.js Frontend | Vercel |
| Node.js API | Persistent VPS / Container |
| Socket.IO | Persistent Node.js Server |
| Background Workers | Separate Node.js Process |
| PostgreSQL | Managed PostgreSQL |
| Redis | Managed Redis |
| Recordings | S3-compatible Object Storage |
| Monitoring | Sentry |
| Logs | Centralized Logging |

Do not run persistent Socket.IO connections or long-running BullMQ workers inside ordinary short-lived serverless functions.

## Environment Variables

Use server-side environment variables.

```env
DATABASE_URL=
REDIS_URL=

AUTH_SECRET=
NEXT_PUBLIC_APP_URL=

EXOTEL_API_KEY=
EXOTEL_API_TOKEN=
EXOTEL_ACCOUNT_SID=
EXOTEL_BASE_URL=

EXOTEL_WEBRTC_APP_ID=
EXOTEL_WEBRTC_CLIENT_CONFIG=

S3_BUCKET=
S3_ACCESS_KEY=
S3_SECRET_KEY=
```

These are illustrative variable names.

Use the exact credential and configuration requirements provided by Exotel.

Never expose private API keys using NEXT_PUBLIC variables.

---

# 23. PROJECT FOLDER STRUCTURE

Use a modular folder structure.

```text
arthovista-dialer/
│
├── app/
│   ├── (auth)/
│   │   └── login/
│   │
│   ├── admin/
│   │   ├── dashboard/
│   │   ├── agents/
│   │   ├── teams/
│   │   ├── campaigns/
│   │   ├── leads/
│   │   ├── calls/
│   │   ├── recordings/
│   │   └── reports/
│   │
│   ├── manager/
│   │   ├── dashboard/
│   │   ├── team/
│   │   ├── agents/
│   │   └── reports/
│   │
│   ├── agent/
│   │   ├── dashboard/
│   │   ├── dialer/
│   │   ├── campaigns/
│   │   ├── leads/
│   │   ├── follow-ups/
│   │   └── history/
│   │
│   └── api/
│       ├── auth/
│       ├── agents/
│       ├── leads/
│       ├── campaigns/
│       ├── calls/
│       ├── dialer/
│       ├── telephony/
│       ├── webhooks/
│       └── reports/
│
├── components/
│   ├── ui/
│   ├── dashboard/
│   ├── dialer/
│   ├── crm/
│   ├── campaigns/
│   ├── agents/
│   ├── reports/
│   └── shared/
│
├── modules/
│   ├── auth/
│   ├── users/
│   ├── teams/
│   ├── leads/
│   ├── campaigns/
│   ├── telephony/
│   ├── calling/
│   ├── followups/
│   └── analytics/
│
├── lib/
│   ├── db.ts
│   ├── redis.ts
│   ├── auth.ts
│   ├── socket.ts
│   ├── permissions.ts
│   ├── validation/
│   └── utils/
│
├── workers/
│   ├── lead-distribution.ts
│   ├── call-events.ts
│   ├── webhook-processing.ts
│   ├── followup-reminders.ts
│   └── reconciliation.ts
│
├── prisma/
│   ├── schema.prisma
│   └── migrations/
│
├── types/
│
└── tests/
    ├── unit/
    ├── integration/
    └── e2e/
```

Adjust the structure as necessary, but preserve the separation between application UI, business logic, telephony and background processing.

---

# 24. UI/UX DESIGN REQUIREMENTS

Build a professional, modern SaaS interface.

Design principles:

- Clean and minimal.
- Enterprise CRM appearance.
- Responsive desktop-first layout.
- Consistent sidebar.
- Clear typography.
- Professional tables.
- Good spacing.
- Clear status badges.
- Interactive charts.
- Accessible forms.
- Proper loading and error states.

The agent dialer should prioritize calling controls and customer information.

Avoid unnecessary animations and distracting UI elements.

Use shadcn/ui components and Lucide icons.

Create reusable components for:

- Data tables.
- Filters.
- Search.
- Pagination.
- Statistics cards.
- Charts.
- Status badges.
- Confirmation dialogs.
- Form controls.
- Call controls.
- Lead details.
- Recording player.

Do not create decorative buttons that have no functionality.

All interactive controls must be connected to actual application logic.

---

# 25. DEVELOPMENT ROADMAP

Build the application in phases.

## Phase 1 — Foundation

- Project setup.
- Next.js and TypeScript.
- PostgreSQL.
- Prisma.
- Authentication.
- RBAC.
- Admin dashboard.
- Agent dashboard.
- Manager dashboard.
- Team management.

## Phase 2 — CRM

- Lead CRUD.
- CSV/Excel import.
- Duplicate detection.
- Lead assignments.
- Campaign management.
- Lead status management.
- Follow-up scheduling.
- Notes and history.

## Phase 3 — Telephony Proof of Concept

Before building the complete dialer:

- Obtain Exotel WebRTC access.
- Create a test agent.
- Initialize the browser SDK.
- Test microphone permission.
- Register agent.
- Make test outbound call.
- Verify customer audio.
- Verify agent audio.
- Test mute and hangup.
- Verify call status events.
- Test browser disconnection.

Do not proceed to the full progressive calling engine until this works reliably.

## Phase 4 — Manual Dialer

- Call initiation.
- Call status.
- Call timer.
- Call controls.
- Call history.
- Call dispositions.
- Call notes.
- Call recordings.

## Phase 5 — Progressive Dialer

- Lead allocation service.
- Atomic reservations.
- Redis.
- BullMQ.
- Automatic next lead.
- Pause/resume.
- Retry rules.
- Callback priority.
- Stale reservation cleanup.

## Phase 6 — Monitoring and Analytics

- Real-time agent monitoring.
- Team reports.
- Campaign analytics.
- Agent statistics.
- Recording access.
- CSV/Excel exports.

## Phase 7 — Production Hardening

- Security review.
- Compliance review.
- Load testing.
- 30-agent concurrency testing.
- Webhook reliability testing.
- Database backup.
- Monitoring.
- Production deployment.

## Phase 8 — Future Enhancements

- WhatsApp Business integration.
- Google Sheets integration.
- Website lead integration.
- Meta Lead Ads integration.
- AI summaries.
- AI call scoring.
- Advanced analytics.

---

# 26. PRODUCTION ACCEPTANCE TESTS

The application is not ready for production until these scenarios work.

| Test | Expected Result |
|---|---|
| 30 agents login | All sessions work |
| 30 concurrent browser calls | Calls work within provider capacity |
| Same lead requested by two agents | Only one receives reservation |
| Agent refreshes browser | State is recovered safely |
| Internet disconnects | Stale session is detected |
| Duplicate webhook | No duplicate call records |
| Provider request fails | Error is logged and reservation released |
| Redis restarts | PostgreSQL data remains intact |
| Campaign is paused | New calls stop |
| Customer opts out | Future calling is blocked |
| Manager views team | Only authorized team is visible |
| Agent accesses another agent's lead | Access denied |
| Recording URL is accessed without permission | Access denied |
| Callback is scheduled | Lead appears in follow-up queue |
| Call completes | Final disposition can be saved |

Run load tests and controlled real-device tests before production.

---

# 27. IMPLEMENTATION INSTRUCTIONS FOR ANTIGRAVITY

Follow these instructions strictly while developing.

## General Rules

1. Build a working application, not just static UI mockups.
2. Use the specified technology stack unless a genuine technical limitation requires a change.
3. Use TypeScript throughout.
4. Use Prisma migrations for database changes.
5. Implement proper server-side validation.
6. Implement RBAC from the beginning.
7. Keep business logic outside React components.
8. Use reusable components.
9. Keep API credentials secure.
10. Implement proper error handling.
11. Add loading, empty and error states.
12. Make the application responsive.
13. Maintain clean and modular code.
14. Do not use hardcoded dashboard statistics in production.
15. Use realistic seed data for development.
16. Do not pretend that telephony integration works if actual credentials are missing.
17. Do not invent Exotel SDK methods or API endpoints.
18. Refer to official Exotel documentation before implementing provider-specific methods.
19. Keep telephony integration isolated behind a provider interface.
20. Write automated tests for important business logic.

## Development Execution Strategy

Do not attempt to generate the entire application in one step.

Implement one phase at a time.

After each phase:

- Run TypeScript checks.
- Run ESLint.
- Run database migrations.
- Run automated tests.
- Verify the UI.
- Verify API responses.
- Fix errors before moving forward.

Maintain a `PROJECT_STATUS.md` file that records:

- Completed modules.
- Pending modules.
- Known issues.
- Database changes.
- API implementation status.
- Integration requirements.
- Testing results.
- Next development tasks.

Maintain a `TECHNICAL_DECISIONS.md` file to document significant architectural decisions.

Maintain a `.env.example` file containing variable names without real credentials.

## Final Deliverable

Build a complete, functional Artho Vista Cloud Dialer and Sales CRM with:

- Three role-based dashboards.
- Multi-agent support.
- Campaign-wise lead management.
- Browser-based WebRTC calling.
- Manual click-to-call.
- Progressive dialing.
- Call recording.
- Call history.
- Follow-up automation.
- Real-time agent monitoring.
- Analytics and reporting.
- Secure and scalable backend.

The application must be ready for a controlled 30-agent production pilot after all provider, compliance, security and concurrency tests have passed.

---

# 28. OFFICIAL TECHNICAL REFERENCES

Use official documentation as the source of truth.

### Exotel
- WebRTC SDK: https://developer.exotel.com/
- Browser Calling: https://developer.exotel.com/
- Exotel API documentation: https://developer.exotel.com/

Confirm the exact SDK and API documentation applicable to the enabled Exotel product.

### Next.js
https://nextjs.org/docs

### Prisma
https://www.prisma.io/docs

### PostgreSQL
https://www.postgresql.org/docs/

### Redis
https://redis.io/docs/

### BullMQ
https://docs.bullmq.io/

### Socket.IO
https://socket.io/docs/v4/

### shadcn/ui
https://ui.shadcn.com/

### TRAI
https://www.trai.gov.in/

---

**END OF PROJECT SPECIFICATION**

**Project Name: Artho Vista Cloud Dialer & Sales CRM**  
**Primary Goal: Build a reliable, browser-based multi-agent sales calling platform for Artho Vista, initially supporting 30 agents with manual and progressive dialing.**