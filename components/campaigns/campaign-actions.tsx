"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Loader2, Pencil } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  activateScriptAction,
  addCampaignLeadsAction,
  addMatchingLeadsAction,
  assignAgentsAction,
  assignTeamsAction,
  createScriptAction,
  removeAgentAction,
  removeCampaignLeadAction,
  removeTeamAction,
  setCampaignLeadPriorityAction,
  setCampaignLeadStatusAction,
  transitionCampaignAction,
  updateRulesAction,
} from "@/lib/actions/campaigns";
import {
  CAMPAIGN_LEAD_STATUSES,
  CAMPAIGN_LEAD_STATUS_LABELS,
  DAY_LABELS,
  LEAD_PRIORITY_MODES,
  LEAD_PRIORITY_MODE_LABELS,
  canTransition,
} from "@/lib/campaigns/constants";
import { LEAD_PRIORITY_LABELS, LEAD_PRIORITIES } from "@/lib/leads/constants";
import type {
  CampaignLeadStatus,
  CampaignStatus,
  LeadPriority,
} from "@/lib/generated/prisma/enums";

const selectClassName =
  "h-9 w-full rounded-lg border border-input bg-surface px-3 text-sm text-foreground shadow-panel outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25";

function useBusy() {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function run(fn: () => Promise<{ ok: boolean; message?: string }>, success?: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await fn();
      if (!result.ok) {
        setError(result.message ?? "Something went wrong.");
      } else {
        setMessage(success ?? result.message ?? "Saved.");
        router.refresh();
      }
      return result;
    } catch {
      setError("Something went wrong. Try again.");
      return { ok: false };
    } finally {
      setBusy(false);
    }
  }

  return { busy, setBusy, message, error, run, router };
}

export function CampaignLifecycleActions({
  campaignId,
  status,
  canEdit,
  canActivate,
}: {
  campaignId: string;
  status: CampaignStatus;
  canEdit: boolean;
  canActivate: boolean;
}) {
  const { busy, message, error, run } = useBusy();

  const buttons: Array<{ target: CampaignStatus; label: string; variant?: "accent" | "outline" | "destructive" }> = [
    { target: "SCHEDULED", label: "Schedule" },
    { target: "ACTIVE", label: "Activate", variant: "accent" },
    { target: "PAUSED", label: "Pause" },
    { target: "COMPLETED", label: "Complete" },
    { target: "ARCHIVED", label: "Archive", variant: "destructive" },
  ];

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap justify-end gap-2">
        {canEdit ? (
          <Button asChild variant="outline" size="sm">
            <Link href={`/campaigns/${campaignId}/edit`}>
              <Pencil aria-hidden="true" />
              Edit
            </Link>
          </Button>
        ) : null}
        {canActivate
          ? buttons
              .filter((button) => canTransition(status, button.target))
              .map((button) => (
                <Button
                  key={button.target}
                  type="button"
                  variant={button.variant ?? "outline"}
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    void run(() => transitionCampaignAction(campaignId, button.target))
                  }
                >
                  {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
                  {button.label}
                </Button>
              ))
          : null}
      </div>
      {message ? <p role="status" className="text-xs text-success">{message}</p> : null}
      {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

export function CampaignLeadsManager({
  campaignId,
  canAssignLeads,
  candidates,
  sources,
  tags,
}: {
  campaignId: string;
  canAssignLeads: boolean;
  candidates: Array<{
    id: string;
    leadNumber: string;
    fullName: string;
    phone: string;
    city: string | null;
    status: string;
    priority: string;
    source: { name: string };
    alreadyInCampaign: boolean;
  }>;
  sources: Array<{ id: string; name: string }>;
  tags: Array<{ id: string; name: string }>;
}) {
  const { busy, message, error, run } = useBusy();
  const [selected, setSelected] = React.useState<string[]>([]);
  const [filterQ, setFilterQ] = React.useState("");
  const [filterStatus] = React.useState("");
  const [filterSourceId, setFilterSourceId] = React.useState("");
  const [filterPriority, setFilterPriority] = React.useState("");
  const [filterCity, setFilterCity] = React.useState("");
  const [filterTagId, setFilterTagId] = React.useState("");

  if (!canAssignLeads) return null;

  const available = candidates.filter((lead) => !lead.alreadyInCampaign);

  return (
    <div className="space-y-3 border-t border-border/80 px-5 py-4">
      <h3 className="text-sm font-semibold">Add leads</h3>
      <p className="text-xs text-muted-foreground">
        Only eligible leads in your CRM scope are listed. Do-not-call leads are excluded by default. Adding a lead does not change its CRM assignment or status.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label htmlFor="add-q" className="mb-1 block text-[11px] font-medium text-muted-foreground">Search</label>
          <Input id="add-q" value={filterQ} onChange={(e) => setFilterQ(e.target.value)} className="h-9 w-[170px]" placeholder="Name or phone" />
        </div>
        <div>
          <label htmlFor="add-city" className="mb-1 block text-[11px] font-medium text-muted-foreground">City</label>
          <Input id="add-city" value={filterCity} onChange={(e) => setFilterCity(e.target.value)} className="h-9 w-[120px]" placeholder="City" />
        </div>
        <div>
          <label htmlFor="add-source" className="mb-1 block text-[11px] font-medium text-muted-foreground">Source</label>
          <select id="add-source" value={filterSourceId} onChange={(e) => setFilterSourceId(e.target.value)} className={selectClassName}>
            <option value="">Any source</option>
            {sources.map((source) => <option key={source.id} value={source.id}>{source.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="add-priority" className="mb-1 block text-[11px] font-medium text-muted-foreground">Priority</label>
          <select id="add-priority" value={filterPriority} onChange={(e) => setFilterPriority(e.target.value)} className={selectClassName}>
            <option value="">Any priority</option>
            {LEAD_PRIORITIES.map((item) => <option key={item} value={item}>{LEAD_PRIORITY_LABELS[item]}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="add-tag" className="mb-1 block text-[11px] font-medium text-muted-foreground">Tag</label>
          <select id="add-tag" value={filterTagId} onChange={(e) => setFilterTagId(e.target.value)} className={selectClassName}>
            <option value="">Any tag</option>
            {tags.map((tag) => <option key={tag.id} value={tag.id}>{tag.name}</option>)}
          </select>
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() =>
            void run(() =>
              addMatchingLeadsAction(campaignId, {
                q: filterQ || undefined,
                status: filterStatus || undefined,
                sourceId: filterSourceId || undefined,
                priority: filterPriority || undefined,
                city: filterCity || undefined,
                tagId: filterTagId || undefined,
              }),
            ).then(() => setSelected([]))
          }
        >
          Add all matching shown filters
        </Button>
      </div>

      <div className="max-h-64 overflow-auto rounded-lg border border-border">
        <table className="min-w-full text-left text-[13px]">
          <thead className="sticky top-0 bg-muted">
            <tr>
              <th className="px-3 py-2 font-medium">Select</th>
              <th className="px-3 py-2 font-medium">Lead</th>
              <th className="px-3 py-2 font-medium">Phone</th>
              <th className="px-3 py-2 font-medium">Source</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {available.map((lead) => (
              <tr key={lead.id}>
                <td className="px-3 py-2">
                  <input
                    type="checkbox"
                    aria-label={`Select ${lead.fullName}`}
                    checked={selected.includes(lead.id)}
                    onChange={(e) =>
                      setSelected((current) =>
                        e.target.checked ? [...current, lead.id] : current.filter((id) => id !== lead.id),
                      )
                    }
                    className="size-4 accent-[var(--accent)]"
                  />
                </td>
                <td className="px-3 py-2">
                  <span className="font-medium">{lead.fullName}</span>
                  <span className="block text-xs text-muted-foreground">{lead.leadNumber}{lead.city ? ` · ${lead.city}` : ""}</span>
                </td>
                <td className="px-3 py-2 text-muted-foreground">{lead.phone}</td>
                <td className="px-3 py-2 text-muted-foreground">{lead.source.name}</td>
              </tr>
            ))}
            {available.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-3 py-5 text-center text-muted-foreground">
                  No more eligible leads to add.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="accent"
          disabled={busy || selected.length === 0}
          onClick={() =>
            void run(() => addCampaignLeadsAction(campaignId, selected)).then(() => setSelected([]))
          }
        >
          {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          Add {selected.length} selected lead{selected.length === 1 ? "" : "s"}
        </Button>
        {message ? <p role="status" className="text-xs text-success">{message}</p> : null}
        {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
      </div>
    </div>
  );
}

export function CampaignLeadRowActions({
  campaignLeadId,
  status,
  priority,
  canAssignLeads,
}: {
  campaignLeadId: string;
  status: CampaignLeadStatus;
  priority: LeadPriority;
  canAssignLeads: boolean;
}) {
  const { busy, run } = useBusy();
  const [nextStatus, setNextStatus] = React.useState<CampaignLeadStatus>(status);
  const [nextPriority, setNextPriority] = React.useState<LeadPriority>(priority);

  if (!canAssignLeads) {
    return <span className="text-xs text-muted-foreground">—</span>;
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <select
        aria-label="Campaign lead status"
        value={nextStatus}
        onChange={(e) => setNextStatus(e.target.value as CampaignLeadStatus)}
        className="h-8 rounded-md border border-input bg-surface px-2 text-xs shadow-panel outline-none"
      >
        {CAMPAIGN_LEAD_STATUSES.map((item) => (
          <option key={item} value={item}>
            {CAMPAIGN_LEAD_STATUS_LABELS[item]}
          </option>
        ))}
      </select>
      <Button
        type="button"
        variant="outline"
        size="xs"
        disabled={busy || nextStatus === status}
        onClick={() => void run(() => setCampaignLeadStatusAction(campaignLeadId, nextStatus))}
      >
        Set status
      </Button>
      <select
        aria-label="Campaign lead priority"
        value={nextPriority}
        onChange={(e) => setNextPriority(e.target.value as LeadPriority)}
        className="h-8 rounded-md border border-input bg-surface px-2 text-xs shadow-panel outline-none"
      >
        {LEAD_PRIORITIES.map((item) => (
          <option key={item} value={item}>
            {LEAD_PRIORITY_LABELS[item]}
          </option>
        ))}
      </select>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        disabled={busy || nextPriority === priority}
        onClick={() => void run(() => setCampaignLeadPriorityAction(campaignLeadId, nextPriority))}
      >
        Set priority
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="text-destructive hover:text-destructive"
        disabled={busy}
        onClick={() => void run(() => removeCampaignLeadAction(campaignLeadId))}
      >
        Remove
      </Button>
    </div>
  );
}

export function AssignmentManager({
  campaignId,
  canAssign,
  teams,
  agents,
  assignedTeamIds,
  assignedAgentIds,
}: {
  campaignId: string;
  canAssign: boolean;
  teams: Array<{ id: string; name: string; managerName: string; activeAgents: number }>;
  agents: Array<{ id: string; name: string; email: string; teamId: string; teamName: string; presenceStatus: string }>;
  assignedTeamIds: string[];
  assignedAgentIds: string[];
}) {
  const { busy, message, error, run } = useBusy();
  const [selectedTeams, setSelectedTeams] = React.useState<string[]>([]);
  const [selectedAgents, setSelectedAgents] = React.useState<string[]>([]);

  if (!canAssign) {
    return <p className="px-5 py-4 text-[13px] text-muted-foreground">You can view assignments but not change them.</p>;
  }

  return (
    <div className="space-y-5 px-5 py-4">
      <section>
        <h3 className="text-sm font-semibold">Add teams</h3>
        <div className="mt-2 flex flex-wrap gap-2">
          {teams
            .filter((team) => !assignedTeamIds.includes(team.id))
            .map((team) => (
              <label key={team.id} className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm">
                <input
                  type="checkbox"
                  checked={selectedTeams.includes(team.id)}
                  onChange={(e) =>
                    setSelectedTeams((current) =>
                      e.target.checked ? [...current, team.id] : current.filter((id) => id !== team.id),
                    )
                  }
                  className="size-4 accent-[var(--accent)]"
                />
                {team.name}
                <span className="text-xs text-muted-foreground">· {team.activeAgents} agents</span>
              </label>
            ))}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-2"
          disabled={busy || selectedTeams.length === 0}
          onClick={() =>
            void run(() => assignTeamsAction(campaignId, selectedTeams)).then(() => setSelectedTeams([]))
          }
        >
          Assign selected teams
        </Button>
      </section>

      <section>
        <h3 className="text-sm font-semibold">Add agents</h3>
        <div className="mt-2 grid max-h-64 gap-2 overflow-auto sm:grid-cols-2">
          {agents
            .filter((agent) => !assignedAgentIds.includes(agent.id))
            .map((agent) => (
              <label key={agent.id} className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm">
                <input
                  type="checkbox"
                  checked={selectedAgents.includes(agent.id)}
                  onChange={(e) =>
                    setSelectedAgents((current) =>
                      e.target.checked ? [...current, agent.id] : current.filter((id) => id !== agent.id),
                    )
                  }
                  className="size-4 accent-[var(--accent)]"
                />
                <span className="min-w-0">
                  <span className="block truncate font-medium">{agent.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {agent.teamName} · {agent.presenceStatus}
                  </span>
                </span>
              </label>
            ))}
        </div>
        <Button
          type="button"
          variant="accent"
          size="sm"
          className="mt-2"
          disabled={busy || selectedAgents.length === 0}
          onClick={() =>
            void run(() => assignAgentsAction(campaignId, selectedAgents)).then(() => setSelectedAgents([]))
          }
        >
          Assign selected agents
        </Button>
      </section>
      {message ? <p role="status" className="text-xs text-success">{message}</p> : null}
      {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

export function RemoveAgentButton({ campaignId, agentId }: { campaignId: string; agentId: string }) {
  const { busy, run } = useBusy();
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      className="text-destructive hover:text-destructive"
      disabled={busy}
      onClick={() => void run(() => removeAgentAction(campaignId, agentId))}
    >
      Remove
    </Button>
  );
}

export function RemoveTeamButton({ campaignId, teamId }: { campaignId: string; teamId: string }) {
  const { busy, run } = useBusy();
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      className="text-destructive hover:text-destructive"
      disabled={busy}
      onClick={() => void run(() => removeTeamAction(campaignId, teamId))}
    >
      Remove
    </Button>
  );
}

export function ScriptEditor({
  campaignId,
  canEdit,
  scripts,
}: {
  campaignId: string;
  canEdit: boolean;
  scripts: Array<{ id: string; title: string; version: number; isActive: boolean; content: string }>;
}) {
  const { busy, message, error, run } = useBusy();
  const [title, setTitle] = React.useState(scripts.find((s) => s.isActive)?.title ?? "Main calling script");
  const [greeting, setGreeting] = React.useState("");
  const [qualification, setQualification] = React.useState("");
  const [productInfo, setProductInfo] = React.useState("");
  const [objections, setObjections] = React.useState("");
  const [closing, setClosing] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [makeActive, setMakeActive] = React.useState(true);

  if (!canEdit) {
    return (
      <div className="px-5 py-4">
        {scripts.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">No active calling script yet. Agents see the active version here.</p>
        ) : (
          scripts.map((script) => (
            <div key={script.id} className="mb-4 last:mb-0">
              <p className="text-sm font-semibold">{script.title} <span className="text-xs font-normal text-muted-foreground">v{script.version} · Active</span></p>
              <pre className="mt-2 rounded-lg border border-border bg-background px-3 py-2 text-[13px] whitespace-pre-wrap">{script.content}</pre>
            </div>
          ))
        )}
      </div>
    );
  }

  const fields: Array<[string, string, (value: string) => void]> = [
    ["Opening greeting", greeting, setGreeting],
    ["Customer qualification questions", qualification, setQualification],
    ["Product / service information", productInfo, setProductInfo],
    ["Objection-handling guidance", objections, setObjections],
    ["Closing statement", closing, setClosing],
    ["Notes for the agent", notes, setNotes],
  ];

  return (
    <div className="space-y-4 px-5 py-4">
      <div>
        <label htmlFor="script-title" className="mb-1 block text-xs font-medium">Script title</label>
        <Input id="script-title" value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>
      {fields.map(([label, value, setter]) => (
        <div key={label}>
          <label htmlFor={`script-${label}`} className="mb-1 block text-xs font-medium">{label}</label>
          <textarea
            id={`script-${label}`}
            value={value}
            onChange={(e) => setter(e.target.value)}
            rows={3}
            className="w-full rounded-lg border border-input bg-surface px-3 py-2 text-sm shadow-panel outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25"
          />
        </div>
      ))}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={makeActive} onChange={(e) => setMakeActive(e.target.checked)} className="size-4 accent-[var(--accent)]" />
        Make this version active for agents
      </label>
      <p className="text-xs text-muted-foreground">Saving creates a new version. Previous versions are kept and are never overwritten silently.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="accent"
          disabled={busy}
          onClick={() =>
            void run(() =>
              createScriptAction(campaignId, {
                title,
                greeting,
                qualification,
                productInfo,
                objections,
                closing,
                notes,
                makeActive,
              }),
            )
          }
        >
          {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          Save new version
        </Button>
        {message ? <p role="status" className="text-xs text-success">{message}</p> : null}
        {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
      </div>
    </div>
  );
}

export function ScriptVersionActions({
  campaignId,
  scriptId,
  isActive,
}: {
  campaignId: string;
  scriptId: string;
  isActive: boolean;
}) {
  const { busy, message, error, run } = useBusy();
  if (isActive) return <span className="text-xs font-medium text-success">Active</span>;

  return (
    <span className="inline-flex items-center gap-2">
      <Button
        type="button"
        variant="outline"
        size="xs"
        disabled={busy}
        onClick={() => void run(() => activateScriptAction(campaignId, scriptId))}
      >
        Make active
      </Button>
      {message ? <span className="text-xs text-success">{message}</span> : null}
      {error ? <span className="text-xs text-destructive">{error}</span> : null}
    </span>
  );
}

export function RulesScheduleEditor({
  campaignId,
  initialRules,
  initialSchedule,
  timezone,
}: {
  campaignId: string;
  initialRules: {
    maxAttempts: number;
    retryIntervalMinutes: number;
    leadPriorityMode: string;
    allowCallbacks: boolean;
    allowFollowUps: boolean;
    respectDoNotCall: boolean;
    timezone: string;
  };
  initialSchedule: Array<{ dayOfWeek: number; startTime: string; endTime: string; isEnabled: boolean }>;
  timezone: string;
}) {
  const { busy, message, error, run } = useBusy();
  const [maxAttempts, setMaxAttempts] = React.useState(initialRules.maxAttempts);
  const [retryIntervalMinutes, setRetryIntervalMinutes] = React.useState(initialRules.retryIntervalMinutes);
  const [leadPriorityMode, setLeadPriorityMode] = React.useState(initialRules.leadPriorityMode);
  const [allowCallbacks, setAllowCallbacks] = React.useState(initialRules.allowCallbacks);
  const [allowFollowUps, setAllowFollowUps] = React.useState(initialRules.allowFollowUps);
  const [respectDoNotCall, setRespectDoNotCall] = React.useState(initialRules.respectDoNotCall);
  const [rulesTimezone, setRulesTimezone] = React.useState(initialRules.timezone || timezone);
  const [schedule, setSchedule] = React.useState(() =>
    DAY_LABELS.map((_, dayOfWeek) => {
      const existing = initialSchedule.find((day) => day.dayOfWeek === dayOfWeek);
      return existing ?? { dayOfWeek, startTime: "09:00", endTime: "18:00", isEnabled: dayOfWeek < 5 };
    }),
  );

  return (
    <div className="space-y-5 px-5 py-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="rules-attempts" className="mb-1 block text-xs font-medium">Maximum attempts (1–20)</label>
          <Input id="rules-attempts" type="number" min={1} max={20} value={maxAttempts} onChange={(e) => setMaxAttempts(Number(e.target.value))} />
        </div>
        <div>
          <label htmlFor="rules-retry" className="mb-1 block text-xs font-medium">Retry interval minutes (1–10080)</label>
          <Input id="rules-retry" type="number" min={1} max={10080} value={retryIntervalMinutes} onChange={(e) => setRetryIntervalMinutes(Number(e.target.value))} />
        </div>
        <div>
          <label htmlFor="rules-mode" className="mb-1 block text-xs font-medium">Lead priority mode</label>
          <select id="rules-mode" value={leadPriorityMode} onChange={(e) => setLeadPriorityMode(e.target.value)} className={selectClassName}>
            {LEAD_PRIORITY_MODES.map((mode) => (
              <option key={mode} value={mode}>{LEAD_PRIORITY_MODE_LABELS[mode]}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="rules-timezone" className="mb-1 block text-xs font-medium">Timezone</label>
          <Input id="rules-timezone" value={rulesTimezone} onChange={(e) => setRulesTimezone(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={allowCallbacks} onChange={(e) => setAllowCallbacks(e.target.checked)} className="size-4 accent-[var(--accent)]" />
          Allow callbacks
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={allowFollowUps} onChange={(e) => setAllowFollowUps(e.target.checked)} className="size-4 accent-[var(--accent)]" />
          Allow follow-ups
        </label>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" checked={respectDoNotCall} onChange={(e) => setRespectDoNotCall(e.target.checked)} className="size-4 accent-[var(--accent)]" />
          Respect do-not-call
        </label>
      </div>

      <div>
        <h3 className="text-sm font-semibold">Weekly schedule</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Permitted calling windows and applicable telecom regulations must be verified before activation. Timezone: {rulesTimezone}
        </p>
        <div className="mt-2 overflow-auto rounded-lg border border-border">
          <table className="min-w-full text-left text-[13px]">
            <thead className="bg-muted">
              <tr>
                <th className="px-3 py-2 font-medium">Day</th>
                <th className="px-3 py-2 font-medium">Enabled</th>
                <th className="px-3 py-2 font-medium">Start</th>
                <th className="px-3 py-2 font-medium">End</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {schedule.map((day, index) => (
                <tr key={day.dayOfWeek}>
                  <td className="px-3 py-2 font-medium">{DAY_LABELS[index]}</td>
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      aria-label={`${DAY_LABELS[index]} enabled`}
                      checked={day.isEnabled}
                      onChange={(e) =>
                        setSchedule((current) =>
                          current.map((item, itemIndex) => (itemIndex === index ? { ...item, isEnabled: e.target.checked } : item)),
                        )
                      }
                      className="size-4 accent-[var(--accent)]"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <Input
                      type="time"
                      aria-label={`${DAY_LABELS[index]} start time`}
                      value={day.startTime}
                      disabled={!day.isEnabled}
                      onChange={(e) =>
                        setSchedule((current) =>
                          current.map((item, itemIndex) => (itemIndex === index ? { ...item, startTime: e.target.value } : item)),
                        )
                      }
                      className="h-8 w-[120px]"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <Input
                      type="time"
                      aria-label={`${DAY_LABELS[index]} end time`}
                      value={day.endTime}
                      disabled={!day.isEnabled}
                      onChange={(e) =>
                        setSchedule((current) =>
                          current.map((item, itemIndex) => (itemIndex === index ? { ...item, endTime: e.target.value } : item)),
                        )
                      }
                      className="h-8 w-[120px]"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="accent"
          disabled={busy}
          onClick={() =>
            void run(() =>
              updateRulesAction(
                campaignId,
                {
                  maxAttempts,
                  retryIntervalMinutes,
                  leadPriorityMode,
                  allowCallbacks,
                  allowFollowUps,
                  respectDoNotCall,
                  timezone: rulesTimezone,
                },
                schedule.map((day) => ({ ...day, timezone: rulesTimezone })),
              ),
            )
          }
        >
          {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          Save rules and schedule
        </Button>
        {message ? <p role="status" className="text-xs text-success">{message}</p> : null}
        {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
      </div>
    </div>
  );
}
