import type { Metadata } from "next";
import Link from "next/link";
import { PhoneCall, Users } from "lucide-react";

import { AgentActivityPanel } from "@/components/dashboard/agent-activity-panel";
import {
  CallingActivityChart,
  CallingActivityLegend,
} from "@/components/dashboard/calling-activity-chart";
import { FollowUpsPanel } from "@/components/dashboard/follow-ups-panel";
import { KpiStrip } from "@/components/dashboard/kpi-card";
import { RecentCallsPanel } from "@/components/dashboard/recent-calls-panel";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { CAMPAIGN_STATUS_LABELS } from "@/lib/campaigns/constants";
import { getDashboardData } from "@/lib/services/reports/dashboard";
import { getCampaignDashboardStats } from "@/lib/services/campaigns";
import { getLeadDashboardStats } from "@/lib/services/leads/dashboard";
import { getFollowUpCounts } from "@/lib/services/followups/followups";
import type { KpiMetric } from "@/types/dashboard";

export const metadata: Metadata = {
  title: "Overview",
};

/*
 * No loading.tsx boundary on this route (FPV fix, 2026-12-14).
 * The dashboard skeleton (loading.tsx) streamed the fallback first and
 * shipped the real content in a hidden segment that needs a small inline
 * swap script to become visible. That swap never ran in the packaged
 * Chromium browser, so the page stayed on "Loading dashboard" forever
 * while the server sent complete data and logged no error. Dashboard
 * queries are fast single-digit-ms counts, so the page now renders in one
 * pass with no streaming segment. Do not re-add loading.tsx here without
 * re-testing in a real browser.
 */

export default async function DashboardPage() {
  const actor = await requireUser();
  const [stats, campaignStats, dashboard, fuCounts] = await Promise.all([
    getLeadDashboardStats(actor),
    can(actor.role, "campaigns.view") ? getCampaignDashboardStats(actor) : null,
    getDashboardData(actor),
    getFollowUpCounts(actor).catch(() => null),
  ]);
  const scopeLabel = can(actor.role, "leads.viewAll")
    ? "All teams"
    : can(actor.role, "leads.viewTeam")
      ? "Your team"
      : "Your leads";

  const metrics: KpiMetric[] = [
    {
      id: "total-leads",
      label: "Total leads",
      value: stats.total.toLocaleString("en-IN"),
      change: scopeLabel,
      changeLabel: "in your scope",
      direction: "flat",
      icon: "leads",
    },
    {
      id: "new-leads",
      label: "New leads",
      value: stats.newLeads.toLocaleString("en-IN"),
      change: "Waiting",
      changeLabel: "for first contact",
      direction: "flat",
      icon: "leads",
    },
    {
      id: "interested-leads",
      label: "Interested leads",
      value: stats.interested.toLocaleString("en-IN"),
      change: "Qualified",
      changeLabel: "pipeline stage",
      direction: "flat",
      icon: "connected",
    },
    {
      id: "follow-up-pending",
      label: "Follow-up pending",
      value: stats.followUpPending.toLocaleString("en-IN"),
      change: "Callback or follow-up",
      changeLabel: "status",
      direction: "flat",
      icon: "followups",
      tone: stats.followUpPending > 0 ? "warning" : "default",
    },
    {
      id: "calls-today",
      label: "Calls today",
      value: dashboard.callsToday.toLocaleString("en-IN"),
      change: `${dashboard.completedToday} completed`,
      changeLabel: "in your scope",
      direction: "flat",
      icon: "calls",
    },
    {
      id: "overdue-followups",
      label: "Overdue follow-ups",
      value: dashboard.overdueCount.toLocaleString("en-IN"),
      change: fuCounts ? `${fuCounts.dueToday} due today` : "See follow-ups",
      changeLabel: "needs attention",
      direction: "flat",
      icon: "followups",
      tone: dashboard.overdueCount > 0 ? "warning" : "default",
    },
  ];

  const maxStatus = Math.max(1, ...stats.byStatus.map((row) => row.count));
  const maxSource = Math.max(1, ...stats.bySource.map((row) => row.count));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sales overview"
        description={`Live totals for ${scopeLabel.toLowerCase()}. Calling figures are from persisted call records in your scope.`}
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <Link href="/reports">View reports</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/dialer">
                <PhoneCall aria-hidden="true" className="size-4" />
                Open dialer
              </Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/leads">
                <Users aria-hidden="true" className="size-4" />
                Open leads
              </Link>
            </Button>
          </>
        }
      />

      <KpiStrip metrics={metrics} />

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Leads by status" description="Live totals in your access scope">
          <ul className="divide-y divide-border/80 px-5">
            {stats.byStatus.length === 0 ? (
              <li className="py-5 text-[13px] text-muted-foreground">No leads yet.</li>
            ) : (
              stats.byStatus.map((row) => (
                <li key={row.status} className="py-2.5">
                  <div className="flex items-center justify-between gap-3 text-[13px]">
                    <span className="text-foreground">{row.label}</span>
                    <span className="text-numeric font-medium text-muted-foreground">{row.count}</span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-accent"
                      style={{ width: `${Math.max(3, (row.count / maxStatus) * 100)}%` }}
                    />
                  </div>
                </li>
              ))
            )}
          </ul>
        </Panel>

        <Panel title="Leads by source" description="Live totals in your access scope">
          <ul className="divide-y divide-border/80 px-5">
            {stats.bySource.length === 0 ? (
              <li className="py-5 text-[13px] text-muted-foreground">No leads yet.</li>
            ) : (
              stats.bySource.map((row) => (
                <li key={row.id} className="py-2.5">
                  <div className="flex items-center justify-between gap-3 text-[13px]">
                    <span className="text-foreground">{row.name}</span>
                    <span className="text-numeric font-medium text-muted-foreground">{row.count}</span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-[var(--chart-2)]"
                      style={{ width: `${Math.max(3, (row.count / maxSource) * 100)}%` }}
                    />
                  </div>
                </li>
              ))
            )}
          </ul>
        </Panel>
      </div>

      {campaignStats ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel title="Campaigns" description="Live campaign totals in your access scope">
            <ul className="divide-y divide-border/80 px-5">
              <li className="flex items-center justify-between py-2.5 text-[13px]">
                <span>Active campaigns</span>
                <span className="text-numeric font-medium text-muted-foreground">{campaignStats.active}</span>
              </li>
              <li className="flex items-center justify-between py-2.5 text-[13px]">
                <span>Scheduled campaigns</span>
                <span className="text-numeric font-medium text-muted-foreground">{campaignStats.scheduled}</span>
              </li>
              <li className="flex items-center justify-between py-2.5 text-[13px]">
                <span>Total campaign leads</span>
                <span className="text-numeric font-medium text-muted-foreground">{campaignStats.totalCampaignLeads}</span>
              </li>
            </ul>
          </Panel>
          <Panel title="Campaigns by status" description="Live totals in your access scope">
            {campaignStats.byStatus.length === 0 ? (
              <p className="px-5 py-5 text-[13px] text-muted-foreground">No campaigns yet.</p>
            ) : (
              <ul className="divide-y divide-border/80 px-5">
                {campaignStats.byStatus.map((row) => (
                  <li key={row.status} className="flex items-center justify-between py-2.5 text-[13px]">
                    <span>{CAMPAIGN_STATUS_LABELS[row.status]}</span>
                    <span className="text-numeric font-medium text-muted-foreground">{row.count}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-3">
        <Panel
          title="Calling activity"
          description="Persisted calls per day, last 14 days (Asia/Kolkata)"
          className="flex flex-col xl:col-span-2"
          bodyClassName="flex-1"
          action={<CallingActivityLegend />}
        >
          <CallingActivityChart data={dashboard.callingActivity} />
        </Panel>
        <FollowUpsPanel followUps={dashboard.followUps} overdueCount={dashboard.overdueCount} />
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <RecentCallsPanel
          calls={dashboard.recentCalls}
          className="flex flex-col xl:col-span-2"
        />
        <AgentActivityPanel agents={dashboard.agentActivity} totalCallsToday={dashboard.callsToday} />
      </div>

      {dashboard.recentDispositions.length > 0 ? (
        <Panel title="Recent dispositions" description="Latest agent-submitted call outcomes in your scope">
          <ul className="divide-y divide-border/80 px-5">
            {dashboard.recentDispositions.map((d) => (
              <li key={d.callId} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
                <Link href={`/call-history/${d.callId}`} className="font-medium text-foreground hover:underline">
                  {d.leadName ?? "Call"}
                </Link>
                <span className="text-muted-foreground">{d.dispositionLabel}</span>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      <p className="text-[11px] leading-5 text-muted-foreground">
        All figures on this page come from persisted PostgreSQL records in your access scope. Test calls are excluded from calling counts.
      </p>
    </div>
  );
}
