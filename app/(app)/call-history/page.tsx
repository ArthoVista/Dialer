import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/shared/panel";
import { Badge } from "@/components/ui/badge";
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
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/format";
import { listCallHistoryPage } from "@/lib/services/calls/call-history";
import {
  CALL_STATUS_LABELS,
  DISPOSITION_LABELS,
} from "@/lib/services/telephony/manual-call-service";
import { istTodayStart, toIstDateInput } from "@/lib/reports/date-range";

export const metadata: Metadata = {
  title: "Call History",
};

const selectClassName =
  "h-9 rounded-lg border border-input bg-surface px-2.5 text-[13px] text-foreground shadow-panel outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25";

function statusVariant(status: string): "success" | "destructive" | "warning" | "outline" | "info" {
  if (status === "COMPLETED" || status === "ANSWERED") return "success";
  if (status === "FAILED") return "destructive";
  if (status === "BUSY" || status === "NO_ANSWER" || status === "RINGING") return "warning";
  if (status === "IN_PROGRESS") return "info";
  return "outline";
}

function formatDuration(seconds: number | null): string {
  if (seconds === null) return "—";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m}:${String(s).padStart(2, "0")}` : `${s}s`;
}

export default async function CallHistoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requireUser();

  if (
    !can(actor.role, "calls.viewOwn") &&
    !can(actor.role, "calls.viewTeam") &&
    !can(actor.role, "calls.viewAll")
  ) {
    redirect("/dashboard");
  }

  const params = await searchParams;
  const text = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : undefined);
  const from = text("from") ?? "";
  const to = text("to") ?? "";
  const agentId = text("agentId") ?? "";
  const teamId = text("teamId") ?? "";
  const campaignId = text("campaignId") ?? "";
  const status = text("status") ?? "";
  const disposition = text("disposition") ?? "";
  const direction = text("direction") ?? "";
  const page = Math.max(1, Number.parseInt(text("page") ?? "1", 10) || 1);

  const list = await listCallHistoryPage(actor, {
    from: from || undefined,
    to: to || undefined,
    agentId: agentId || undefined,
    teamId: teamId || undefined,
    campaignId: campaignId || undefined,
    status: status || undefined,
    disposition: disposition || undefined,
    direction: direction || undefined,
    page,
    pageSize: 25,
  });

  const [agents, teams, campaigns] = await Promise.all([
    can(actor.role, "calls.viewAll")
      ? db.user.findMany({
          where: { role: "AGENT", isActive: true },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        })
      : Promise.resolve([{ id: actor.id, name: actor.name }]),
    db.team.findMany({
      where: can(actor.role, "calls.viewAll")
        ? { isActive: true }
        : can(actor.role, "calls.viewTeam")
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
  ]);

  const todayInput = toIstDateInput(istTodayStart());
  const pageLink = (next: number) => {
    const qs = new URLSearchParams();
    if (from) qs.set("from", from);
    if (to) qs.set("to", to);
    if (agentId) qs.set("agentId", agentId);
    if (teamId) qs.set("teamId", teamId);
    if (campaignId) qs.set("campaignId", campaignId);
    if (status) qs.set("status", status);
    if (disposition) qs.set("disposition", disposition);
    if (direction) qs.set("direction", direction);
    qs.set("page", String(next));
    return `/call-history?${qs.toString()}`;
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Call History"
        description="Every placed call in your scope, with its outcome, disposition and recording status. Playback opens only for recordings stored privately."
      />

      <Panel title="Call records" description="Newest first, paginated on the server.">
        <form method="get" className="flex flex-wrap items-end gap-2 border-b border-border/80 px-5 py-3">
          <label className="space-y-1 text-xs text-muted-foreground">
            From
            <Input type="date" name="from" defaultValue={from} max={todayInput} className="h-9" aria-label="From date" />
          </label>
          <label className="space-y-1 text-xs text-muted-foreground">
            To
            <Input type="date" name="to" defaultValue={to} className="h-9" aria-label="To date" />
          </label>
          <label className="space-y-1 text-xs text-muted-foreground">
            Agent
            <select name="agentId" defaultValue={agentId} className={selectClassName} aria-label="Agent">
              <option value="">All agents in scope</option>
              {agents.map((a) => (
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
            Status
            <select name="status" defaultValue={status} className={selectClassName} aria-label="Call status">
              <option value="">All statuses</option>
              {Object.entries(CALL_STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs text-muted-foreground">
            Disposition
            <select name="disposition" defaultValue={disposition} className={selectClassName} aria-label="Disposition">
              <option value="">All dispositions</option>
              {Object.entries(DISPOSITION_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs text-muted-foreground">
            Direction
            <select name="direction" defaultValue={direction} className={selectClassName} aria-label="Direction">
              <option value="">All directions</option>
              <option value="OUTBOUND">Outbound</option>
              <option value="INBOUND">Inbound</option>
            </select>
          </label>
          <Button type="submit" size="sm">Apply filters</Button>
        </form>

        {list.items.length === 0 ? (
          <p className="px-5 py-8 text-[13px] text-muted-foreground">
            No calls match these filters. Calls placed from the dialer appear here once recorded.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Lead / Number</TableHead>
                <TableHead>Agent</TableHead>
                <TableHead>Campaign</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Disposition</TableHead>
                <TableHead>Started</TableHead>
                <TableHead>Duration</TableHead>
                <TableHead>Recording</TableHead>
                <TableHead>Provider ref</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell>
                    {item.leadId ? (
                      <Link href={`/leads/${item.leadId}`} className="font-medium text-foreground hover:underline">
                        {item.leadName}
                      </Link>
                    ) : (
                      <span className="font-medium text-foreground">{item.manualNumber ?? "—"}</span>
                    )}
                    <span className="block text-xs text-muted-foreground">
                      {item.leadNumber ?? (item.leadId ? "" : "Manually dialed")}
                    </span>
                  </TableCell>
                  <TableCell>{item.agentName ?? "—"}</TableCell>
                  <TableCell>{item.campaignName ?? "—"}</TableCell>
                  <TableCell>
                    <Badge variant={statusVariant(item.status)}>{item.statusLabel}</Badge>
                    {item.isTestCall ? (
                      <span className="ml-1 text-[11px] text-muted-foreground">test</span>
                    ) : null}
                  </TableCell>
                  <TableCell>{item.dispositionLabel ?? "—"}</TableCell>
                  <TableCell>{formatDateTime(item.startedAt ?? item.createdAt)}</TableCell>
                  <TableCell>{formatDuration(item.durationSeconds)}</TableCell>
                  <TableCell>
                    {item.recordingStatus ? (
                      <Link
                        href={`/call-history/${item.id}`}
                        className="text-xs text-accent hover:underline"
                      >
                        {item.recordingStatus === "AVAILABLE"
                          ? "Available"
                          : item.recordingStatus === "DELETED" || item.recordingStatus === "EXPIRED"
                            ? "Deleted"
                            : item.recordingStatus === "FAILED"
                              ? "Failed"
                              : item.recordingStatus === "NOT_AVAILABLE"
                                ? "Not available"
                                : "Processing"}
                      </Link>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Link href={`/call-history/${item.id}`} className="text-xs text-accent hover:underline">
                      {item.providerCallId ?? "Details"}
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        <div className="flex items-center justify-between border-t border-border/80 px-5 py-3 text-[13px] text-muted-foreground">
          <span>
            Page {list.page} of {list.totalPages} · {list.total} calls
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
