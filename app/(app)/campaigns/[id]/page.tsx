import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CampaignBadges } from "@/components/campaigns/campaign-badges";
import {
  AssignmentManager,
  CampaignLeadsManager,
  CampaignLeadRowActions,
  CampaignLifecycleActions,
  RemoveAgentButton,
  RemoveTeamButton,
  RulesScheduleEditor,
  ScriptEditor,
  ScriptVersionActions,
} from "@/components/campaigns/campaign-actions";
import { Panel } from "@/components/shared/panel";
import { StatusBadge } from "@/components/shared/status-badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import {
  CAMPAIGN_LEAD_STATUS_LABELS,
  CAMPAIGN_PRIORITY_LABELS,
  CAMPAIGN_TYPE_LABELS,
  DAY_LABELS,
  LEAD_PRIORITY_MODE_LABELS,
} from "@/lib/campaigns/constants";
import { formatDate, formatDateTime } from "@/lib/format";
import { LEAD_PRIORITY_LABELS, LEAD_STATUS_LABELS } from "@/lib/leads/constants";
import {
  getCampaignActivity,
  getCampaignDetail,
  getCampaignLeadStats,
  listAssignOptions,
  listCampaignLeadCandidates,
  listCampaignLeads,
  listCampaignScripts,
} from "@/lib/services/campaigns";
import { db } from "@/lib/db";
import { ProgressiveManagerControls } from "@/components/campaigns/progressive-controls";
import {
  getProgressiveGate,
  getProgressiveMonitoring,
  getRuleForCampaign,
} from "@/lib/services/progressive";
import { isAppError } from "@/lib/errors";

export const metadata: Metadata = { title: "Campaign details" };

type Tab = "overview" | "leads" | "agents" | "teams" | "script" | "rules" | "progressive" | "activity";

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "leads", label: "Leads" },
  { id: "agents", label: "Agents" },
  { id: "teams", label: "Teams" },
  { id: "script", label: "Calling Script" },
  { id: "rules", label: "Rules & Schedule" },
  { id: "progressive", label: "Progressive" },
  { id: "activity", label: "Activity" },
];

function validTab(value: string | undefined): Tab {
  return TABS.some((tab) => tab.id === value) ? (value as Tab) : "overview";
}

export default async function CampaignDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requireUser();
  const { id } = await params;
  const query = await searchParams;
  const tab = validTab(typeof query.tab === "string" ? query.tab : undefined);
  const leadPage = Number(typeof query.leadPage === "string" ? query.leadPage : 1) || 1;
  const leadStatusFilter = typeof query.leadStatus === "string" && query.leadStatus ? query.leadStatus : undefined;

  let detail;
  try {
    detail = await getCampaignDetail(actor, id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }

  const campaign = detail;
  const canEdit = can(actor.role, "campaigns.edit");
  const canActivate = can(actor.role, "campaigns.activate");
  const canAssignLeads = can(actor.role, "campaigns.assignLeads");
  const canAssignAgents = can(actor.role, "campaigns.assignAgents");
  const canManageScripts = can(actor.role, "campaigns.manageScripts");
  const canDial = can(actor.role, "calls.dial");
  const isAgent = actor.role === "AGENT";

  const [leadStats, scripts, assignOptions] = await Promise.all([
    getCampaignLeadStats(actor, campaign.id),
    listCampaignScripts(actor, campaign.id),
    canAssignAgents ? listAssignOptions(actor, campaign.id) : Promise.resolve({ teams: [], agents: [] }),
  ]);

  const leadList = tab === "leads" || isAgent
    ? await listCampaignLeads(actor, campaign.id, {
        page: leadPage,
        pageSize: 20,
        campaignStatus: leadStatusFilter,
      })
    : null;

  const candidates = canAssignLeads && tab === "leads"
    ? await listCampaignLeadCandidates(actor, campaign.id, { pageSize: 50, excludeDnd: true })
    : null;

  const [sources, tags] = canAssignLeads && tab === "leads"
    ? await Promise.all([
        db.leadSource.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
        db.leadTag.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      ])
    : [[], []];

  const activity = tab === "activity" && !isAgent
    ? await getCampaignActivity(actor, campaign.id)
    : [];

  const canProgressive = can(actor.role, "progressive.configure") || can(actor.role, "progressive.control");
  const [progressiveRule, progressiveMonitoring, progressiveGate] =
    tab === "progressive" && !isAgent
      ? await Promise.all([
          getRuleForCampaign(campaign.id),
          getProgressiveMonitoring(actor, campaign.id),
          getProgressiveGate(),
        ])
      : [null, null, null];

  const campaignRule = campaign.rules[0] ?? null;

  const metrics: Array<[string, number | string]> = isAgent
    ? [
        ["Total leads", leadStats.total],
        ["Queued", leadStats.byStatus.QUEUED],
        ["In progress", leadStats.byStatus.IN_PROGRESS],
        ["Completed", leadStats.byStatus.COMPLETED],
        ["Skipped", leadStats.byStatus.SKIPPED],
        ["Excluded", leadStats.byStatus.EXCLUDED],
        ["Assigned agents", campaign.agents.filter((a) => a.isActive).length],
        ["Assigned teams", campaign.teams.filter((t) => t.isActive).length],
      ]
    : [
        ["Total leads", leadStats.total],
        ["Queued", leadStats.byStatus.QUEUED],
        ["In progress", leadStats.byStatus.IN_PROGRESS],
        ["Completed", leadStats.byStatus.COMPLETED],
        ["Skipped", leadStats.byStatus.SKIPPED],
        ["Excluded", leadStats.byStatus.EXCLUDED],
        ["Assigned agents", campaign.agents.filter((a) => a.isActive).length],
        ["Assigned teams", campaign.teams.filter((t) => t.isActive).length],
      ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">
            <Link href="/campaigns" className="hover:text-accent">Campaigns</Link> / {campaign.campaignCode}
          </p>
          <h1 className="mt-1 truncate text-2xl font-semibold tracking-tight">{campaign.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <CampaignBadges.Status status={campaign.status} />
            <StatusBadge tone="neutral">{CAMPAIGN_TYPE_LABELS[campaign.campaignType]}</StatusBadge>
            <CampaignBadges.Priority priority={campaign.priority} />
            <span className="text-xs text-muted-foreground">
              {formatDate(campaign.startDate)} → {formatDate(campaign.endDate)} · {campaign.timezone}
            </span>
          </div>
        </div>
        <CampaignLifecycleActions
          campaignId={campaign.id}
          status={campaign.status}
          canEdit={canEdit}
          canActivate={canActivate}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {metrics.map(([label, value]) => (
          <div key={label} className="rounded-xl border border-border bg-surface px-4 py-3 shadow-panel">
            <p className="text-xs font-medium text-muted-foreground">{label}</p>
            <p className="mt-1 text-2xl font-semibold tracking-tight">{value}</p>
          </div>
        ))}
      </div>

      <nav aria-label="Campaign sections" className="flex flex-wrap gap-1 border-b border-border">
        {TABS.filter((item) => !isAgent || ["overview", "leads", "script"].includes(item.id)).map((item) => (
          <Link
            key={item.id}
            href={`/campaigns/${campaign.id}?tab=${item.id}`}
            aria-current={tab === item.id ? "page" : undefined}
            className={`rounded-t-lg px-3 py-2 text-[13px] font-medium ${
              tab === item.id
                ? "border border-b-surface bg-surface text-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {item.label}
          </Link>
        ))}
        {isAgent ? (
          <span className="ml-2 px-2 py-2 text-xs text-muted-foreground">
            You see the active calling script and your assigned campaign leads.
          </span>
        ) : null}
      </nav>

      {tab === "overview" ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel title="About this campaign" description={campaign.campaignCode}>
            <dl className="space-y-3 px-5 py-4 text-[13px]">
              <div>
                <dt className="font-medium text-muted-foreground">Description</dt>
                <dd className="mt-0.5 text-foreground">{campaign.description ?? "—"}</dd>
              </div>
              <div>
                <dt className="font-medium text-muted-foreground">Objective</dt>
                <dd className="mt-0.5 text-foreground">{campaign.objective ?? "—"}</dd>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <dt className="font-medium text-muted-foreground">Type</dt>
                  <dd>{CAMPAIGN_TYPE_LABELS[campaign.campaignType]}</dd>
                </div>
                <div>
                  <dt className="font-medium text-muted-foreground">Priority</dt>
                  <dd>{CAMPAIGN_PRIORITY_LABELS[campaign.priority]}</dd>
                </div>
                <div>
                  <dt className="font-medium text-muted-foreground">Start date</dt>
                  <dd>{formatDate(campaign.startDate)}</dd>
                </div>
                <div>
                  <dt className="font-medium text-muted-foreground">End date</dt>
                  <dd>{formatDate(campaign.endDate)}</dd>
                </div>
                <div>
                  <dt className="font-medium text-muted-foreground">Timezone</dt>
                  <dd>{campaign.timezone}</dd>
                </div>
                <div>
                  <dt className="font-medium text-muted-foreground">Created by</dt>
                  <dd>{campaign.createdBy.name} · {formatDateTime(campaign.createdAt)}</dd>
                </div>
              </div>
            </dl>
          </Panel>

          <Panel title="Teams and agents" description="Currently assigned">
            <div className="space-y-4 px-5 py-4 text-[13px]">
              <div>
                <p className="font-medium">Teams</p>
                {campaign.teams.filter((t) => t.isActive).length === 0 ? (
                  <p className="mt-1 text-muted-foreground">No teams assigned yet.</p>
                ) : (
                  <ul className="mt-1 space-y-1">
                    {campaign.teams.filter((t) => t.isActive).map((team) => (
                      <li key={team.id}>{team.team.name} <span className="text-muted-foreground">· Manager: {team.team.manager?.name ?? "—"}</span></li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <p className="font-medium">Agents</p>
                {campaign.agents.filter((a) => a.isActive).length === 0 ? (
                  <p className="mt-1 text-muted-foreground">No agents assigned yet.</p>
                ) : (
                  <ul className="mt-1 space-y-1">
                    {campaign.agents.filter((a) => a.isActive).map((agent) => (
                      <li key={agent.id}>
                        {agent.agent.name}
                        <span className="text-muted-foreground"> · {agent.agent.teamMembership?.team.name ?? "No team"} · {agent.agent.presence?.status ?? "OFFLINE"}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                These are campaign CRM metrics. Call outcomes belong to the future telephony stage.
              </p>
            </div>
          </Panel>
        </div>
      ) : null}

      {tab === "leads" ? (
        <Panel
          title="Campaign leads"
          description="Campaign status is separate from CRM lead status. Removing a lead here does not delete the CRM record."
          bodyClassName="overflow-x-auto"
        >
          <div className="px-5 py-4">
            <form method="get" className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="tab" value="leads" />
              <div>
                <label htmlFor="lead-status-filter" className="mb-1 block text-[11px] font-medium text-muted-foreground">
                  Campaign status
                </label>
                <select
                  id="lead-status-filter"
                  name="leadStatus"
                  defaultValue={leadStatusFilter ?? ""}
                  className="h-9 rounded-lg border border-input bg-surface px-2.5 text-[13px] shadow-panel outline-none"
                >
                  <option value="">Any status</option>
                  {Object.entries(CAMPAIGN_LEAD_STATUS_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </div>
              <button type="submit" className="h-9 rounded-lg border border-input bg-surface px-3 text-[13px] font-medium shadow-panel">
                Apply
              </button>
            </form>
          </div>

          {leadList && leadList.leads.length > 0 ? (
            <Table>
              <caption className="sr-only">Leads in this campaign</caption>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Lead</TableHead>
                  <TableHead>CRM status</TableHead>
                  <TableHead>Campaign status</TableHead>
                  <TableHead>Priority</TableHead>
                  <TableHead>Assigned agent</TableHead>
                  <TableHead>Added</TableHead>
                  <TableHead>Last attempt</TableHead>
                  <TableHead>Attempts</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {leadList.leads.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>
                      <Link href={`/leads/${row.lead.id}`} className="font-medium hover:text-accent">
                        {row.lead.fullName}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        {row.lead.leadNumber} · {row.lead.phone}
                      </span>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{LEAD_STATUS_LABELS[row.lead.status]}</TableCell>
                    <TableCell>
                      <CampaignBadges.LeadStatus status={row.status} />
                    </TableCell>
                    <TableCell className="text-muted-foreground">{LEAD_PRIORITY_LABELS[row.priority]}</TableCell>
                    <TableCell className="text-muted-foreground">{row.lead.assignedTo?.name ?? "Unassigned"}</TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(row.addedAt)}</TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{row.lastAttemptAt ? formatDateTime(row.lastAttemptAt) : "—"}</TableCell>
                    <TableCell className="text-muted-foreground">{row.attemptsCount}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-2">
                        <CampaignLeadRowActions
                          campaignLeadId={row.id}
                          status={row.status}
                          priority={row.priority}
                          canAssignLeads={canAssignLeads}
                        />
                        {canDial ? (
                          <Link
                            href={`/dialer?leadId=${row.lead.id}&campaignId=${campaign.id}`}
                            className="text-sm font-medium text-accent hover:underline"
                          >
                            Call
                          </Link>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="px-5 py-8 text-center text-[13px] text-muted-foreground">
              {leadList?.total === 0 ? "No leads in this campaign yet." : "No leads match this filter."}
            </p>
          )}

          {leadList && leadList.pageCount > 1 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
              <p className="text-xs text-muted-foreground">
                Page {leadList.page} of {leadList.pageCount} · {leadList.total} leads
              </p>
              <div className="flex gap-2">
                {leadList.page > 1 ? (
                  <Link
                    href={`/campaigns/${campaign.id}?tab=leads&leadPage=${leadList.page - 1}${leadStatusFilter ? `&leadStatus=${leadStatusFilter}` : ""}`}
                    className="rounded-lg border border-input bg-surface px-3 py-1.5 text-[13px] shadow-panel"
                  >
                    Previous
                  </Link>
                ) : null}
                {leadList.page < leadList.pageCount ? (
                  <Link
                    href={`/campaigns/${campaign.id}?tab=leads&leadPage=${leadList.page + 1}${leadStatusFilter ? `&leadStatus=${leadStatusFilter}` : ""}`}
                    className="rounded-lg border border-input bg-surface px-3 py-1.5 text-[13px] shadow-panel"
                  >
                    Next
                  </Link>
                ) : null}
              </div>
            </div>
          ) : null}

          {candidates && canAssignLeads ? (
            <CampaignLeadsManager
              campaignId={campaign.id}
              canAssignLeads={canAssignLeads}
              candidates={candidates.leads}
              sources={sources as Array<{ id: string; name: string }>}
              tags={tags as Array<{ id: string; name: string }>}
            />
          ) : null}
        </Panel>
      ) : null}

      {tab === "agents" && !isAgent ? (
        <Panel title="Assigned agents" description="Removing an agent preserves assignment history." bodyClassName="overflow-x-auto">
          {campaign.agents.filter((a) => a.isActive).length === 0 ? (
            <p className="px-5 py-8 text-center text-[13px] text-muted-foreground">No agents assigned yet.</p>
          ) : (
            <Table>
              <caption className="sr-only">Agents assigned to this campaign</caption>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Agent</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Team</TableHead>
                  <TableHead>Presence</TableHead>
                  <TableHead>Assigned</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {campaign.agents.filter((a) => a.isActive).map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="font-medium">{row.agent.name}</TableCell>
                    <TableCell className="text-muted-foreground">{row.agent.email}</TableCell>
                    <TableCell className="text-muted-foreground">{row.agent.teamMembership?.team.name ?? "—"}</TableCell>
                    <TableCell className="text-muted-foreground">{row.agent.presence?.status ?? "OFFLINE"}</TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(row.assignedAt)}</TableCell>
                    <TableCell><StatusBadge tone="success">Active</StatusBadge></TableCell>
                    <TableCell>
                      {canAssignAgents ? <RemoveAgentButton campaignId={campaign.id} agentId={row.agentId} /> : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <AssignmentManager
            campaignId={campaign.id}
            canAssign={canAssignAgents}
            teams={assignOptions.teams}
            agents={assignOptions.agents}
            assignedTeamIds={campaign.teams.filter((t) => t.isActive).map((t) => t.teamId)}
            assignedAgentIds={campaign.agents.filter((a) => a.isActive).map((a) => a.agentId)}
          />
        </Panel>
      ) : null}

      {tab === "teams" && !isAgent ? (
        <Panel title="Assigned teams" description="Only active teams within your scope can be assigned." bodyClassName="overflow-x-auto">
          {campaign.teams.filter((t) => t.isActive).length === 0 ? (
            <p className="px-5 py-8 text-center text-[13px] text-muted-foreground">No teams assigned yet.</p>
          ) : (
            <Table>
              <caption className="sr-only">Teams assigned to this campaign</caption>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Team</TableHead>
                  <TableHead>Manager</TableHead>
                  <TableHead>Active agents</TableHead>
                  <TableHead>Assigned</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {campaign.teams.filter((t) => t.isActive).map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="font-medium">{row.team.name}</TableCell>
                    <TableCell className="text-muted-foreground">{row.team.manager?.name ?? "—"}</TableCell>
                    <TableCell className="text-muted-foreground">{row.team._count.members}</TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(row.assignedAt)}</TableCell>
                    <TableCell><StatusBadge tone="success">Active</StatusBadge></TableCell>
                    <TableCell>
                      {canAssignAgents ? <RemoveTeamButton campaignId={campaign.id} teamId={row.teamId} /> : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <AssignmentManager
            campaignId={campaign.id}
            canAssign={canAssignAgents}
            teams={assignOptions.teams}
            agents={assignOptions.agents}
            assignedTeamIds={campaign.teams.filter((t) => t.isActive).map((t) => t.teamId)}
            assignedAgentIds={campaign.agents.filter((a) => a.isActive).map((a) => a.agentId)}
          />
        </Panel>
      ) : null}

      {tab === "script" ? (
        <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
          <Panel title="Calling script" description="Save as a new version. Previous versions are kept.">
            <ScriptEditor
              campaignId={campaign.id}
              canEdit={canManageScripts && !isAgent}
              scripts={scripts}
            />
          </Panel>
          <Panel title="Versions" description="Agents see the active version only.">
            {scripts.length === 0 ? (
              <p className="px-5 py-6 text-[13px] text-muted-foreground">No script versions yet.</p>
            ) : (
              <ul className="divide-y divide-border">
                {scripts.map((script) => (
                  <li key={script.id} className="px-5 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[13px] font-medium">
                        {script.title} <span className="text-muted-foreground">v{script.version}</span>
                      </p>
                      {canManageScripts && !isAgent ? (
                        <ScriptVersionActions campaignId={campaign.id} scriptId={script.id} isActive={script.isActive} />
                      ) : script.isActive ? (
                        <StatusBadge tone="success">Active</StatusBadge>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      By {script.createdBy.name} · {formatDateTime(script.createdAt)}
                    </p>
                    {canManageScripts && !isAgent ? (
                      <details className="mt-2">
                        <summary className="cursor-pointer text-xs font-medium text-accent">View content</summary>
                        <pre className="mt-1.5 rounded-lg border border-border bg-background px-3 py-2 text-[13px] whitespace-pre-wrap">{script.content}</pre>
                      </details>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      ) : null}

      {tab === "rules" && !isAgent ? (
        <div className="space-y-5">
          <Panel title="Rules and schedule" description="Configuration only. No dialing behavior is started from these settings.">
            {campaignRule ? (
              <RulesScheduleEditor
                campaignId={campaign.id}
                initialRules={
                  {
                    maxAttempts: campaignRule.maxAttempts,
                    retryIntervalMinutes: campaignRule.retryIntervalMinutes,
                    leadPriorityMode: campaignRule.leadPriorityMode,
                    allowCallbacks: campaignRule.allowCallbacks,
                    allowFollowUps: campaignRule.allowFollowUps,
                    respectDoNotCall: campaignRule.respectDoNotCall,
                    timezone: campaignRule.timezone,
                  }
                }
                initialSchedule={campaign.schedules.map((day) => ({
                  dayOfWeek: day.dayOfWeek,
                  startTime: day.startTime,
                  endTime: day.endTime,
                  isEnabled: day.isEnabled,
                }))}
                timezone={campaign.timezone}
              />
            ) : (
              <p className="px-5 py-6 text-[13px] text-muted-foreground">No rules saved for this campaign yet.</p>
            )}
          </Panel>

          {campaignRule ? (
            <Panel title="Current values" description={campaignRule.timezone}>
              <dl className="grid gap-3 px-5 py-4 text-[13px] sm:grid-cols-3">
                <div>
                  <dt className="font-medium text-muted-foreground">Maximum attempts</dt>
                  <dd>{campaignRule.maxAttempts}</dd>
                </div>
                <div>
                  <dt className="font-medium text-muted-foreground">Retry interval</dt>
                  <dd>{campaignRule.retryIntervalMinutes} minutes</dd>
                </div>
                <div>
                  <dt className="font-medium text-muted-foreground">Priority mode</dt>
                  <dd>{LEAD_PRIORITY_MODE_LABELS[campaignRule.leadPriorityMode]}</dd>
                </div>
                <div>
                  <dt className="font-medium text-muted-foreground">Callbacks</dt>
                  <dd>{campaignRule.allowCallbacks ? "Allowed" : "Disabled"}</dd>
                </div>
                <div>
                  <dt className="font-medium text-muted-foreground">Follow-ups</dt>
                  <dd>{campaignRule.allowFollowUps ? "Allowed" : "Disabled"}</dd>
                </div>
                <div>
                  <dt className="font-medium text-muted-foreground">Respect DND</dt>
                  <dd>{campaignRule.respectDoNotCall ? "Yes" : "No"}</dd>
                </div>
              </dl>
              <p className="px-5 pb-4 text-xs text-muted-foreground">
                Schedule: {campaign.schedules.filter((d) => d.isEnabled).map((d) => `${DAY_LABELS[d.dayOfWeek]} ${d.startTime}–${d.endTime}`).join(" · ") || "No enabled days"}
              </p>
            </Panel>
          ) : null}
        </div>
      ) : null}

      {tab === "progressive" && !isAgent ? (
        <>
          <Panel title="Progressive dialing" description="Preview mode reserves leads but never calls. Real calling needs every gate below to pass.">
            {progressiveGate ? (
              <div className="px-5 py-4 text-sm space-y-2">
                <p>
                  <span className="font-medium">Mode:</span>{" "}
                  {progressiveGate.mode === "REAL_CALLING"
                    ? "Real progressive calling"
                    : "Preview (no automatic calls)"}
                </p>
                {progressiveGate.blockers.length > 0 ? (
                  <ul className="list-disc pl-5 text-muted-foreground">
                    {progressiveGate.blockers.map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </Panel>
          {progressiveRule && progressiveMonitoring ? (
            <Panel title="Live counts" description="Real persisted data only. Reserved leads are not dialed leads; initiated calls are not completed calls.">
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 px-5 py-4 text-sm sm:grid-cols-3">
                {(
                  [
                    ["Enrolled agents", progressiveMonitoring.enrolledAgents],
                    ["Available agents", progressiveMonitoring.availableAgents],
                    ["Agents on calls", progressiveMonitoring.agentsOnCalls],
                    ["Waiting agents", progressiveMonitoring.waitingAgents],
                    ["Reserved leads", progressiveMonitoring.reservedLeads],
                    ["Calls initiated", progressiveMonitoring.callsInitiated],
                    ["Calls completed", progressiveMonitoring.callsCompleted],
                    ["Calls failed", progressiveMonitoring.callsFailed],
                    ["Awaiting disposition", progressiveMonitoring.leadsRequiringDisposition],
                    ["Retry-eligible leads", progressiveMonitoring.retryEligibleNow],
                    ["DND-blocked leads", progressiveMonitoring.dndBlockedLeads],
                  ] as Array<[string, number]>
                ).map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd className="text-lg font-semibold">{value}</dd>
                  </div>
                ))}
              </dl>
            </Panel>
          ) : null}
          {canProgressive && progressiveRule ? (
            <ProgressiveManagerControls
              campaignId={campaign.id}
              campaignStatus={campaign.status}
              initial={progressiveRule}
            />
          ) : (
            <Panel title="Configuration" description="Configure needs the progressive.configure permission.">
              <p className="px-5 py-4 text-sm text-muted-foreground">
                You can view counts but not change progressive settings.
              </p>
            </Panel>
          )}
        </>
      ) : null}

      {tab === "activity" && !isAgent ? (
        <Panel title="Activity" description="Campaign audit timeline.">
          {activity.length === 0 ? (
            <p className="px-5 py-8 text-center text-[13px] text-muted-foreground">No activity recorded yet.</p>
          ) : (
            <ol className="divide-y divide-border px-5 py-2">
              {activity.map((entry) => (
                <li key={entry.id} className="py-3">
                  <p className="text-[13px]">
                    <span className="font-medium">{entry.actor?.name ?? "Unknown user"}</span> — {entry.action.replaceAll("_", " ").toLowerCase()}
                  </p>
                  <p className="text-xs text-muted-foreground">{formatDateTime(entry.createdAt)}</p>
                </li>
              ))}
            </ol>
          )}
        </Panel>
      ) : null}
    </div>
  );
}
