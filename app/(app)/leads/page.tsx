import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight, Plus, Search, Settings2, Upload } from "lucide-react";

import { LeadsTable } from "@/components/leads/leads-table";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { LEAD_PRIORITIES, LEAD_PRIORITY_LABELS, LEAD_STATUSES, LEAD_STATUS_LABELS } from "@/lib/leads/constants";
import { getLeadFilterOptions, listLeads } from "@/lib/services/leads";
import { leadListQuerySchema } from "@/lib/validation/leads";
import type { LeadPriority, LeadStatus } from "@/lib/generated/prisma/enums";

export const metadata: Metadata = { title: "Leads" };

const selectClassName =
  "h-9 rounded-lg border border-input bg-surface px-2.5 text-[13px] text-foreground shadow-panel outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25";

export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requireUser();

  if (
    !can(actor.role, "leads.viewAll") &&
    !can(actor.role, "leads.viewTeam") &&
    !can(actor.role, "leads.viewAssigned")
  ) {
    redirect("/dashboard");
  }

  const params = await searchParams;
  const rawQuery = {
    q: typeof params.q === "string" ? params.q : undefined,
    status: typeof params.status === "string" ? params.status : undefined,
    priority: typeof params.priority === "string" ? params.priority : undefined,
    sourceId: typeof params.sourceId === "string" ? params.sourceId : undefined,
    assignedToId: typeof params.assignedToId === "string" ? params.assignedToId : undefined,
    teamId: typeof params.teamId === "string" ? params.teamId : undefined,
    from: typeof params.from === "string" ? params.from : undefined,
    to: typeof params.to === "string" ? params.to : undefined,
    sort: typeof params.sort === "string" ? params.sort : undefined,
    direction: typeof params.direction === "string" ? params.direction : undefined,
    page: typeof params.page === "string" ? params.page : undefined,
    pageSize: typeof params.pageSize === "string" ? params.pageSize : undefined,
  };
  const parsed = leadListQuerySchema.safeParse(rawQuery);
  const query = parsed.success ? parsed.data : leadListQuerySchema.parse({});
  const [result, options] = await Promise.all([
    listLeads(actor, {
      ...query,
      status: query.status as LeadStatus | undefined,
      priority: query.priority as LeadPriority | undefined,
    }),
    getLeadFilterOptions(actor),
  ]);

  const filterValues = {
    q: query.q,
    status: query.status,
    priority: query.priority,
    sourceId: query.sourceId,
    assignedToId: query.assignedToId,
    teamId: query.teamId,
    from: query.from,
    to: query.to,
    sort: query.sort,
    direction: query.direction,
  };

  function pageHref(page: number) {
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries(filterValues)) {
      if (value) next.set(key, String(value));
    }
    next.set("page", String(page));
    return `/leads?${next.toString()}`;
  }

  const canAssign = can(actor.role, "leads.assign");
  const canEdit = can(actor.role, "leads.edit") || can(actor.role, "leads.editAssigned");

  return (
    <div className="space-y-5">
      <PageHeader
        title="Leads"
        description={`${result.scopeTotal} lead${result.scopeTotal === 1 ? "" : "s"} in your scope. Search, qualify and assign without leaving the pipeline.`}
        actions={
          <>
            {can(actor.role, "leads.manageSources") ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/leads/sources"><Settings2 aria-hidden="true" />Sources</Link>
              </Button>
            ) : null}
            {can(actor.role, "leads.manageTags") ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/leads/tags"><Settings2 aria-hidden="true" />Tags</Link>
              </Button>
            ) : null}
            {can(actor.role, "leads.import") ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/leads/import"><Upload aria-hidden="true" />Import leads</Link>
              </Button>
            ) : null}
            {can(actor.role, "leads.create") ? (
              <Button asChild variant="accent" size="sm">
                <Link href="/leads/new"><Plus aria-hidden="true" />Add lead</Link>
              </Button>
            ) : null}
          </>
        }
      />

      <Panel
        title="Lead pipeline"
        description={`${result.total} ${result.total === 1 ? "lead matches" : "leads match"} this view`}
        bodyClassName="divide-y divide-border/80"
      >
        <form action="/leads" method="get" className="flex flex-wrap items-end gap-2 px-5 py-4">
          {filterValues.sort ? <input type="hidden" name="sort" value={filterValues.sort} /> : null}
          {filterValues.direction ? <input type="hidden" name="direction" value={filterValues.direction} /> : null}
          <div className="min-w-[190px] flex-1 sm:max-w-xs">
            <label htmlFor="lead-search" className="mb-1 block text-[11px] font-medium text-muted-foreground">Search</label>
            <div className="relative">
              <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input id="lead-search" name="q" type="search" defaultValue={query.q ?? ""} placeholder="Name, phone, email, company or ID" className="h-9 pl-9" />
            </div>
          </div>
          <div>
            <label htmlFor="lead-status-filter" className="mb-1 block text-[11px] font-medium text-muted-foreground">Status</label>
            <select id="lead-status-filter" name="status" defaultValue={query.status ?? ""} className={selectClassName}>
              <option value="">Any status</option>
              {LEAD_STATUSES.map((status) => <option key={status} value={status}>{LEAD_STATUS_LABELS[status]}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="lead-priority-filter" className="mb-1 block text-[11px] font-medium text-muted-foreground">Priority</label>
            <select id="lead-priority-filter" name="priority" defaultValue={query.priority ?? ""} className={selectClassName}>
              <option value="">Any priority</option>
              {LEAD_PRIORITIES.map((priority) => <option key={priority} value={priority}>{LEAD_PRIORITY_LABELS[priority]}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="lead-source-filter" className="mb-1 block text-[11px] font-medium text-muted-foreground">Source</label>
            <select id="lead-source-filter" name="sourceId" defaultValue={query.sourceId ?? ""} className={selectClassName}>
              <option value="">Any source</option>
              {options.sources.map((source) => <option key={source.id} value={source.id}>{source.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="lead-team-filter" className="mb-1 block text-[11px] font-medium text-muted-foreground">Team</label>
            <select id="lead-team-filter" name="teamId" defaultValue={query.teamId ?? ""} className={selectClassName}>
              <option value="">Any team</option>
              {options.teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="lead-agent-filter" className="mb-1 block text-[11px] font-medium text-muted-foreground">Agent</label>
            <select id="lead-agent-filter" name="assignedToId" defaultValue={query.assignedToId ?? ""} className={selectClassName}>
              <option value="">Any agent</option>
              {options.agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="lead-from" className="mb-1 block text-[11px] font-medium text-muted-foreground">Created from</label>
            <Input id="lead-from" name="from" type="date" defaultValue={query.from ?? ""} className="h-9" />
          </div>
          <div>
            <label htmlFor="lead-to" className="mb-1 block text-[11px] font-medium text-muted-foreground">Created to</label>
            <Input id="lead-to" name="to" type="date" defaultValue={query.to ?? ""} className="h-9" />
          </div>
          <Button type="submit" variant="outline">Apply</Button>
          <Button asChild variant="ghost"><Link href="/leads">Clear</Link></Button>
        </form>

        <LeadsTable
          rows={result.leads}
          sort={query.sort ?? "createdAt"}
          direction={query.direction ?? "desc"}
          teams={canAssign ? options.teams : []}
          agents={canAssign ? options.agents : []}
          tags={options.tags}
          canAssign={canAssign}
          canEdit={canEdit}
          canTag={can(actor.role, "leads.tag")}
          canArchive={can(actor.role, "leads.archive")}
        />

        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
          <p className="text-xs text-muted-foreground">Page {result.page} of {result.pageCount} · {result.pageSize} per page</p>
          <div className="flex items-center gap-2">
            <Button asChild={result.page > 1} variant="outline" size="sm" disabled={result.page <= 1}>
              {result.page > 1 ? <Link href={pageHref(result.page - 1)}>Previous</Link> : <span><ChevronLeft aria-hidden="true" className="size-3.5" />Previous</span>}
            </Button>
            <Button asChild={result.page < result.pageCount} variant="outline" size="sm" disabled={result.page >= result.pageCount}>
              {result.page < result.pageCount ? <Link href={pageHref(result.page + 1)}>Next</Link> : <span>Next<ChevronRight aria-hidden="true" className="size-3.5" /></span>}
            </Button>
          </div>
        </div>
      </Panel>
    </div>
  );
}
