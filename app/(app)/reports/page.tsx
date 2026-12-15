import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Download } from "lucide-react";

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
import { MAX_EXPORT_ROWS } from "@/lib/reports/csv";
import {
  isValidPreset,
  resolveDateRange,
  toIstDateInput,
  type DatePreset,
} from "@/lib/reports/date-range";
import {
  getAgentPerformance,
  getCallAnalytics,
  getCampaignAnalytics,
  getFollowUpAnalytics,
  getLeadAnalytics,
  getOverviewReport,
  getProgressiveReport,
} from "@/lib/services/reports/reports-service";

export const metadata: Metadata = {
  title: "Reports",
};

const selectClassName =
  "h-9 rounded-lg border border-input bg-surface px-2.5 text-[13px] text-foreground shadow-panel outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-ring/25";

const PRESETS: Array<{ value: DatePreset; label: string }> = [
  { value: "TODAY", label: "Today" },
  { value: "YESTERDAY", label: "Yesterday" },
  { value: "LAST_7", label: "Last 7 days" },
  { value: "LAST_30", label: "Last 30 days" },
  { value: "THIS_MONTH", label: "This month" },
  { value: "PREV_MONTH", label: "Previous month" },
  { value: "CUSTOM", label: "Custom range" },
];

function pct(value: number | null): string {
  return value === null ? "—" : `${value}%`;
}

function exportHref(type: string, preset: string, from: string, to: string): string {
  const qs = new URLSearchParams({ type, preset });
  if (preset === "CUSTOM") {
    if (from) qs.set("from", from);
    if (to) qs.set("to", to);
  }
  return `/api/reports/export?${qs.toString()}`;
}

function ExportButton({ href, canExport }: { href: string; canExport: boolean }) {
  if (!canExport) return null;
  return (
    <Button asChild variant="outline" size="sm">
      <a href={href}>
        <Download aria-hidden="true" className="size-4" /> CSV
      </a>
    </Button>
  );
}

function StatGrid({ items }: { items: Array<{ label: string; value: string; hint?: string }> }) {
  return (
    <div className="grid grid-cols-2 gap-3 px-5 py-4 lg:grid-cols-4">
      {items.map((item) => (
        <div key={item.label} className="rounded-lg border border-border/80 bg-muted/30 px-3 py-2.5">
          <p className="text-[11px] text-muted-foreground">{item.label}</p>
          <p className="mt-0.5 text-lg font-semibold text-foreground">{item.value}</p>
          {item.hint ? <p className="text-[11px] text-muted-foreground">{item.hint}</p> : null}
        </div>
      ))}
    </div>
  );
}

function BarList({
  rows,
  max,
}: {
  rows: Array<{ label: string; value: number }>;
  max: number;
}) {
  if (rows.length === 0) {
    return <p className="px-5 py-4 text-[13px] text-muted-foreground">No data in this period.</p>;
  }
  return (
    <ul className="divide-y divide-border/80 px-5">
      {rows.map((row) => (
        <li key={row.label} className="py-2">
          <div className="flex items-center justify-between gap-3 text-[13px]">
            <span className="text-foreground">{row.label}</span>
            <span className="text-numeric font-medium text-muted-foreground">{row.value}</span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-accent"
              style={{ width: `${Math.max(2, (row.value / Math.max(1, max)) * 100)}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requireUser();

  if (
    !can(actor.role, "reports.viewAll") &&
    !can(actor.role, "reports.viewTeam") &&
    !can(actor.role, "reports.viewSelf")
  ) {
    redirect("/dashboard");
  }

  const params = await searchParams;
  const text = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : undefined);
  const presetParam = text("preset") ?? "LAST_30";
  const preset: DatePreset = isValidPreset(presetParam) ? presetParam : "LAST_30";
  const customFrom = text("from") ?? "";
  const customTo = text("to") ?? "";

  const range =
    resolveDateRange(preset, customFrom, customTo) ??
    resolveDateRange("LAST_30")!;
  const canExport = can(actor.role, "reports.export");

  const [overview, callAnalytics, leadAnalytics, followUpAnalytics, campaignAnalytics, agentPerformance, progressive] =
    await Promise.all([
      getOverviewReport(actor, range),
      getCallAnalytics(actor, range),
      getLeadAnalytics(actor, range),
      getFollowUpAnalytics(actor, range),
      getCampaignAnalytics(actor, range),
      getAgentPerformance(actor, range),
      getProgressiveReport(actor, range),
    ]);

  const scopeLabel = can(actor.role, "reports.viewAll")
    ? "organization"
    : can(actor.role, "reports.viewTeam")
      ? "your teams"
      : "you";

  const maxDay = Math.max(1, ...callAnalytics.byDay.map((d) => d.count));
  const maxLeadDay = Math.max(1, ...leadAnalytics.createdByDay.map((d) => d.count));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports"
        description={`Reporting period: ${range.label}. All figures come from persisted records for ${scopeLabel}. Day boundaries use Asia/Kolkata. Definitions: docs/REPORTING_METRIC_DEFINITIONS.md.`}
      />

      <Panel title="Date range" description={`Exports are limited to ${MAX_EXPORT_ROWS.toLocaleString("en-IN")} rows.`}>
        <form method="get" className="flex flex-wrap items-end gap-2 px-5 py-4">
          <label className="space-y-1 text-xs text-muted-foreground">
            Period
            <select name="preset" defaultValue={preset} className={selectClassName} aria-label="Reporting period">
              {PRESETS.map((p) => (
                <option key={p.value} value={p.value}>{p.label}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs text-muted-foreground">
            From (custom)
            <Input type="date" name="from" defaultValue={customFrom || toIstDateInput(range.from)} className="h-9" aria-label="Custom from date" />
          </label>
          <label className="space-y-1 text-xs text-muted-foreground">
            To (custom)
            <Input
              type="date"
              name="to"
              defaultValue={customTo || toIstDateInput(new Date(range.to.getTime() - 1))}
              className="h-9"
              aria-label="Custom to date"
            />
          </label>
          <Button type="submit" size="sm">Apply</Button>
        </form>
      </Panel>

      <Panel
        title="Overview"
        description="Leads created in the period; calls initiated in the period; overdue is a snapshot at the current time."
        action={<ExportButton href={exportHref("leads", preset, customFrom, customTo)} canExport={canExport} />}
      >
        <StatGrid
          items={[
            { label: "Leads created", value: String(overview.leadsCreated) },
            { label: "Leads assigned", value: String(overview.leadsAssigned), hint: "of those created, with an agent" },
            { label: "Leads converted", value: String(overview.leadsConverted), hint: `Conversion rate ${pct(overview.conversionRate)}` },
            { label: "Active campaigns", value: String(overview.activeCampaigns), hint: "current snapshot" },
            { label: "Calls initiated", value: String(overview.callsInitiated) },
            { label: "Calls completed", value: String(overview.callsCompleted) },
            { label: "Calls failed", value: String(overview.callsFailed) },
            { label: "Calls connected (answered)", value: String(overview.callsConnected) },
            { label: "Follow-ups due in period", value: String(overview.followUpsDue) },
            { label: "Follow-ups completed", value: String(overview.followUpsCompleted) },
            { label: "Overdue follow-ups now", value: String(overview.overdueFollowUpsNow), hint: "snapshot" },
          ]}
        />
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel
          title="Call analytics"
          description={`Answer rate = answered ÷ eligible attempts × 100. Currently ${callAnalytics.answeredCalls} answered of ${callAnalytics.eligibleAttempts} eligible.`}
          action={<ExportButton href={exportHref("calls", preset, customFrom, customTo)} canExport={canExport} />}
        >
          <StatGrid
            items={[
              { label: "Answer rate", value: pct(callAnalytics.answerRate), hint: "— when no answered-call data" },
              { label: "Avg duration (sec)", value: callAnalytics.avgDurationSeconds === null ? "—" : String(callAnalytics.avgDurationSeconds) },
              { label: "Answered calls", value: String(callAnalytics.answeredCalls) },
              { label: "Eligible attempts", value: String(callAnalytics.eligibleAttempts) },
            ]}
          />
          <BarList rows={callAnalytics.byDay.map((d) => ({ label: d.date, value: d.count }))} max={maxDay} />
        </Panel>

        <Panel title="Leads created by day">
          <BarList rows={leadAnalytics.createdByDay.map((d) => ({ label: d.date, value: d.count }))} max={maxLeadDay} />
        </Panel>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title="Calls by status">
          <BarList
            rows={callAnalytics.byStatus.map((r) => ({ label: r.status.replaceAll("_", " "), value: r.count }))}
            max={Math.max(1, ...callAnalytics.byStatus.map((r) => r.count))}
          />
        </Panel>
        <Panel title="Calls by disposition">
          <BarList
            rows={callAnalytics.byDisposition.map((r) => ({ label: r.disposition.replaceAll("_", " "), value: r.count }))}
            max={Math.max(1, ...callAnalytics.byDisposition.map((r) => r.count))}
          />
        </Panel>
        <Panel title="Calls by campaign">
          <BarList
            rows={callAnalytics.byCampaign.map((r) => ({ label: r.campaignName, value: r.count }))}
            max={Math.max(1, ...callAnalytics.byCampaign.map((r) => r.count))}
          />
        </Panel>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title="Leads by CRM status">
          <BarList
            rows={leadAnalytics.byStatus.map((r) => ({ label: r.status.replaceAll("_", " "), value: r.count }))}
            max={Math.max(1, ...leadAnalytics.byStatus.map((r) => r.count))}
          />
        </Panel>
        <Panel title="Leads by source">
          <BarList
            rows={leadAnalytics.bySource.map((r) => ({ label: r.name, value: r.count }))}
            max={Math.max(1, ...leadAnalytics.bySource.map((r) => r.count))}
          />
        </Panel>
        <Panel title="Assignment">
          <StatGrid
            items={[
              { label: "Assigned", value: String(leadAnalytics.assigned) },
              { label: "Unassigned", value: String(leadAnalytics.unassigned) },
              { label: "Conversion rate", value: pct(leadAnalytics.conversionRate) },
            ]}
          />
          <BarList
            rows={leadAnalytics.byAgent.map((r) => ({ label: r.agentName, value: r.count }))}
            max={Math.max(1, ...leadAnalytics.byAgent.map((r) => r.count))}
          />
        </Panel>
      </div>

      <Panel
        title="Follow-up analytics"
        description="Completion rate = completed in period ÷ scheduled in period × 100."
      >
        <StatGrid
          items={[
            { label: "Created", value: String(followUpAnalytics.created) },
            { label: "Completed", value: String(followUpAnalytics.completed) },
            { label: "Pending now", value: String(followUpAnalytics.pending) },
            { label: "Overdue now", value: String(followUpAnalytics.overdueNow) },
            { label: "Cancelled", value: String(followUpAnalytics.cancelled) },
            { label: "Rescheduled (actions)", value: String(followUpAnalytics.rescheduled) },
            { label: "Completion rate", value: pct(followUpAnalytics.completionRate) },
          ]}
        />
        <p className="px-5 pb-4 text-[13px] text-muted-foreground">
          Callback outcomes (dispositions on calls linked to follow-ups):{" "}
          {followUpAnalytics.callbackOutcomes.length === 0
            ? "none yet"
            : followUpAnalytics.callbackOutcomes
                .map((o) => `${o.disposition.replaceAll("_", " ")}: ${o.count}`)
                .join(" · ")}
        </p>
      </Panel>

      <Panel
        title="Campaign performance"
        description="Campaign lead status is kept separate from CRM lead status."
        action={<ExportButton href={exportHref("campaigns", preset, customFrom, customTo)} canExport={canExport} />}
      >
        {campaignAnalytics.length === 0 ? (
          <p className="px-5 py-5 text-[13px] text-muted-foreground">No campaigns in your scope.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Campaign</TableHead>
                <TableHead>Leads</TableHead>
                <TableHead>Attempts</TableHead>
                <TableHead>Calls</TableHead>
                <TableHead>Completed</TableHead>
                <TableHead>Interested</TableHead>
                <TableHead>Converted</TableHead>
                <TableHead>Conversion</TableHead>
                <TableHead>Agents</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {campaignAnalytics.map((c) => (
                <TableRow key={c.campaignId}>
                  <TableCell>
                    <Link href={`/campaigns/${c.campaignId}`} className="font-medium text-foreground hover:underline">
                      {c.campaignName}
                    </Link>
                    <span className="block text-xs text-muted-foreground">{c.campaignCode} · {c.status.toLowerCase()}</span>
                  </TableCell>
                  <TableCell>{c.leadCount}</TableCell>
                  <TableCell>{c.attempts}</TableCell>
                  <TableCell>{c.callsInitiated}</TableCell>
                  <TableCell>{c.callsCompleted}</TableCell>
                  <TableCell>{c.interested}</TableCell>
                  <TableCell>{c.convertedLeads}</TableCell>
                  <TableCell>{pct(c.conversionRate)}</TableCell>
                  <TableCell>{c.agentsParticipated}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>

      <Panel
        title="Agent performance"
        description="Agents ranked by calls initiated in the period. Averages use only calls with a recorded duration."
        action={<ExportButton href={exportHref("agents", preset, customFrom, customTo)} canExport={canExport} />}
      >
        {agentPerformance.length === 0 ? (
          <p className="px-5 py-5 text-[13px] text-muted-foreground">No agent activity in this period.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Agent</TableHead>
                <TableHead>Assigned leads</TableHead>
                <TableHead>Calls</TableHead>
                <TableHead>Completed</TableHead>
                <TableHead>Answered</TableHead>
                <TableHead>Avg duration</TableHead>
                <TableHead>Follow-ups done</TableHead>
                <TableHead>Overdue</TableHead>
                <TableHead>Interested</TableHead>
                <TableHead>Converted</TableHead>
                <TableHead>Campaigns</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {agentPerformance.map((a) => (
                <TableRow key={a.agentId}>
                  <TableCell className="font-medium text-foreground">{a.agentName}</TableCell>
                  <TableCell>{a.assignedLeads}</TableCell>
                  <TableCell>{a.callsInitiated}</TableCell>
                  <TableCell>{a.callsCompleted}</TableCell>
                  <TableCell>{a.callsAnswered}</TableCell>
                  <TableCell>{a.avgDurationSeconds === null ? "—" : `${a.avgDurationSeconds}s`}</TableCell>
                  <TableCell>{a.followUpsCompleted}</TableCell>
                  <TableCell>{a.overdueFollowUps}</TableCell>
                  <TableCell>{a.interestedDispositions}</TableCell>
                  <TableCell>{a.convertedLeads}</TableCell>
                  <TableCell>{a.activeCampaigns}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>

      <Panel
        title="Progressive dialer"
        description="Reservations and attempts are not calls. Only real call records linked to attempts count as initiated."
      >
        <StatGrid
          items={[
            { label: "Sessions started", value: String(progressive.sessionsStarted) },
            { label: "Leads reserved", value: String(progressive.leadsReserved), hint: "not calls" },
            { label: "Released / expired", value: `${progressive.leadsReleased} / ${progressive.leadsExpired}` },
            { label: "Attempts created", value: String(progressive.attemptsCreated) },
            { label: "Calls actually initiated", value: String(progressive.callsInitiated) },
            { label: "Calls completed / failed", value: `${progressive.callsCompleted} / ${progressive.callsFailed}` },
            { label: "Awaiting disposition now", value: String(progressive.awaitingDispositionNow), hint: "snapshot" },
            { label: "Retry-eligible now", value: progressive.retryEligibleNow === null ? "—" : String(progressive.retryEligibleNow), hint: "current campaign snapshot" },
          ]}
        />
      </Panel>

      <p className="text-[11px] leading-5 text-muted-foreground">
        Every metric above is calculated from persisted records in your scope. Preview-mode reservations never count
        as calls, and test calls are excluded from performance figures.
      </p>
    </div>
  );
}
