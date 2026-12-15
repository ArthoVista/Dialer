import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { CreateFollowUpForm } from "@/components/followups/create-followup-form";
import { FollowUpActions } from "@/components/followups/followup-actions";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/shared/panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/format";
import { leadAccessWhere } from "@/lib/services/leads/access";
import {
  followUpScopeWhere,
} from "@/lib/services/followups/access";
import {
  getFollowUpCounts,
  listFollowUps,
  type DerivedFollowUpStatus,
} from "@/lib/services/followups/followups";

export const metadata: Metadata = {
  title: "Follow-ups",
};

const selectClassName =
  "h-9 rounded-lg border border-input bg-surface px-2.5 text-[13px] text-foreground shadow-panel outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25";

const BUCKETS = [
  { value: "", label: "All" },
  { value: "TODAY", label: "Today" },
  { value: "TOMORROW", label: "Tomorrow" },
  { value: "THIS_WEEK", label: "This week" },
  { value: "OVERDUE", label: "Overdue" },
  { value: "UPCOMING", label: "Upcoming" },
  { value: "COMPLETED", label: "Completed" },
  { value: "CANCELLED", label: "Cancelled" },
] as const;

const TYPE_LABELS: Record<string, string> = {
  SCHEDULED_CALLBACK: "Scheduled callback",
  SALES_FOLLOW_UP: "Sales follow-up",
  INTERESTED_LEAD: "Interested lead",
  DOCUMENT_COLLECTION: "Document collection",
  MEETING_FOLLOW_UP: "Meeting follow-up",
  OTHER: "Other",
};

function statusBadge(derived: DerivedFollowUpStatus) {
  switch (derived) {
    case "OVERDUE":
      return <Badge variant="destructive">Overdue</Badge>;
    case "COMPLETED":
      return <Badge variant="success">Completed</Badge>;
    case "CANCELLED":
      return <Badge variant="outline">Cancelled</Badge>;
    default:
      return <Badge variant="warning">Pending</Badge>;
  }
}

export default async function FollowUpsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requireUser();

  if (
    !can(actor.role, "followups.viewOwn") &&
    !can(actor.role, "followups.viewTeam") &&
    !can(actor.role, "followups.viewAll")
  ) {
    redirect("/dashboard");
  }

  const params = await searchParams;
  const text = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : undefined);
  const bucket = text("bucket") ?? "";
  const agentId = text("agentId") ?? "";
  const teamId = text("teamId") ?? "";
  const campaignId = text("campaignId") ?? "";
  const type = text("type") ?? "";
  const page = Math.max(1, Number.parseInt(text("page") ?? "1", 10) || 1);

  const scope = await followUpScopeWhere(actor);
  const [list, counts] = await Promise.all([
    listFollowUps(actor, {
      bucket: bucket || undefined,
      agentId: agentId || undefined,
      teamId: teamId || undefined,
      campaignId: campaignId || undefined,
      type: type || undefined,
      page,
      pageSize: 25,
    }),
    getFollowUpCounts(actor),
  ]);

  // Filter options stay inside the actor scope.
  const [agents, teams, campaigns, visibleLeads] = await Promise.all([
    can(actor.role, "followups.viewAll")
      ? db.user.findMany({
          where: { role: "AGENT", isActive: true },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        })
      : can(actor.role, "followups.viewTeam")
        ? db.user.findMany({
            where: {
              id: { in: [] },
            },
            select: { id: true, name: true },
          })
        : Promise.resolve([{ id: actor.id, name: actor.name }]),
    db.team.findMany({
      where: can(actor.role, "followups.viewAll")
        ? { isActive: true }
        : can(actor.role, "followups.viewTeam")
          ? { managerId: actor.id }
          : { id: { in: [] } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    db.campaign.findMany({
      where: { archivedAt: null },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
      take: 100,
    }),
    db.lead.findMany({
      where: { AND: [{ deletedAt: null }, await leadAccessWhere(actor)] },
      select: { id: true, fullName: true, leadNumber: true },
      orderBy: { fullName: "asc" },
      take: 100,
    }),
  ]);
  void scope;
  void campaigns;

  // For managers, agent options come from follow-up rows in scope (no leak).
  const managerAgents = can(actor.role, "followups.viewTeam") && !can(actor.role, "followups.viewAll")
    ? await db.user.findMany({
        where: {
          id: {
            in: (
              await db.followUp.findMany({
                where: scope,
                select: { agentId: true },
                distinct: ["agentId"],
              })
            )
              .map((r) => r.agentId)
              .filter((v): v is string => Boolean(v)),
          },
        },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      })
    : agents;

  const canManage = can(actor.role, "followups.manage");
  const pageLink = (next: number) => {
    const qs = new URLSearchParams();
    if (bucket) qs.set("bucket", bucket);
    if (agentId) qs.set("agentId", agentId);
    if (teamId) qs.set("teamId", teamId);
    if (campaignId) qs.set("campaignId", campaignId);
    if (type) qs.set("type", type);
    qs.set("page", String(next));
    return `/follow-ups?${qs.toString()}`;
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Follow-ups"
        description="Scheduled callbacks and follow-ups in your scope. Overdue is calculated from the scheduled time — no reminders are sent automatically."
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "Due today", value: counts.dueToday },
          { label: "Upcoming", value: counts.upcoming },
          { label: "Overdue", value: counts.overdue },
          { label: "Completed today", value: counts.completedToday },
        ].map((c) => (
          <div
            key={c.label}
            className="rounded-xl border border-border bg-surface px-4 py-3 shadow-panel"
          >
            <p className="text-xs text-muted-foreground">{c.label}</p>
            <p className="mt-1 text-xl font-semibold text-foreground">{c.value}</p>
          </div>
        ))}
      </div>

      {canManage ? (
        <Panel title="Schedule a follow-up" description="The linked lead's next follow-up date updates automatically.">
          <div className="px-5 py-4">
            <CreateFollowUpForm leads={visibleLeads} />
          </div>
        </Panel>
      ) : null}

      <Panel title="Follow-up queue" description="Times shown in your local browser format; day boundaries use Asia/Kolkata.">
        <form method="get" className="flex flex-wrap items-end gap-2 border-b border-border/80 px-5 py-3">
          <label className="space-y-1 text-xs text-muted-foreground">
            Period
            <select name="bucket" defaultValue={bucket} className={selectClassName} aria-label="Period">
              {BUCKETS.map((b) => (
                <option key={b.value} value={b.value}>{b.label}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs text-muted-foreground">
            Agent
            <select name="agentId" defaultValue={agentId} className={selectClassName} aria-label="Agent">
              <option value="">All agents in scope</option>
              {managerAgents.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </label>
          {teams.length > 0 ? (
            <label className="space-y-1 text-xs text-muted-foreground">
              Team
              <select name="teamId" defaultValue={teamId} className={selectClassName} aria-label="Team">
                <option value="">All teams</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="space-y-1 text-xs text-muted-foreground">
            Campaign
            <select name="campaignId" defaultValue={campaignId} className={selectClassName} aria-label="Campaign">
              <option value="">All campaigns</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs text-muted-foreground">
            Type
            <select name="type" defaultValue={type} className={selectClassName} aria-label="Type">
              <option value="">All types</option>
              {Object.entries(TYPE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
          <Button type="submit" size="sm">Apply filters</Button>
        </form>

        {list.items.length === 0 ? (
          <p className="px-5 py-8 text-[13px] text-muted-foreground">
            No follow-ups match these filters. Scheduled callbacks from call dispositions appear here.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Lead</TableHead>
                <TableHead>Agent</TableHead>
                <TableHead>Campaign</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Scheduled</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Priority</TableHead>
                <TableHead>Notes</TableHead>
                <TableHead>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell>
                    <Link href={`/leads/${item.leadId}`} className="font-medium text-foreground hover:underline">
                      {item.leadName}
                    </Link>
                    <span className="block text-xs text-muted-foreground">{item.phone}</span>
                  </TableCell>
                  <TableCell>{item.agentName ?? "—"}</TableCell>
                  <TableCell>{item.campaignName ?? "—"}</TableCell>
                  <TableCell>{TYPE_LABELS[item.type] ?? item.type}</TableCell>
                  <TableCell>{formatDateTime(item.scheduledAt)}</TableCell>
                  <TableCell>{statusBadge(item.derivedStatus)}</TableCell>
                  <TableCell>{item.priority}</TableCell>
                  <TableCell className="max-w-[180px] truncate" title={item.notes ?? undefined}>
                    {item.notes ?? "—"}
                  </TableCell>
                  <TableCell>
                    <div className="space-y-2">
                      <FollowUpActions
                        followUpId={item.id}
                        scheduledAtIso={item.scheduledAt.toISOString()}
                        canManage={canManage && item.derivedStatus !== "COMPLETED" && item.derivedStatus !== "CANCELLED"}
                      />
                      {item.callId ? (
                        <Link href={`/call-history/${item.callId}`} className="block text-xs text-accent hover:underline">
                          Open call
                        </Link>
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        <div className="flex items-center justify-between border-t border-border/80 px-5 py-3 text-[13px] text-muted-foreground">
          <span>
            Page {list.page} of {list.totalPages} · {list.total} follow-ups
          </span>
          <div className="flex gap-2">
            <Button asChild variant="outline" size="sm" disabled={list.page <= 1}>
              <Link href={pageLink(list.page - 1)} aria-disabled={list.page <= 1}>
                <ChevronLeft aria-hidden="true" className="size-4" /> Previous
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm" disabled={list.page >= list.totalPages}>
              <Link href={pageLink(list.page + 1)} aria-disabled={list.page >= list.totalPages}>
                Next <ChevronRight aria-hidden="true" className="size-4" />
              </Link>
            </Button>
          </div>
        </div>
      </Panel>
    </div>
  );
}
