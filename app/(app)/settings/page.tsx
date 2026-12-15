import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, ExternalLink } from "lucide-react";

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
import {
  CAMPAIGN_STATUS_LABELS,
  LEAD_PRIORITY_MODE_LABELS,
} from "@/lib/campaigns/constants";
import {
  getWorkspaceSettings,
  summarizeSchedule,
} from "@/lib/services/settings/workspace-settings-service";

export const metadata: Metadata = {
  title: "Settings",
};

function statusVariant(
  value: string | null,
): "success" | "warning" | "destructive" | "outline" {
  if (value === "DISCONNECTED") return "success";
  if (value === "ERROR") return "destructive";
  if (value === "NOT_CONFIGURED") return "warning";
  return "outline";
}

function yesNo(value: boolean): string {
  return value ? "Yes" : "No";
}

function hourLabel(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00`;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-5 py-2.5">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-right text-sm font-medium">{children}</span>
    </div>
  );
}

export default async function SettingsPage() {
  const actor = await requireUser();

  if (!can(actor.role, "settings.manage")) {
    redirect("/dashboard");
  }

  const view = await getWorkspaceSettings({
    id: actor.id,
    role: actor.role,
  });

  const { telephony, gates, defaults, serverWindow, campaigns, totalCampaigns } =
    view;
  const missingList = telephony.missingVariables.length
    ? telephony.missingVariables.join(", ")
    : "None — core credentials are set.";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Workspace configuration and operational defaults. Values on this page are read-only; change them on the page named in each panel."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="Telephony — Exotel"
          description="Credential values are never shown. Only whether each server variable is set."
          action={
            <Button asChild variant="outline" size="sm">
              <Link href="/settings/telephony">
                Telephony settings
                <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            </Button>
          }
        >
          <div className="divide-y">
            <Row label="Integration status">
              <Badge variant={statusVariant(telephony.connectionStatus)}>
                {telephony.connectionStatus.replaceAll("_", " ")}
              </Badge>
            </Row>
            <Row label="Core credentials">
              {telephony.configured ? "Configured" : `Missing: ${missingList}`}
            </Row>
            <Row label="Caller ID (ExoPhone)">
              {telephony.callerIdConfigured ? "Configured" : "Not set"}
            </Row>
            <Row label="Webhook callback URL">
              {telephony.webhookUrlConfigured ? "Configured" : "Not set"}
            </Row>
            <Row label="Last health check">
              {telephony.lastHealthCheckAt
                ? `${telephony.lastHealthCheckAt.toLocaleString("en-IN", {
                    timeZone: "Asia/Kolkata",
                  })} — ${telephony.lastHealthCheckOk ? "Passed" : "Failed"}`
                : "Never run"}
            </Row>
            <Row label="Manual calling gate">
              <Badge variant={gates.manualCallingEnabled ? "warning" : "outline"}>
                {gates.manualCallingEnabled ? "Enabled" : "Off"}
              </Badge>
            </Row>
            <Row label="Progressive calling gate">
              <Badge
                variant={gates.progressiveCallingEnabled ? "warning" : "outline"}
              >
                {gates.progressiveCallingEnabled ? "Enabled" : "Off"}
              </Badge>
            </Row>
            <Row label="Account call verified">
              {yesNo(gates.accountCallVerified)}
            </Row>
          </div>
        </Panel>

        <Panel
          title="Campaign defaults"
          description="Applied when a campaign is created. Each campaign keeps its own copy and can change it."
        >
          <div className="divide-y">
            <Row label="Maximum attempts per lead">{defaults.maxAttempts}</Row>
            <Row label="Retry interval">{defaults.retryIntervalMinutes} minutes</Row>
            <Row label="Lead order">{LEAD_PRIORITY_MODE_LABELS[defaults.leadPriorityMode]}</Row>
            <Row label="Allow callbacks">{yesNo(defaults.allowCallbacks)}</Row>
            <Row label="Allow follow-ups">{yesNo(defaults.allowFollowUps)}</Row>
            <Row label="Respect Do Not Call">{yesNo(defaults.respectDoNotCall)}</Row>
            <Row label="Timezone">{defaults.timezone}</Row>
            <Row label="Default weekly schedule">
              {summarizeSchedule(view.defaultsSchedule)}
            </Row>
          </div>
        </Panel>
      </div>

      <Panel
        title="Calling window"
        description="Hour checks before a call is placed. All times are Asia/Kolkata (IST)."
      >
        <div className="divide-y border-b border-border/80">
          <Row label="Server-level window">
            {serverWindow.isActive
              ? `${hourLabel(serverWindow.startHour!)}–${hourLabel(serverWindow.endHour!)}`
              : "Not set — no hour check"}
          </Row>
          <Row label="Set by">Telephony settings (environment can override)</Row>
          <Row label="Applied to">Manual and progressive call starts</Row>
        </div>

        <div className="space-y-1 px-5 pt-4 text-[13px] leading-6 text-muted-foreground">
          <p>
            Campaign schedules are saved per campaign and shown below. The dialer
            does not read them yet — only the server-level window above blocks a
            call by hour.
          </p>
          {totalCampaigns > campaigns.length ? (
            <p>
              Showing {campaigns.length} of {totalCampaigns} campaigns, sorted by
              name.
            </p>
          ) : null}
        </div>

        {campaigns.length === 0 ? (
          <p className="px-5 py-6 text-[13px] text-muted-foreground">
            No campaigns exist yet.
          </p>
        ) : (
          <div className="mt-3 px-5 pb-5">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Campaign</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Timezone</TableHead>
                  <TableHead>Weekly window</TableHead>
                  <TableHead className="text-right">Open</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {campaigns.map((campaign) => (
                  <TableRow key={campaign.id}>
                    <TableCell>
                      <div className="font-medium text-foreground">
                        {campaign.name}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {campaign.campaignCode}
                      </div>
                    </TableCell>
                    <TableCell>
                      {CAMPAIGN_STATUS_LABELS[campaign.status]}
                    </TableCell>
                    <TableCell>{campaign.timezone}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {summarizeSchedule(campaign.days)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button asChild variant="ghost" size="icon-sm">
                        <Link
                          href={`/campaigns/${campaign.id}`}
                          aria-label={`Open ${campaign.name}`}
                        >
                          <ExternalLink aria-hidden="true" className="size-4" />
                        </Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Panel>
    </div>
  );
}
