import type { Prisma } from "@/lib/generated/prisma/client";

import type { Actor } from "@/lib/auth/authorization";
import { requirePermission } from "@/lib/auth/authorization";
import { recordAudit } from "@/lib/auth/audit";
import { db } from "@/lib/db";
import { MAX_EXPORT_ROWS, toCsv, type CsvCell } from "@/lib/reports/csv";
import type { DateRange } from "@/lib/reports/date-range";
import { leadAccessWhere } from "@/lib/services/leads/access";
import {
  deriveFollowUpStatus,
  listFollowUps,
} from "@/lib/services/followups/followups";
import { listCallHistoryPage } from "@/lib/services/calls/call-history";
import { getReportScopes } from "./scope";
import {
  getAgentPerformance,
  getCampaignAnalytics,
} from "./reports-service";

/**
 * CSV export queries. Every export re-runs the same scoped service query
 * as the on-screen report (role scope enforced server-side), capped at
 * MAX_EXPORT_ROWS server-side — never filtered in the browser.
 */

export type ExportType = "calls" | "followups" | "leads" | "campaigns" | "agents";

interface ExportResult {
  fileName: string;
  csv: string;
  rowCount: number;
  truncated: boolean;
}

function assertExport(actor: Actor): void {
  requirePermission(actor, "reports.export");
}

function stamp(range: DateRange): string {
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  return `${fmt(range.from)}_to_${fmt(range.to)}`;
}

export async function exportCallsCsv(
  actor: Actor,
  range: DateRange,
): Promise<ExportResult> {
  assertExport(actor);
  const from = range.from.toISOString().slice(0, 10);
  const to = new Date(range.to.getTime() - 1).toISOString().slice(0, 10);
  // listCallHistoryPage clamps pageSize (100) for the UI; page through it
  // until MAX_EXPORT_ROWS is reached so the export is not silently short.
  const items: Awaited<ReturnType<typeof listCallHistoryPage>>["items"] = [];
  let total = 0;
  for (let page = 1; page <= MAX_EXPORT_ROWS / 100; page += 1) {
    const chunk = await listCallHistoryPage(actor, {
      from,
      to,
      page,
      pageSize: 100,
    });
    total = chunk.total;
    items.push(...chunk.items);
    if (items.length >= MAX_EXPORT_ROWS || chunk.items.length < 100) break;
  }
  const rows: CsvCell[][] = items.map((item) => [
    item.id,
    item.startedAt ?? item.createdAt,
    item.agentName ?? "",
    item.leadName ?? item.manualNumber ?? "",
    item.phone ?? "",
    item.campaignName ?? "",
    item.direction,
    item.statusLabel,
    item.dispositionLabel ?? "",
    item.durationSeconds ?? "",
    item.answeredAt ?? "",
    item.endedAt ?? "",
    item.providerCallId ?? "",
  ]);
  return {
    fileName: `arthovista-calls-${stamp(range)}.csv`,
    csv: toCsv(
      [
        "Call ID",
        "Date",
        "Agent",
        "Lead",
        "Phone",
        "Campaign",
        "Direction",
        "Status",
        "Disposition",
        "Duration (sec)",
        "Answered At",
        "Ended At",
        "Provider Ref",
      ],
      rows,
    ),
    rowCount: rows.length,
    truncated: total > MAX_EXPORT_ROWS,
  };
}

export async function exportFollowUpsCsv(
  actor: Actor,
  range: DateRange,
): Promise<ExportResult> {
  assertExport(actor);
  // listFollowUps clamps pageSize (100) for the UI; page through it until
  // MAX_EXPORT_ROWS matching rows are collected. Range filter is applied
  // server-side per page so the cap counts in-range rows only.
  const items: Awaited<ReturnType<typeof listFollowUps>>["items"] = [];
  let total = 0;
  for (let page = 1; items.length < MAX_EXPORT_ROWS; page += 1) {
    const chunk = await listFollowUps(actor, { page, pageSize: 100 });
    total = chunk.total;
    items.push(
      ...chunk.items.filter(
        (item) => item.scheduledAt >= range.from && item.scheduledAt < range.to,
      ),
    );
    if (chunk.items.length < 100) break;
  }
  const inRange = items.slice(0, MAX_EXPORT_ROWS);
  void total;
  const rows: CsvCell[][] = inRange.map((item) => [
    item.id,
    item.leadName,
    item.phone,
    item.agentName ?? "",
    item.teamName ?? "",
    item.campaignName ?? "",
    item.type.replaceAll("_", " "),
    item.derivedStatus,
    item.scheduledAt,
    item.priority,
    item.notes ?? "",
    item.completedAt ?? "",
  ]);
  return {
    fileName: `arthovista-followups-${stamp(range)}.csv`,
    csv: toCsv(
      [
        "Follow-up ID",
        "Lead",
        "Phone",
        "Agent",
        "Team",
        "Campaign",
        "Type",
        "Status",
        "Scheduled",
        "Priority",
        "Notes",
        "Completed At",
      ],
      rows,
    ),
    rowCount: rows.length,
    truncated: total > MAX_EXPORT_ROWS || inRange.length >= MAX_EXPORT_ROWS,
  };
}

export async function exportLeadsCsv(
  actor: Actor,
  range: DateRange,
): Promise<ExportResult> {
  assertExport(actor);
  const scopes = await getReportScopes(actor);
  const where: Prisma.LeadWhereInput = {
    AND: [
      scopes.lead,
      { deletedAt: null, createdAt: { gte: range.from, lt: range.to } },
    ],
  };
  const rowsDb = await db.lead.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: MAX_EXPORT_ROWS,
    include: {
      source: { select: { name: true } },
      assignedTo: { select: { name: true } },
      assignedTeam: { select: { name: true } },
    },
  });
  const total = await db.lead.count({ where });
  const rows: CsvCell[][] = rowsDb.map((lead) => [
    lead.leadNumber,
    lead.fullName,
    lead.phone,
    lead.status,
    lead.priority,
    lead.source.name,
    lead.assignedTo?.name ?? "",
    lead.assignedTeam?.name ?? "",
    lead.createdAt,
    lead.status === "CONVERTED" ? "Yes" : "No",
  ]);
  return {
    fileName: `arthovista-leads-${stamp(range)}.csv`,
    csv: toCsv(
      [
        "Lead Number",
        "Name",
        "Phone",
        "Status",
        "Priority",
        "Source",
        "Assigned To",
        "Team",
        "Created",
        "Converted",
      ],
      rows,
    ),
    rowCount: rows.length,
    truncated: total > MAX_EXPORT_ROWS,
  };
}

export async function exportCampaignsCsv(
  actor: Actor,
  range: DateRange,
): Promise<ExportResult> {
  assertExport(actor);
  const all = await getCampaignAnalytics(actor, range);
  const rows: CsvCell[][] = all.map((c) => [
    c.campaignName,
    c.campaignCode,
    c.status,
    c.leadCount,
    c.callsInitiated,
    c.callsCompleted,
    c.interested,
    c.convertedLeads,
    c.conversionRate ?? "",
    c.followUps,
  ]);
  return {
    fileName: `arthovista-campaigns-${stamp(range)}.csv`,
    csv: toCsv(
      [
        "Campaign",
        "Code",
        "Status",
        "Leads",
        "Calls Initiated",
        "Calls Completed",
        "Interested",
        "Converted",
        "Conversion Rate %",
        "Follow-ups",
      ],
      rows,
    ),
    rowCount: rows.length,
    truncated: false,
  };
}

export async function exportAgentsCsv(
  actor: Actor,
  range: DateRange,
): Promise<ExportResult> {
  assertExport(actor);
  const all = await getAgentPerformance(actor, range);
  const rows: CsvCell[][] = all.map((a) => [
    a.agentName,
    a.assignedLeads,
    a.callsInitiated,
    a.callsCompleted,
    a.callsAnswered,
    a.avgDurationSeconds ?? "",
    a.followUpsCompleted,
    a.overdueFollowUps,
    a.interestedDispositions,
    a.convertedLeads,
  ]);
  return {
    fileName: `arthovista-agents-${stamp(range)}.csv`,
    csv: toCsv(
      [
        "Agent",
        "Assigned Leads",
        "Calls Initiated",
        "Calls Completed",
        "Answered",
        "Avg Duration (sec)",
        "Follow-ups Completed",
        "Overdue Follow-ups",
        "Interested",
        "Converted Leads",
      ],
      rows,
    ),
    rowCount: rows.length,
    truncated: false,
  };
}

export async function exportReportCsv(
  actor: Actor,
  type: string,
  range: DateRange,
  followUpNow?: Date,
  ipAddress?: string | null,
): Promise<ExportResult> {
  void followUpNow;
  void deriveFollowUpStatus;
  void leadAccessWhere;
  let result: ExportResult;
  switch (type) {
    case "calls":
      result = await exportCallsCsv(actor, range);
      break;
    case "followups":
      result = await exportFollowUpsCsv(actor, range);
      break;
    case "leads":
      result = await exportLeadsCsv(actor, range);
      break;
    case "campaigns":
      result = await exportCampaignsCsv(actor, range);
      break;
    case "agents":
      result = await exportAgentsCsv(actor, range);
      break;
    default:
      throw new Error(`Unknown export type: ${type}`);
  }
  // Stage 9: every successful export is audited (counts only, no row data).
  await recordAudit({
    actorId: actor.id,
    action: "REPORT_EXPORTED",
    entityType: "report_export",
    entityId: type,
    metadata: { rowCount: result.rowCount, truncated: result.truncated },
    ipAddress: ipAddress ?? null,
  });
  return result;
}
