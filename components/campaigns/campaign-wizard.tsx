"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Loader2, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createCampaignAction } from "@/lib/actions/campaigns";
import {
  CAMPAIGN_PRIORITIES,
  CAMPAIGN_PRIORITY_LABELS,
  CAMPAIGN_TYPES,
  CAMPAIGN_TYPE_LABELS,
  DAY_LABELS,
  DEFAULT_TIMEZONE,
  LEAD_PRIORITY_MODES,
  LEAD_PRIORITY_MODE_LABELS,
} from "@/lib/campaigns/constants";
import { LEAD_PRIORITY_LABELS as CRM_PRIORITY_LABELS, LEAD_STATUSES, LEAD_STATUS_LABELS } from "@/lib/leads/constants";

const selectClassName =
  "h-9 w-full rounded-lg border border-input bg-surface px-3 text-sm text-foreground shadow-panel outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25";

const STEPS = [
  "Basic information",
  "Select leads",
  "Teams and agents",
  "Campaign rules",
  "Calling schedule",
  "Review and save",
] as const;

interface WizardProps {
  teams: Array<{ id: string; name: string }>;
  agents: Array<{ id: string; name: string; email: string; teamId: string; presenceStatus: string }>;
  sources: Array<{ id: string; name: string }>;
  tags: Array<{ id: string; name: string }>;
  suggestedCode: string;
}

interface CandidateLead {
  id: string;
  leadNumber: string;
  fullName: string;
  phone: string;
  city: string | null;
  status: string;
  priority: string;
  source: { name: string };
}

function generateCode(): string {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const random = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `CMP-${stamp}-${random}`;
}

export function CampaignWizard({ teams, agents, sources, tags, suggestedCode }: WizardProps) {
  const router = useRouter();
  const [step, setStep] = React.useState(0);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const [name, setName] = React.useState("");
  const [campaignCode, setCampaignCode] = React.useState(suggestedCode || generateCode());
  const [description, setDescription] = React.useState("");
  const [objective, setObjective] = React.useState("");
  const [campaignType, setCampaignType] = React.useState("OUTBOUND");
  const [priority, setPriority] = React.useState("MEDIUM");
  const [startDate, setStartDate] = React.useState("");
  const [endDate, setEndDate] = React.useState("");
  const [timezone, setTimezone] = React.useState(DEFAULT_TIMEZONE);

  const [candidateQ, setCandidateQ] = React.useState("");
  const [candidateStatus, setCandidateStatus] = React.useState("");
  const [candidateSourceId, setCandidateSourceId] = React.useState("");
  const [candidatePriority, setCandidatePriority] = React.useState("");
  const [candidateCity, setCandidateCity] = React.useState("");
  const [candidateTagId, setCandidateTagId] = React.useState("");
  const [candidates, setCandidates] = React.useState<CandidateLead[]>([]);
  const [candidatesTotal, setCandidatesTotal] = React.useState(0);
  const [loadingCandidates, setLoadingCandidates] = React.useState(false);
  const [selectedLeadIds, setSelectedLeadIds] = React.useState<string[]>([]);
  const [selectAllMatching, setSelectAllMatching] = React.useState(false);
  const [candidateWarning, setCandidateWarning] = React.useState<string | null>(null);

  const [selectedTeamIds, setSelectedTeamIds] = React.useState<string[]>([]);
  const [selectedAgentIds, setSelectedAgentIds] = React.useState<string[]>([]);

  const [maxAttempts, setMaxAttempts] = React.useState(3);
  const [retryIntervalMinutes, setRetryIntervalMinutes] = React.useState(60);
  const [leadPriorityMode, setLeadPriorityMode] = React.useState("FIFO");
  const [allowCallbacks, setAllowCallbacks] = React.useState(true);
  const [allowFollowUps, setAllowFollowUps] = React.useState(true);
  const [respectDoNotCall, setRespectDoNotCall] = React.useState(true);

  const [schedule, setSchedule] = React.useState(() =>
    DAY_LABELS.map((_, dayOfWeek) => ({
      dayOfWeek,
      startTime: "09:00",
      endTime: "18:00",
      isEnabled: dayOfWeek < 5,
    })),
  );

  const selectedLeadsLabel = selectAllMatching
    ? `All matching leads (${candidatesTotal} currently matching)`
    : `${selectedLeadIds.length} selected lead${selectedLeadIds.length === 1 ? "" : "s"}`;

  async function loadCandidates() {
    setLoadingCandidates(true);
    setCandidateWarning(null);

    try {
      const params = new URLSearchParams();
      if (candidateQ) params.set("q", candidateQ);
      if (candidateStatus) params.set("status", candidateStatus);
      if (candidateSourceId) params.set("sourceId", candidateSourceId);
      if (candidatePriority) params.set("priority", candidatePriority);
      if (candidateCity) params.set("city", candidateCity);
      if (candidateTagId) params.set("tagId", candidateTagId);
      params.set("pageSize", "50");

      const response = await fetch(`/api/campaigns/lead-candidates?${params.toString()}`);
      const payload = (await response.json()) as {
        leads?: CandidateLead[];
        total?: number;
        error?: string;
      };

      if (!response.ok) {
        setCandidateWarning(payload.error ?? "Leads could not be loaded.");
        return;
      }

      setCandidates(payload.leads ?? []);
      setCandidatesTotal(payload.total ?? 0);
      const locked = (payload.leads ?? []).filter((lead) => selectedLeadIds.includes(lead.id));
      if (locked.length > 0 && selectAllMatching) {
        setCandidateWarning(`${locked.length} result${locked.length === 1 ? "" : "s"} already selected.`);
      }
    } catch {
      setCandidateWarning("Leads could not be loaded. Try again.");
    } finally {
      setLoadingCandidates(false);
    }
  }

  React.useEffect(() => {
    if (step === 1) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- leads step loads on entry
      void loadCandidates();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  function toggleLead(id: string) {
    setSelectAllMatching(false);
    setSelectedLeadIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  function toggleTeam(id: string) {
    setSelectedTeamIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  function toggleAgent(id: string) {
    setSelectedAgentIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  function validateStep(): string | null {
    if (step === 0) {
      if (name.trim().length < 2) return "Enter a campaign name.";
      if (campaignCode.trim().length < 3) return "Enter a campaign code.";
      if (startDate && endDate && new Date(endDate) < new Date(startDate)) {
        return "End date must be on or after the start date.";
      }
    }
    if (step === 3) {
      if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 20) {
        return "Maximum attempts must be between 1 and 20.";
      }
      if (!Number.isInteger(retryIntervalMinutes) || retryIntervalMinutes < 1 || retryIntervalMinutes > 10080) {
        return "Retry interval must be between 1 and 10080 minutes.";
      }
    }
    if (step === 4) {
      for (const day of schedule) {
        if (day.isEnabled && day.endTime <= day.startTime) {
          return `${DAY_LABELS[day.dayOfWeek]}: end time must be later than start time.`;
        }
      }
    }
    return null;
  }

  function next() {
    const problem = validateStep();
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setStep((current) => Math.min(current + 1, STEPS.length - 1));
  }

  function back() {
    setError(null);
    setStep((current) => Math.max(current - 1, 0));
  }

  async function save(target: "DRAFT" | "SCHEDULED" | "ACTIVE") {
    const problem = validateStep();
    if (problem) {
      setError(problem);
      return;
    }

    if (target === "ACTIVE") {
      const leadCount = selectAllMatching ? candidatesTotal : selectedLeadIds.length;
      if (leadCount === 0) {
        setError("Add at least one eligible lead before activating.");
        return;
      }
      if (selectedTeamIds.length === 0 && selectedAgentIds.length === 0) {
        setError("Assign at least one team or agent before activating.");
        return;
      }
    }

    setSaving(true);
    setError(null);

    try {
      const result = await createCampaignAction({
        basic: {
          name,
          campaignCode,
          description,
          objective,
          campaignType,
          priority,
          startDate: startDate || undefined,
          endDate: endDate || undefined,
          timezone,
        },
        leadIds: selectedLeadIds,
        teamIds: selectedTeamIds,
        agentIds: selectedAgentIds,
        rules: {
          maxAttempts,
          retryIntervalMinutes,
          leadPriorityMode,
          allowCallbacks,
          allowFollowUps,
          respectDoNotCall,
          timezone,
        },
        schedule: schedule.map((day) => ({ ...day, timezone })),
        target,
        leadFilter: selectAllMatching
          ? {
              q: candidateQ || undefined,
              status: candidateStatus || undefined,
              sourceId: candidateSourceId || undefined,
              priority: candidatePriority || undefined,
              city: candidateCity || undefined,
              tagId: candidateTagId || undefined,
              selectAllMatching: true,
            }
          : undefined,
      });

      if (!result.ok || !result.campaignId) {
        setError(result.message ?? "The campaign could not be created.");
        return;
      }

      router.push(`/campaigns/${result.campaignId}?created=1`);
      router.refresh();
    } catch {
      setError("The campaign could not be created. Try again.");
    } finally {
      setSaving(false);
    }
  }

  const teamNameById = new Map(teams.map((team) => [team.id, team.name]));
  const agentNameById = new Map(agents.map((agent) => [agent.id, agent.name]));

  return (
    <div className="space-y-5">
      <ol className="flex flex-wrap gap-2 text-xs" aria-label="Campaign creation steps">
        {STEPS.map((label, index) => (
          <li
            key={label}
            className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 ${
              index === step
                ? "border-accent/30 bg-accent/10 font-medium text-accent"
                : index < step
                  ? "border-border bg-surface text-foreground"
                  : "border-border bg-surface text-muted-foreground"
            }`}
          >
            <span className="grid size-5 place-items-center rounded-full border border-current text-[10px] font-semibold">
              {index + 1}
            </span>
            {label}
          </li>
        ))}
      </ol>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-[13px] text-destructive"
        >
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {error}
        </div>
      ) : null}

      {step === 0 ? (
        <section className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="cmp-name" className="mb-1 block text-xs font-medium">
              Campaign name <span className="text-destructive">*</span>
            </label>
            <Input id="cmp-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. March Business Loan Outreach" />
          </div>
          <div>
            <label htmlFor="cmp-code" className="mb-1 block text-xs font-medium">
              Campaign code <span className="text-destructive">*</span>
            </label>
            <div className="flex gap-2">
              <Input id="cmp-code" value={campaignCode} onChange={(e) => setCampaignCode(e.target.value.toUpperCase())} />
              <Button type="button" variant="outline" size="sm" onClick={() => setCampaignCode(generateCode())}>
                Regenerate
              </Button>
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">Generated automatically; edit only if you need a specific code. Codes must be unique.</p>
          </div>
          <div>
            <label htmlFor="cmp-type" className="mb-1 block text-xs font-medium">
              Campaign type <span className="text-destructive">*</span>
            </label>
            <select id="cmp-type" value={campaignType} onChange={(e) => setCampaignType(e.target.value)} className={selectClassName}>
              {CAMPAIGN_TYPES.map((type) => (
                <option key={type} value={type}>
                  {CAMPAIGN_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="cmp-priority" className="mb-1 block text-xs font-medium">
              Priority <span className="text-destructive">*</span>
            </label>
            <select id="cmp-priority" value={priority} onChange={(e) => setPriority(e.target.value)} className={selectClassName}>
              {CAMPAIGN_PRIORITIES.map((item) => (
                <option key={item} value={item}>
                  {CAMPAIGN_PRIORITY_LABELS[item]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="cmp-timezone" className="mb-1 block text-xs font-medium">
              Timezone
            </label>
            <Input id="cmp-timezone" value={timezone} onChange={(e) => setTimezone(e.target.value)} placeholder={DEFAULT_TIMEZONE} />
            <p className="mt-1 text-[11px] text-muted-foreground">IANA name. Default {DEFAULT_TIMEZONE}.</p>
          </div>
          <div>
            <label htmlFor="cmp-start" className="mb-1 block text-xs font-medium">Start date</label>
            <Input id="cmp-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div>
            <label htmlFor="cmp-end" className="mb-1 block text-xs font-medium">End date</label>
            <Input id="cmp-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="cmp-objective" className="mb-1 block text-xs font-medium">Objective</label>
            <textarea
              id="cmp-objective"
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              rows={2}
              className="w-full rounded-lg border border-input bg-surface px-3 py-2 text-sm shadow-panel outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25"
              placeholder="What should success look like for this campaign?"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="cmp-description" className="mb-1 block text-xs font-medium">Description</label>
            <textarea
              id="cmp-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              className="w-full rounded-lg border border-input bg-surface px-3 py-2 text-sm shadow-panel outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25"
              placeholder="Context for managers and agents"
            />
          </div>
        </section>
      ) : null}

      {step === 1 ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[180px] flex-1 sm:max-w-xs">
              <label htmlFor="cand-q" className="mb-1 block text-[11px] font-medium text-muted-foreground">Search leads</label>
              <div className="relative">
                <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input id="cand-q" value={candidateQ} onChange={(e) => setCandidateQ(e.target.value)} placeholder="Name, phone, email, company" className="h-9 pl-9" />
              </div>
            </div>
            <div>
              <label htmlFor="cand-status" className="mb-1 block text-[11px] font-medium text-muted-foreground">CRM status</label>
              <select id="cand-status" value={candidateStatus} onChange={(e) => setCandidateStatus(e.target.value)} className={selectClassName}>
                <option value="">Any status</option>
                {LEAD_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {LEAD_STATUS_LABELS[status]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="cand-source" className="mb-1 block text-[11px] font-medium text-muted-foreground">Source</label>
              <select id="cand-source" value={candidateSourceId} onChange={(e) => setCandidateSourceId(e.target.value)} className={selectClassName}>
                <option value="">Any source</option>
                {sources.map((source) => (
                  <option key={source.id} value={source.id}>
                    {source.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="cand-priority" className="mb-1 block text-[11px] font-medium text-muted-foreground">Priority</label>
              <select id="cand-priority" value={candidatePriority} onChange={(e) => setCandidatePriority(e.target.value)} className={selectClassName}>
                <option value="">Any priority</option>
                {Object.entries(CRM_PRIORITY_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="cand-city" className="mb-1 block text-[11px] font-medium text-muted-foreground">City</label>
              <Input id="cand-city" value={candidateCity} onChange={(e) => setCandidateCity(e.target.value)} className="h-9 w-[130px]" placeholder="City" />
            </div>
            <div>
              <label htmlFor="cand-tag" className="mb-1 block text-[11px] font-medium text-muted-foreground">Tag</label>
              <select id="cand-tag" value={candidateTagId} onChange={(e) => setCandidateTagId(e.target.value)} className={selectClassName}>
                <option value="">Any tag</option>
                {tags.map((tag) => (
                  <option key={tag.id} value={tag.id}>
                    {tag.name}
                  </option>
                ))}
              </select>
            </div>
            <Button type="button" variant="outline" onClick={() => void loadCandidates()} disabled={loadingCandidates}>
              {loadingCandidates ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
              Search
            </Button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2">
            <p className="text-[13px] text-muted-foreground">
              {candidatesTotal} matching lead{candidatesTotal === 1 ? "" : "s"} · <span className="font-medium text-foreground">{selectedLeadsLabel}</span>
            </p>
            <label className="flex items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                checked={selectAllMatching}
                onChange={(e) => setSelectAllMatching(e.target.checked)}
                className="size-4 accent-[var(--accent)]"
              />
              Select all matching my filters
            </label>
          </div>

          <p className="text-xs text-muted-foreground">
            Do-not-call leads are excluded by default. Adding leads to a campaign does not change CRM assignment or status.
          </p>

          {candidateWarning ? (
            <p role="status" className="flex items-center gap-2 rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-[13px] text-warning">
              <AlertTriangle aria-hidden="true" className="size-4" />
              {candidateWarning}
            </p>
          ) : null}

          <div className="max-h-80 overflow-auto rounded-lg border border-border">
            <table className="min-w-full text-left text-[13px]">
              <thead className="sticky top-0 bg-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Select</th>
                  <th className="px-3 py-2 font-medium">Lead</th>
                  <th className="px-3 py-2 font-medium">Phone</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Priority</th>
                  <th className="px-3 py-2 font-medium">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {candidates.map((lead) => (
                  <tr key={lead.id}>
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        aria-label={`Select ${lead.fullName}`}
                        checked={selectAllMatching || selectedLeadIds.includes(lead.id)}
                        disabled={selectAllMatching}
                        onChange={() => toggleLead(lead.id)}
                        className="size-4 accent-[var(--accent)]"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <span className="font-medium">{lead.fullName}</span>
                      <span className="block text-xs text-muted-foreground">
                        {lead.leadNumber}
                        {lead.city ? ` · ${lead.city}` : ""}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">{lead.phone}</td>
                    <td className="px-3 py-2 text-muted-foreground">{LEAD_STATUS_LABELS[lead.status as keyof typeof LEAD_STATUS_LABELS] ?? lead.status}</td>
                    <td className="px-3 py-2 text-muted-foreground">{lead.priority}</td>
                    <td className="px-3 py-2 text-muted-foreground">{lead.source.name}</td>
                  </tr>
                ))}
                {candidates.length === 0 && !loadingCandidates ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">
                      No eligible leads match these filters.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {step === 2 ? (
        <section className="grid gap-6 lg:grid-cols-2">
          <div>
            <h3 className="text-sm font-semibold">Teams</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">Only active teams you may assign are listed.</p>
            <div className="mt-3 space-y-2">
              {teams.map((team) => (
                <label key={team.id} className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm">
                  <input
                    type="checkbox"
                    checked={selectedTeamIds.includes(team.id)}
                    onChange={() => toggleTeam(team.id)}
                    className="size-4 accent-[var(--accent)]"
                  />
                  <span className="font-medium">{team.name}</span>
                </label>
              ))}
              {teams.length === 0 ? <p className="text-[13px] text-muted-foreground">No active teams available.</p> : null}
            </div>
          </div>
          <div>
            <h3 className="text-sm font-semibold">Agents</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Active agents only. Presence is shown for context; an agent need not be Available to be assigned to a future campaign.
            </p>
            <div className="mt-3 max-h-72 space-y-2 overflow-auto">
              {agents.map((agent) => (
                <label key={agent.id} className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm">
                  <input
                    type="checkbox"
                    checked={selectedAgentIds.includes(agent.id)}
                    onChange={() => toggleAgent(agent.id)}
                    className="size-4 accent-[var(--accent)]"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{agent.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {agent.email} · {teamNameById.get(agent.teamId) ?? "Team"} · {agent.presenceStatus}
                    </span>
                  </span>
                </label>
              ))}
              {agents.length === 0 ? <p className="text-[13px] text-muted-foreground">No active agents available.</p> : null}
            </div>
          </div>
        </section>
      ) : null}

      {step === 3 ? (
        <section className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="rule-attempts" className="mb-1 block text-xs font-medium">Maximum attempts (1–20)</label>
            <Input id="rule-attempts" type="number" min={1} max={20} value={maxAttempts} onChange={(e) => setMaxAttempts(Number(e.target.value))} />
          </div>
          <div>
            <label htmlFor="rule-retry" className="mb-1 block text-xs font-medium">Retry interval minutes (1–10080)</label>
            <Input id="rule-retry" type="number" min={1} max={10080} value={retryIntervalMinutes} onChange={(e) => setRetryIntervalMinutes(Number(e.target.value))} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="rule-mode" className="mb-1 block text-xs font-medium">Lead priority mode</label>
            <select id="rule-mode" value={leadPriorityMode} onChange={(e) => setLeadPriorityMode(e.target.value)} className={selectClassName}>
              {LEAD_PRIORITY_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {LEAD_PRIORITY_MODE_LABELS[mode]}
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm">
            <input type="checkbox" checked={allowCallbacks} onChange={(e) => setAllowCallbacks(e.target.checked)} className="size-4 accent-[var(--accent)]" />
            Allow callbacks
          </label>
          <label className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm">
            <input type="checkbox" checked={allowFollowUps} onChange={(e) => setAllowFollowUps(e.target.checked)} className="size-4 accent-[var(--accent)]" />
            Allow follow-ups
          </label>
          <label className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm sm:col-span-2">
            <input type="checkbox" checked={respectDoNotCall} onChange={(e) => setRespectDoNotCall(e.target.checked)} className="size-4 accent-[var(--accent)]" />
            Respect do-not-call (exclude DND leads)
          </label>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            These settings are saved for campaign configuration only. No retry execution or dialing happens in this stage.
          </p>
        </section>
      ) : null}

      {step === 4 ? (
        <section className="space-y-3">
          <p className="rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-[13px] text-warning">
            Permitted calling windows and applicable telecom regulations must be verified before campaign activation. Timezone: {timezone}
          </p>
          <div className="overflow-auto rounded-lg border border-border">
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
                            current.map((item, itemIndex) =>
                              itemIndex === index ? { ...item, isEnabled: e.target.checked } : item,
                            ),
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
                            current.map((item, itemIndex) =>
                              itemIndex === index ? { ...item, startTime: e.target.value } : item,
                            ),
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
                            current.map((item, itemIndex) =>
                              itemIndex === index ? { ...item, endTime: e.target.value } : item,
                            ),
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
        </section>
      ) : null}

      {step === 5 ? (
        <section className="space-y-4">
          <dl className="grid gap-3 sm:grid-cols-2">
            {[
              ["Campaign", `${name || "—"} (${campaignCode || "—"})`],
              ["Type / priority", `${CAMPAIGN_TYPE_LABELS[campaignType as keyof typeof CAMPAIGN_TYPE_LABELS] ?? campaignType} · ${priority}`],
              ["Dates", `${startDate || "—"} to ${endDate || "—"} · ${timezone}`],
              ["Leads", selectedLeadsLabel],
              ["Teams", selectedTeamIds.length ? selectedTeamIds.map((id) => teamNameById.get(id) ?? id).join(", ") : "None"],
              ["Agents", selectedAgentIds.length ? selectedAgentIds.map((id) => agentNameById.get(id) ?? id).join(", ") : "None"],
              ["Rules", `Attempts ${maxAttempts} · Retry ${retryIntervalMinutes} min · ${leadPriorityMode}`],
              ["Schedule", schedule.filter((d) => d.isEnabled).map((d) => `${DAY_LABELS[d.dayOfWeek]} ${d.startTime}–${d.endTime}`).join("; ") || "No enabled days"],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg border border-border bg-background px-3 py-2">
                <dt className="text-[11px] font-medium text-muted-foreground">{label}</dt>
                <dd className="mt-0.5 text-[13px] text-foreground">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="flex items-start gap-2 rounded-lg border border-border bg-muted px-3 py-2 text-[13px] text-muted-foreground">
            <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
            Activation only changes campaign state. It does not start calls, background jobs or lead distribution.
          </p>
        </section>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/80 pt-4">
        <Button type="button" variant="outline" onClick={back} disabled={step === 0 || saving}>
          Back
        </Button>
        <div className="flex flex-wrap gap-2">
          {step < STEPS.length - 1 ? (
            <Button type="button" variant="accent" onClick={next}>
              Continue
            </Button>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={() => void save("DRAFT")} disabled={saving}>
                {saving ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
                Save as draft
              </Button>
              <Button type="button" variant="outline" onClick={() => void save("SCHEDULED")} disabled={saving}>
                Schedule campaign
              </Button>
              <Button type="button" variant="accent" onClick={() => void save("ACTIVE")} disabled={saving}>
                Create and activate
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
