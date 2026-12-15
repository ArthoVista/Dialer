import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight, Plus, Search } from "lucide-react";

import { CampaignBadges } from "@/components/campaigns/campaign-badges";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  CAMPAIGN_PRIORITIES,
  CAMPAIGN_PRIORITY_LABELS,
  CAMPAIGN_STATUSES,
  CAMPAIGN_STATUS_LABELS,
  CAMPAIGN_TYPES,
  CAMPAIGN_TYPE_LABELS,
} from "@/lib/campaigns/constants";
import { formatDate } from "@/lib/format";
import { listCampaigns } from "@/lib/services/campaigns";
import { campaignListQuerySchema } from "@/lib/validation/campaigns";
import type { CampaignPriority, CampaignStatus, CampaignType } from "@/lib/generated/prisma/enums";

export const metadata: Metadata = { title: "Campaigns" };

const selectClassName =
  "h-9 rounded-lg border border-input bg-surface px-2.5 text-[13px] text-foreground shadow-panel outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25";

export default async function CampaignsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requireUser();

  if (
    !can(actor.role, "campaigns.viewAll") &&
    !can(actor.role, "campaigns.viewTeam") &&
    !can(actor.role, "campaigns.viewAssigned")
  ) {
    redirect("/dashboard");
  }

  const params = await searchParams;
  const rawQuery = {
    q: typeof params.q === "string" ? params.q : undefined,
    status: typeof params.status === "string" ? params.status : undefined,
    type: typeof params.type === "string" ? params.type : undefined,
    priority: typeof params.priority === "string" ? params.priority : undefined,
    from: typeof params.from === "string" ? params.from : undefined,
    to: typeof params.to === "string" ? params.to : undefined,
    sort: typeof params.sort === "string" ? params.sort : undefined,
    direction: typeof params.direction === "string" ? params.direction : undefined,
    page: typeof params.page === "string" ? params.page : undefined,
    pageSize: typeof params.pageSize === "string" ? params.pageSize : undefined,
  };
  const parsed = campaignListQuerySchema.safeParse(rawQuery);
  const query = parsed.success ? parsed.data : campaignListQuerySchema.parse({});
  const result = await listCampaigns(actor, {
    ...query,
    status: query.status as CampaignStatus | undefined,
    type: query.type as CampaignType | undefined,
    priority: query.priority as CampaignPriority | undefined,
  });

  const filterValues = {
    q: query.q,
    status: query.status,
    type: query.type,
    priority: query.priority,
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
    return `/campaigns?${next.toString()}`;
  }

  const canCreate = can(actor.role, "campaigns.create");

  return (
    <div className="space-y-5">
      <PageHeader
        title="Campaigns"
        description={`${result.scopeTotal} campaign${result.scopeTotal === 1 ? "" : "s"} in your scope. Configure leads, teams, agents, rules and scripts — no calls are placed from here.`}
        actions={
          canCreate ? (
            <Button asChild variant="accent" size="sm">
              <Link href="/campaigns/new">
                <Plus aria-hidden="true" />
                Create campaign
              </Link>
            </Button>
          ) : null
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Total campaigns", result.scopeTotal],
          ["Active", result.counts.active],
          ["Paused", result.counts.paused],
          ["Draft", result.counts.draft],
        ].map(([label, value]) => (
          <div
            key={String(label)}
            className="rounded-xl border border-border bg-surface px-4 py-3 shadow-panel"
          >
            <p className="text-xs font-medium text-muted-foreground">{label}</p>
            <p className="mt-1 text-2xl font-semibold tracking-tight text-foreground">{value}</p>
          </div>
        ))}
      </div>

      <Panel
        title="Campaigns"
        description={`${result.total} campaign${result.total === 1 ? "" : "s"} match this view`}
        bodyClassName="overflow-x-auto"
      >
        <form action="/campaigns" method="get" className="flex flex-wrap items-end gap-2 px-5 py-4">
          {filterValues.sort ? <input type="hidden" name="sort" value={filterValues.sort} /> : null}
          {filterValues.direction ? (
            <input type="hidden" name="direction" value={filterValues.direction} />
          ) : null}
          <div className="min-w-[190px] flex-1 sm:max-w-xs">
            <label htmlFor="campaign-search" className="mb-1 block text-[11px] font-medium text-muted-foreground">
              Search
            </label>
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                id="campaign-search"
                name="q"
                type="search"
                defaultValue={query.q ?? ""}
                placeholder="Name or campaign code"
                className="h-9 pl-9"
              />
            </div>
          </div>
          <div>
            <label htmlFor="campaign-status-filter" className="mb-1 block text-[11px] font-medium text-muted-foreground">
              Status
            </label>
            <select id="campaign-status-filter" name="status" defaultValue={query.status ?? ""} className={selectClassName}>
              <option value="">Any status</option>
              {CAMPAIGN_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {CAMPAIGN_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="campaign-type-filter" className="mb-1 block text-[11px] font-medium text-muted-foreground">
              Type
            </label>
            <select id="campaign-type-filter" name="type" defaultValue={query.type ?? ""} className={selectClassName}>
              <option value="">Any type</option>
              {CAMPAIGN_TYPES.map((type) => (
                <option key={type} value={type}>
                  {CAMPAIGN_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="campaign-priority-filter" className="mb-1 block text-[11px] font-medium text-muted-foreground">
              Priority
            </label>
            <select id="campaign-priority-filter" name="priority" defaultValue={query.priority ?? ""} className={selectClassName}>
              <option value="">Any priority</option>
              {CAMPAIGN_PRIORITIES.map((priority) => (
                <option key={priority} value={priority}>
                  {CAMPAIGN_PRIORITY_LABELS[priority]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="campaign-from" className="mb-1 block text-[11px] font-medium text-muted-foreground">
              Starts from
            </label>
            <Input id="campaign-from" name="from" type="date" defaultValue={query.from ?? ""} className="h-9" />
          </div>
          <div>
            <label htmlFor="campaign-to" className="mb-1 block text-[11px] font-medium text-muted-foreground">
              Starts to
            </label>
            <Input id="campaign-to" name="to" type="date" defaultValue={query.to ?? ""} className="h-9" />
          </div>
          <Button type="submit" variant="outline">
            Apply
          </Button>
          <Button asChild variant="ghost">
            <Link href="/campaigns">Clear</Link>
          </Button>
        </form>

        {result.campaigns.length === 0 ? (
          <p className="px-5 py-10 text-center text-[13px] text-muted-foreground">
            No campaigns match this view.
            {canCreate ? (
              <>
                {" "}
                <Link href="/campaigns/new" className="font-medium text-accent hover:underline">
                  Create the first campaign
                </Link>
                .
              </>
            ) : null}
          </p>
        ) : (
          <Table>
            <caption className="sr-only">Campaigns in your scope</caption>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Campaign</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Priority</TableHead>
                <TableHead>Teams</TableHead>
                <TableHead>Agents</TableHead>
                <TableHead>Leads</TableHead>
                <TableHead>Start</TableHead>
                <TableHead>End</TableHead>
                <TableHead>Created by</TableHead>
                <TableHead className="w-20">
                  <span className="sr-only">Open</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.campaigns.map((campaign) => (
                <TableRow key={campaign.id}>
                  <TableCell>
                    <Link href={`/campaigns/${campaign.id}`} className="font-medium text-foreground hover:text-accent">
                      {campaign.name}
                    </Link>
                    <span className="block text-xs text-muted-foreground">{campaign.campaignCode}</span>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {CAMPAIGN_TYPE_LABELS[campaign.campaignType]}
                  </TableCell>
                  <TableCell>
                    <CampaignBadges.Status status={campaign.status} />
                  </TableCell>
                  <TableCell>
                    <CampaignBadges.Priority priority={campaign.priority} />
                  </TableCell>
                  <TableCell className="max-w-[180px] truncate text-muted-foreground" title={campaign.teams.map((t) => t.name).join(", ")}>
                    {campaign.teams.length > 0 ? campaign.teams.map((t) => t.name).join(", ") : "—"}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{campaign.agents.length}</TableCell>
                  <TableCell className="text-muted-foreground">{campaign.leadCount}</TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(campaign.startDate)}</TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(campaign.endDate)}</TableCell>
                  <TableCell className="text-muted-foreground">{campaign.createdBy.name}</TableCell>
                  <TableCell>
                    <Button asChild variant="ghost" size="sm">
                      <Link href={`/campaigns/${campaign.id}`}>Open</Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
          <p className="text-xs text-muted-foreground">
            Page {result.page} of {result.pageCount} · {result.pageSize} per page
          </p>
          <div className="flex items-center gap-2">
            <Button asChild={result.page > 1} variant="outline" size="sm" disabled={result.page <= 1}>
              {result.page > 1 ? (
                <Link href={pageHref(result.page - 1)}>
                  <ChevronLeft aria-hidden="true" className="size-3.5" />
                  Previous
                </Link>
              ) : (
                <span>
                  <ChevronLeft aria-hidden="true" className="size-3.5" />
                  Previous
                </span>
              )}
            </Button>
            <Button asChild={result.page < result.pageCount} variant="outline" size="sm" disabled={result.page >= result.pageCount}>
              {result.page < result.pageCount ? (
                <Link href={pageHref(result.page + 1)}>
                  Next
                  <ChevronRight aria-hidden="true" className="size-3.5" />
                </Link>
              ) : (
                <span>
                  Next
                  <ChevronRight aria-hidden="true" className="size-3.5" />
                </span>
              )}
            </Button>
          </div>
        </div>
      </Panel>
    </div>
  );
}
