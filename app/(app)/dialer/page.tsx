import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { DialerWorkspace } from "@/components/dialer/dialer-workspace";
import { FollowUpPanel } from "@/components/dialer/followup-panel";
import { ProgressivePanel } from "@/components/dialer/progressive-panel";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/shared/panel";
import { Badge } from "@/components/ui/badge";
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
  getDialerWorkspace,
  listCallHistory,
} from "@/lib/services/telephony/manual-call-service";
import {
  getProgressiveGate,
  getProgressiveSessionView,
  listProgressiveCampaigns,
} from "@/lib/services/progressive";
import {
  getFollowUpCounts,
  listFollowUps,
} from "@/lib/services/followups/followups";

export const metadata: Metadata = {
  title: "Dialer",
};

interface PageProps {
  searchParams: Promise<{
    leadId?: string;
    campaignId?: string;
    page?: string;
    status?: string;
    disposition?: string;
    q?: string;
  }>;
}

function formatTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDuration(seconds: number | null): string {
  if (seconds == null) return "—";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

const HISTORY_STATUSES = [
  "INITIATED",
  "QUEUED",
  "RINGING",
  "IN_PROGRESS",
  "ANSWERED",
  "COMPLETED",
  "FAILED",
  "BUSY",
  "NO_ANSWER",
  "CANCELED",
  "UNKNOWN",
];

const HISTORY_DISPOSITIONS = [
  "INTERESTED",
  "NOT_INTERESTED",
  "CALLBACK_REQUESTED",
  "NO_ANSWER",
  "BUSY",
  "WRONG_NUMBER",
  "NOT_REACHABLE",
  "CONVERTED",
  "OTHER",
];

export default async function DialerPage({ searchParams }: PageProps) {
  const user = await requireUser();
  if (!can(user.role, "dialer.view")) {
    notFound();
  }
  const actor = { id: user.id, role: user.role };
  const params = await searchParams;
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);

  const [workspace, history, progressiveSession, progressiveGate, progressiveCampaigns, followUpCounts, followUpItems] =
    await Promise.all([
      getDialerWorkspace(actor),
      listCallHistory(actor, {
      page,
      pageSize: 20,
      status: params.status || undefined,
      disposition: params.disposition || undefined,
      q: params.q || undefined,
    }),
    getProgressiveSessionView(actor),
    getProgressiveGate(),
    listProgressiveCampaigns(actor).then((rows) =>
      rows.map((c) => ({ id: c.id, name: c.name, campaignCode: c.campaignCode })),
    ),
    getFollowUpCounts(actor),
    listFollowUps(actor, { bucket: "THIS_WEEK", page: 1, pageSize: 8 }),
  ]);

  const latest = history.items[0] ?? null;
  const buildHref = (overrides: Record<string, string | number | undefined>) => {
    const sp = new URLSearchParams();
    const merged: Record<string, string | number | undefined> = {
      page,
      status: params.status,
      disposition: params.disposition,
      q: params.q,
      ...overrides,
    };
    for (const [key, value] of Object.entries(merged)) {
      if (value !== undefined && value !== "") sp.set(key, String(value));
    }
    const qs = sp.toString();
    return qs ? `/dialer?${qs}` : "/dialer";
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dialer"
        description="Manual click-to-call through Exotel. A successful request is not a connected call; real status arrives by callback."
      />
      <DialerWorkspace
        agentName={user.name}
        agentRole={user.role.replace(/_/g, " ")}
        presenceStatus={workspace.presenceStatus}
        gate={workspace.gate}
        activeCall={workspace.activeCall}
        latestCall={latest}
        preselectedLeadId={params.leadId ?? null}
        preselectedCampaignId={params.campaignId ?? null}
      />
      <ProgressivePanel
        session={progressiveSession}
        gate={progressiveGate}
        campaigns={progressiveCampaigns}
        presenceStatus={workspace.presenceStatus}
      />
      <FollowUpPanel
        data={{
          dueToday: followUpCounts.dueToday,
          upcoming: followUpCounts.upcoming,
          overdue: followUpCounts.overdue,
          completedToday: followUpCounts.completedToday,
          items: followUpItems.items,
          callingEnabled: workspace.gate.ready,
        }}
      />

      <Panel
        title="Recent calls"
        description="Scoped by your role: your calls, your team calls, or all calls. Filters run on the server."
      >
        <form method="get" className="flex flex-wrap items-end gap-3 px-5 py-4">
          <label className="text-xs font-medium text-muted-foreground" htmlFor="hist-q">
            Search
            <input
              id="hist-q"
              name="q"
              defaultValue={params.q ?? ""}
              placeholder="Lead, agent or campaign"
              className="mt-1 block w-56 rounded-md border border-input bg-background px-3 py-2 text-sm"
            />
          </label>
          <label className="text-xs font-medium text-muted-foreground" htmlFor="hist-status">
            Provider status
            <select
              id="hist-status"
              name="status"
              defaultValue={params.status ?? ""}
              className="mt-1 block rounded-md border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="">All</option>
              {HISTORY_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-muted-foreground" htmlFor="hist-disp">
            Disposition
            <select
              id="hist-disp"
              name="disposition"
              defaultValue={params.disposition ?? ""}
              className="mt-1 block rounded-md border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="">All</option>
              {HISTORY_DISPOSITIONS.map((d) => (
                <option key={d} value={d}>
                  {d.replace(/_/g, " ")}
                </option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
          >
            Apply filters
          </button>
          <Link href="/dialer" className="text-sm text-muted-foreground underline">
            Clear
          </Link>
        </form>

        {history.items.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-muted-foreground">
            No calls yet in this scope. Calls you place will appear here with their
            real provider status.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Lead / number</TableHead>
                  <TableHead>Agent</TableHead>
                  <TableHead>Started</TableHead>
                  <TableHead>Duration</TableHead>
                  <TableHead>Provider status</TableHead>
                  <TableHead>Disposition</TableHead>
                  <TableHead>Campaign</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.items.map((call) => (
                  <TableRow key={call.id}>
                    <TableCell>{call.leadName ?? "Manual number"}</TableCell>
                    <TableCell>{call.agentName ?? "—"}</TableCell>
                    <TableCell>{formatTime(call.startedAt ?? call.createdAt)}</TableCell>
                    <TableCell>{formatDuration(call.durationSeconds)}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{call.statusLabel}</Badge>
                    </TableCell>
                    <TableCell>{call.dispositionLabel ?? "—"}</TableCell>
                    <TableCell>{call.campaignName ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        {history.totalPages > 1 ? (
          <nav className="flex items-center justify-between px-5 py-4 text-sm" aria-label="Call history pages">
            {page > 1 ? (
              <Link href={buildHref({ page: page - 1 })} className="underline">
                Previous
              </Link>
            ) : (
              <span className="text-muted-foreground">Previous</span>
            )}
            <span className="text-muted-foreground">
              Page {history.page} of {history.totalPages} · {history.total} calls
            </span>
            {page < history.totalPages ? (
              <Link href={buildHref({ page: page + 1 })} className="underline">
                Next
              </Link>
            ) : (
              <span className="text-muted-foreground">Next</span>
            )}
          </nav>
        ) : null}

        <p className="border-t border-border/80 px-5 py-3 text-xs text-muted-foreground">
          A number stored in the CRM is not proof of consent to call. Verify consent,
          DND status and permitted calling hours before production use; this app does
          not guarantee TRAI compliance.
        </p>
      </Panel>
    </div>
  );
}
