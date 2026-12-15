import { computeRate, type DateRange } from "@/lib/reports/date-range";
import { db } from "@/lib/db";
import type { Actor } from "@/lib/auth/authorization";
import { campaignAccessWhere } from "@/lib/services/campaigns/access";
import { getProgressiveMonitoring } from "@/lib/services/progressive/progressive-engine";
import { getReportScopes, callScopeSql, leadScopeSql } from "./scope";

/**
 * Stage 8 reporting aggregations (no data fabrication).
 *
 * Rules (see docs/REPORTING_METRIC_DEFINITIONS.md):
 * - test calls (`isTestCall`) excluded from performance metrics;
 * - soft-deleted leads excluded;
 * - a reservation is never a call; preview activity never counts as calls;
 * - answered = `answeredAt IS NOT NULL`; answer rate is null ("—") when the
 *   denominator is empty or no call has reliable answer data;
 * - conversion = CRM `LeadStatus.CONVERTED` (existing rule, not invented);
 * - all day buckets are Asia/Kolkata calendar days.
 */

interface DayRow {
  day: Date;
  count: number;
}

async function callsByDay(
  actor: Actor,
  range: DateRange,
): Promise<Array<{ date: string; count: number }>> {
  const scope = await callScopeSql(actor);
  const offset = scope.params.length;
  const rows = await db.$queryRawUnsafe<DayRow[]>(
    `SELECT (("createdAt" AT TIME ZONE 'Asia/Kolkata')::date) AS day, COUNT(*)::int AS count
     FROM "TelephonyCall"
     WHERE ${scope.clause} AND "isTestCall" = false
       AND "createdAt" >= $${offset + 1} AND "createdAt" < $${offset + 2}
     GROUP BY 1 ORDER BY 1`,
    ...scope.params,
    range.from,
    range.to,
  );
  return rows.map((r) => ({ date: toDayString(r.day), count: Number(r.count) }));
}

async function leadsByDay(
  actor: Actor,
  range: DateRange,
): Promise<Array<{ date: string; count: number }>> {
  const scope = await leadScopeSql(actor);
  const offset = scope.params.length;
  const rows = await db.$queryRawUnsafe<DayRow[]>(
    `SELECT (("createdAt" AT TIME ZONE 'Asia/Kolkata')::date) AS day, COUNT(*)::int AS count
     FROM "Lead"
     WHERE ${scope.clause} AND "deletedAt" IS NULL
       AND "createdAt" >= $${offset + 1} AND "createdAt" < $${offset + 2}
     GROUP BY 1 ORDER BY 1`,
    ...scope.params,
    range.from,
    range.to,
  );
  return rows.map((r) => ({ date: toDayString(r.day), count: Number(r.count) }));
}

function toDayString(day: Date): string {
  const d = new Date(day);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export interface OverviewReport {
  leadsCreated: number;
  leadsAssigned: number;
  callsInitiated: number;
  callsCompleted: number;
  callsFailed: number;
  callsConnected: number;
  followUpsDue: number;
  followUpsCompleted: number;
  overdueFollowUpsNow: number;
  activeCampaigns: number;
  leadsConverted: number;
  conversionRate: number | null;
}

export async function getOverviewReport(
  actor: Actor,
  range: DateRange,
): Promise<OverviewReport> {
  const scopes = await getReportScopes(actor);
  const now = new Date();
  const leadInRange = {
    AND: [scopes.lead, { deletedAt: null, createdAt: { gte: range.from, lt: range.to } }],
  } ;
  const callWhere = {
    AND: [scopes.call, { isTestCall: false, createdAt: { gte: range.from, lt: range.to } }],
  } ;

  const [
    leadsCreated,
    leadsAssigned,
    leadsConverted,
    callsInitiated,
    callsCompleted,
    callsFailed,
    callsConnected,
    followUpsDue,
    followUpsCompleted,
    overdueFollowUpsNow,
    activeCampaigns,
  ] = await Promise.all([
    db.lead.count({ where: leadInRange }),
    db.lead.count({ where: { AND: [leadInRange, { assignedToId: { not: null } }] } }),
    db.lead.count({ where: { AND: [leadInRange, { status: "CONVERTED" }] } }),
    db.telephonyCall.count({ where: callWhere }),
    db.telephonyCall.count({ where: { AND: [callWhere, { status: "COMPLETED" }] } }),
    db.telephonyCall.count({ where: { AND: [callWhere, { status: "FAILED" }] } }),
    db.telephonyCall.count({ where: { AND: [callWhere, { answeredAt: { not: null } }] } }),
    db.followUp.count({
      where: {
        AND: [scopes.followUp, { scheduledAt: { gte: range.from, lt: range.to } }],
      },
    }),
    db.followUp.count({
      where: {
        AND: [
          scopes.followUp,
          { status: "COMPLETED", completedAt: { gte: range.from, lt: range.to } },
        ],
      },
    }),
    db.followUp.count({
      where: { AND: [scopes.followUp, { status: "PENDING", scheduledAt: { lt: now } }] },
    }),
    db.campaign.count({ where: { AND: [scopes.campaign, { status: "ACTIVE", archivedAt: null }] } }),
  ]);

  return {
    leadsCreated,
    leadsAssigned,
    callsInitiated,
    callsCompleted,
    callsFailed,
    callsConnected,
    followUpsDue,
    followUpsCompleted,
    overdueFollowUpsNow,
    activeCampaigns,
    leadsConverted,
    conversionRate: computeRate(leadsConverted, leadsCreated),
  };
}

export interface CallAnalytics {
  byDay: Array<{ date: string; count: number }>;
  byStatus: Array<{ status: string; count: number }>;
  byDisposition: Array<{ disposition: string; count: number }>;
  byCampaign: Array<{ campaignId: string | null; campaignName: string; count: number }>;
  byAgent: Array<{ agentId: string | null; agentName: string; count: number }>;
  avgDurationSeconds: number | null;
  answeredCalls: number;
  eligibleAttempts: number;
  answerRate: number | null;
}

export async function getCallAnalytics(
  actor: Actor,
  range: DateRange,
): Promise<CallAnalytics> {
  const scopes = await getReportScopes(actor);
  const where = {
    AND: [scopes.call, { isTestCall: false, createdAt: { gte: range.from, lt: range.to } }],
  } ;

  const [byDay, statusGroups, dispositionGroups, avg, answeredCalls, eligibleAttempts] =
    await Promise.all([
      callsByDay(actor, range),
      db.telephonyCall.groupBy({
        by: ["status"],
        where,
        _count: { _all: true },
      }),
      db.telephonyCall.groupBy({
        by: ["disposition"],
        where: { AND: [where, { disposition: { not: null } }] },
        _count: { _all: true },
      }),
      db.telephonyCall.aggregate({
        where: { AND: [where, { durationSeconds: { not: null } }] },
        _avg: { durationSeconds: true },
      }),
      db.telephonyCall.count({ where: { AND: [where, { answeredAt: { not: null } }] } }),
      db.telephonyCall.count({
        where: {
          AND: [
            where,
            {
              status: { in: ["ANSWERED", "COMPLETED", "BUSY", "NO_ANSWER"] },
              startedAt: { not: null },
            },
          ],
        },
      }),
    ]);

  // Per-campaign / per-agent counts via groupBy on the ids, names resolved in one query.
  const [campaignGroups, agentGroups] = await Promise.all([
    db.telephonyCall.groupBy({
      by: ["campaignId"],
      where,
      _count: { _all: true },
    }),
    db.telephonyCall.groupBy({ by: ["agentId"], where, _count: { _all: true } }),
  ]);
  const campaignIds = campaignGroups
    .map((g) => g.campaignId)
    .filter((v): v is string => Boolean(v));
  const agentIds = agentGroups
    .map((g) => g.agentId)
    .filter((v): v is string => Boolean(v));
  const [campaigns, agents] = await Promise.all([
    campaignIds.length
      ? db.campaign.findMany({
          where: { id: { in: campaignIds } },
          select: { id: true, name: true },
        })
      : Promise.resolve([] as Array<{ id: string; name: string }>),
    agentIds.length
      ? db.user.findMany({
          where: { id: { in: agentIds } },
          select: { id: true, name: true },
        })
      : Promise.resolve([] as Array<{ id: string; name: string }>),
  ]);
  const campaignNames = new Map(campaigns.map((c) => [c.id, c.name]));
  const agentNames = new Map(agents.map((a) => [a.id, a.name]));

  return {
    byDay,
    byStatus: statusGroups.map((g) => ({ status: g.status, count: g._count._all })),
    byDisposition: dispositionGroups
      .filter((g) => g.disposition !== null)
      .map((g) => ({ disposition: g.disposition as string, count: g._count._all })),
    byCampaign: campaignGroups.map((g) => ({
      campaignId: g.campaignId,
      campaignName: g.campaignId
        ? (campaignNames.get(g.campaignId) ?? "Unknown campaign")
        : "No campaign (manual dial)",
      count: g._count._all,
    })),
    byAgent: agentGroups.map((g) => ({
      agentId: g.agentId,
      agentName: g.agentId ? (agentNames.get(g.agentId) ?? "Unknown agent") : "No agent",
      count: g._count._all,
    })),
    avgDurationSeconds:
      avg._avg.durationSeconds === null ? null : Math.round(avg._avg.durationSeconds),
    answeredCalls,
    eligibleAttempts,
    // Answer rate is only meaningful when answered calls are distinguishable.
    answerRate: answeredCalls > 0 ? computeRate(answeredCalls, eligibleAttempts) : null,
  };
}

export interface LeadAnalytics {
  createdByDay: Array<{ date: string; count: number }>;
  bySource: Array<{ sourceId: string; name: string; count: number }>;
  byStatus: Array<{ status: string; count: number }>;
  byCampaign: Array<{ campaignId: string; campaignName: string; count: number }>;
  assigned: number;
  unassigned: number;
  byAgent: Array<{ agentId: string; agentName: string; count: number }>;
  conversionRate: number | null;
}

export async function getLeadAnalytics(
  actor: Actor,
  range: DateRange,
): Promise<LeadAnalytics> {
  const scopes = await getReportScopes(actor);
  const where = {
    AND: [scopes.lead, { deletedAt: null, createdAt: { gte: range.from, lt: range.to } }],
  } ;
  const campaignScope = await campaignAccessWhere(actor);

  const [createdByDay, statusGroups, sourceGroups, sources, assigned, campaignLeadGroups, converted, created] =
    await Promise.all([
      leadsByDay(actor, range),
      db.lead.groupBy({ by: ["status"], where, _count: { _all: true } }),
      db.lead.groupBy({ by: ["sourceId"], where, _count: { _all: true } }),
      db.leadSource.findMany({ select: { id: true, name: true } }),
      db.lead.count({ where: { AND: [where, { assignedToId: { not: null } }] } }),
      db.campaignLead.groupBy({
        by: ["campaignId"],
        where: { isActive: true, campaign: campaignScope },
        _count: { _all: true },
      }),
      db.lead.count({ where: { AND: [where, { status: "CONVERTED" }] } }),
      db.lead.count({ where }),
    ]);

  const sourceNames = new Map(sources.map((s) => [s.id, s.name]));
  const campaignIds = campaignLeadGroups.map((g) => g.campaignId);
  const campaigns = campaignIds.length
    ? await db.campaign.findMany({
        where: { id: { in: campaignIds } },
        select: { id: true, name: true },
      })
    : [];
  const campaignNames = new Map(campaigns.map((c) => [c.id, c.name]));

  // Assignment distribution: leads created in period still assigned per agent.
  const agentGroups = await db.lead.groupBy({
    by: ["assignedToId"],
    where: { AND: [where, { assignedToId: { not: null } }] },
    _count: { _all: true },
  });
  const agentIds = agentGroups
    .map((g) => g.assignedToId)
    .filter((v): v is string => Boolean(v));
  const agents = agentIds.length
    ? await db.user.findMany({ where: { id: { in: agentIds } }, select: { id: true, name: true } })
    : [];
  const agentNames = new Map(agents.map((a) => [a.id, a.name]));

  return {
    createdByDay,
    bySource: sourceGroups.map((g) => ({
      sourceId: g.sourceId,
      name: sourceNames.get(g.sourceId) ?? "Unknown source",
      count: g._count._all,
    })),
    byStatus: statusGroups.map((g) => ({ status: g.status, count: g._count._all })),
    byCampaign: campaignLeadGroups.map((g) => ({
      campaignId: g.campaignId,
      campaignName: campaignNames.get(g.campaignId) ?? "Unknown campaign",
      count: g._count._all,
    })),
    assigned,
    unassigned: Math.max(0, created - assigned),
    byAgent: agentGroups
      .filter((g) => g.assignedToId !== null)
      .map((g) => ({
        agentId: g.assignedToId as string,
        agentName: agentNames.get(g.assignedToId as string) ?? "Unknown agent",
        count: g._count._all,
      })),
    conversionRate: computeRate(converted, created),
  };
}

export interface FollowUpAnalytics {
  created: number;
  completed: number;
  pending: number;
  overdueNow: number;
  cancelled: number;
  rescheduled: number;
  completionRate: number | null;
  callbackOutcomes: Array<{ disposition: string; count: number }>;
}

export async function getFollowUpAnalytics(
  actor: Actor,
  range: DateRange,
): Promise<FollowUpAnalytics> {
  const scopes = await getReportScopes(actor);
  const now = new Date();
  const [created, completed, pending, overdueNow, rescheduled, callbackGroups] =
    await Promise.all([
      db.followUp.count({
        where: { AND: [scopes.followUp, { createdAt: { gte: range.from, lt: range.to } }] },
      }),
      db.followUp.count({
        where: {
          AND: [
            scopes.followUp,
            { status: "COMPLETED", completedAt: { gte: range.from, lt: range.to } },
          ],
        },
      }),
      db.followUp.count({
        where: { AND: [scopes.followUp, { status: "PENDING", scheduledAt: { gte: now } }] },
      }),
      db.followUp.count({
        where: { AND: [scopes.followUp, { status: "PENDING", scheduledAt: { lt: now } }] },
      }),
      db.followUpHistory.count({
        where: {
          action: "RESCHEDULED",
          createdAt: { gte: range.from, lt: range.to },
          followUp: scopes.followUp,
        },
      }),
      db.telephonyCall.groupBy({
        by: ["disposition"],
        where: {
          AND: [
            scopes.call,
            { isTestCall: false, disposition: { not: null }, followUps: { some: {} } },
          ],
        },
        _count: { _all: true },
      }),
    ]);

  const scheduledInPeriod = await db.followUp.count({
    where: {
      AND: [scopes.followUp, { scheduledAt: { gte: range.from, lt: range.to } }],
    },
  });

  return {
    created,
    completed,
    pending,
    overdueNow,
    cancelled: await db.followUp.count({
      where: {
        AND: [
          scopes.followUp,
          { status: "CANCELLED", cancelledAt: { gte: range.from, lt: range.to } },
        ],
      },
    }),
    rescheduled,
    completionRate: computeRate(completed, scheduledInPeriod),
    callbackOutcomes: callbackGroups
      .filter((g) => g.disposition !== null)
      .map((g) => ({ disposition: g.disposition as string, count: g._count._all })),
  };
}

export interface CampaignAnalyticsRow {
  campaignId: string;
  campaignName: string;
  campaignCode: string;
  status: string;
  leadCount: number;
  queued: number;
  inProgress: number;
  completed: number;
  skipped: number;
  excluded: number;
  attempts: number;
  callsInitiated: number;
  callsCompleted: number;
  interested: number;
  followUps: number;
  convertedLeads: number;
  conversionRate: number | null;
  agentsParticipated: number;
}

export async function getCampaignAnalytics(
  actor: Actor,
  range: DateRange,
): Promise<CampaignAnalyticsRow[]> {
  const scopes = await getReportScopes(actor);
  const campaigns = await db.campaign.findMany({
    where: scopes.campaign,
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, campaignCode: true, status: true },
  });
  if (campaigns.length === 0) return [];

  const ids = campaigns.map((c) => c.id);
  const [leadStatusGroups, attemptGroups, callGroups, interestedGroups, followUpGroups, convertedGroups] =
    await Promise.all([
      db.campaignLead.groupBy({
        by: ["campaignId", "status"],
        where: { campaignId: { in: ids }, isActive: true },
        _count: { _all: true },
      }),
      db.progressiveAttempt.groupBy({
        by: ["campaignId"],
        where: {
          campaignId: { in: ids },
          attemptedAt: { gte: range.from, lt: range.to },
        },
        _count: { _all: true },
      }),
      db.telephonyCall.groupBy({
        by: ["campaignId", "status"],
        where: {
          AND: [
            scopes.call,
            {
              isTestCall: false,
              campaignId: { in: ids },
              createdAt: { gte: range.from, lt: range.to },
            },
          ],
        },
        _count: { _all: true },
      }),
      db.telephonyCall.groupBy({
        by: ["campaignId"],
        where: {
          AND: [
            scopes.call,
            {
              isTestCall: false,
              campaignId: { in: ids },
              disposition: "INTERESTED",
              createdAt: { gte: range.from, lt: range.to },
            },
          ],
        },
        _count: { _all: true },
      }),
      db.followUp.groupBy({
        by: ["campaignId"],
        where: { AND: [scopes.followUp, { campaignId: { in: ids } }] },
        _count: { _all: true },
      }),
      db.campaignLead.groupBy({
        by: ["campaignId"],
        where: {
          campaignId: { in: ids },
          isActive: true,
          lead: { status: "CONVERTED", deletedAt: null },
        },
        _count: { _all: true },
      }),
    ]);

  const agentRows = await db.telephonyCall.findMany({
    where: {
      AND: [
        scopes.call,
        {
          isTestCall: false,
          campaignId: { in: ids },
          agentId: { not: null },
          createdAt: { gte: range.from, lt: range.to },
        },
      ],
    },
    select: { campaignId: true, agentId: true },
    distinct: ["campaignId", "agentId"],
  });

  const byCampaign = new Map<string, CampaignAnalyticsRow>();
  for (const c of campaigns) {
    byCampaign.set(c.id, {
      campaignId: c.id,
      campaignName: c.name,
      campaignCode: c.campaignCode,
      status: c.status,
      leadCount: 0,
      queued: 0,
      inProgress: 0,
      completed: 0,
      skipped: 0,
      excluded: 0,
      attempts: 0,
      callsInitiated: 0,
      callsCompleted: 0,
      interested: 0,
      followUps: 0,
      convertedLeads: 0,
      conversionRate: null,
      agentsParticipated: 0,
    });
  }
  for (const g of leadStatusGroups) {
    const row = byCampaign.get(g.campaignId);
    if (!row) continue;
    row.leadCount += g._count._all;
    if (g.status === "QUEUED") row.queued += g._count._all;
    else if (g.status === "IN_PROGRESS") row.inProgress += g._count._all;
    else if (g.status === "COMPLETED") row.completed += g._count._all;
    else if (g.status === "SKIPPED") row.skipped += g._count._all;
    else if (g.status === "EXCLUDED") row.excluded += g._count._all;
  }
  for (const g of attemptGroups) {
    const row = byCampaign.get(g.campaignId);
    if (row) row.attempts += g._count._all;
  }
  for (const g of callGroups) {
    if (!g.campaignId) continue;
    const row = byCampaign.get(g.campaignId);
    if (!row) continue;
    row.callsInitiated += g._count._all;
    if (g.status === "COMPLETED") row.callsCompleted += g._count._all;
  }
  for (const g of interestedGroups) {
    if (!g.campaignId) continue;
    const row = byCampaign.get(g.campaignId);
    if (row) row.interested += g._count._all;
  }
  for (const g of followUpGroups) {
    if (!g.campaignId) continue;
    const row = byCampaign.get(g.campaignId);
    if (row) row.followUps += g._count._all;
  }
  for (const g of convertedGroups) {
    const row = byCampaign.get(g.campaignId);
    if (row) row.convertedLeads += g._count._all;
  }
  const agentSets = new Map<string, Set<string>>();
  for (const r of agentRows) {
    if (!r.campaignId || !r.agentId) continue;
    if (!agentSets.has(r.campaignId)) agentSets.set(r.campaignId, new Set());
    agentSets.get(r.campaignId)?.add(r.agentId);
  }
  for (const row of byCampaign.values()) {
    row.agentsParticipated = agentSets.get(row.campaignId)?.size ?? 0;
    row.conversionRate = computeRate(row.convertedLeads, row.leadCount);
  }
  return [...byCampaign.values()];
}

export interface AgentPerformanceRow {
  agentId: string;
  agentName: string;
  assignedLeads: number;
  callsInitiated: number;
  callsCompleted: number;
  callsAnswered: number;
  avgDurationSeconds: number | null;
  followUpsCompleted: number;
  overdueFollowUps: number;
  interestedDispositions: number;
  convertedLeads: number;
  activeCampaigns: number;
}

export async function getAgentPerformance(
  actor: Actor,
  range: DateRange,
): Promise<AgentPerformanceRow[]> {
  const scopes = await getReportScopes(actor);
  const now = new Date();

  // Candidate agents: scoped users who are agents in range (callers/assignees).
  const [callAgentGroups, leadAgentGroups] = await Promise.all([
    db.telephonyCall.groupBy({
      by: ["agentId"],
      where: {
        AND: [
          scopes.call,
          { isTestCall: false, agentId: { not: null }, createdAt: { gte: range.from, lt: range.to } },
        ],
      },
      _count: { _all: true },
    }),
    db.lead.groupBy({
      by: ["assignedToId"],
      where: { AND: [scopes.lead, { deletedAt: null, assignedToId: { not: null } }] },
      _count: { _all: true },
    }),
  ]);
  const ids = [
    ...new Set([
      ...callAgentGroups.map((g) => g.agentId).filter(Boolean),
      ...leadAgentGroups.map((g) => g.assignedToId).filter(Boolean),
    ]),
  ] as string[];
  if (ids.length === 0) return [];

  const users = await db.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true },
  });
  const names = new Map(users.map((u) => [u.id, u.name]));

  const [completedGroups, answeredGroups, interestedGroups, durationGroups, fuDone, fuOverdue, activeCampaignGroups] =
    await Promise.all([
      db.telephonyCall.groupBy({
        by: ["agentId"],
        where: {
          AND: [
            scopes.call,
            { isTestCall: false, agentId: { in: ids }, status: "COMPLETED", createdAt: { gte: range.from, lt: range.to } },
          ],
        },
        _count: { _all: true },
      }),
      db.telephonyCall.groupBy({
        by: ["agentId"],
        where: {
          AND: [
            scopes.call,
            { isTestCall: false, agentId: { in: ids }, answeredAt: { not: null }, createdAt: { gte: range.from, lt: range.to } },
          ],
        },
        _count: { _all: true },
      }),
      db.telephonyCall.groupBy({
        by: ["agentId"],
        where: {
          AND: [
            scopes.call,
            { isTestCall: false, agentId: { in: ids }, disposition: "INTERESTED", createdAt: { gte: range.from, lt: range.to } },
          ],
        },
        _count: { _all: true },
      }),
      db.telephonyCall.groupBy({
        by: ["agentId"],
        where: {
          AND: [
            scopes.call,
            { isTestCall: false, agentId: { in: ids }, durationSeconds: { not: null }, createdAt: { gte: range.from, lt: range.to } },
          ],
        },
        _avg: { durationSeconds: true },
      }),
      db.followUp.groupBy({
        by: ["agentId"],
        where: {
          AND: [
            scopes.followUp,
            { agentId: { in: ids }, status: "COMPLETED", completedAt: { gte: range.from, lt: range.to } },
          ],
        },
        _count: { _all: true },
      }),
      db.followUp.groupBy({
        by: ["agentId"],
        where: {
          AND: [
            scopes.followUp,
            { agentId: { in: ids }, status: "PENDING", scheduledAt: { lt: now } },
          ],
        },
        _count: { _all: true },
      }),
      db.campaignAgent.groupBy({
        by: ["agentId"],
        where: { agentId: { in: ids }, isActive: true },
        _count: { _all: true },
      }),
    ]);

  const countOf = (
    groups: Array<Record<string, unknown>>,
    key: string,
    id: string,
  ): number =>
    (groups.find((g) => g[key] === id)?.['_count'] as { _all: number } | undefined)?._all ?? 0;

  const assignedMap = new Map(leadAgentGroups.map((g) => [g.assignedToId, g._count._all]));
  const convertedRows = await db.lead.groupBy({
    by: ["assignedToId"],
    where: {
      AND: [scopes.lead, { deletedAt: null, status: "CONVERTED", assignedToId: { in: ids } }],
    },
    _count: { _all: true },
  });

  return ids
    .map((id) => ({
      agentId: id,
      agentName: names.get(id) ?? "Unknown agent",
      assignedLeads: assignedMap.get(id) ?? 0,
      callsInitiated: countOf(callAgentGroups, 'agentId', id),
      callsCompleted: countOf(completedGroups, 'agentId', id),
      callsAnswered: countOf(answeredGroups, 'agentId', id),
      avgDurationSeconds: (() => {
        const g = durationGroups.find((x) => x.agentId === id);
        return g && g._avg.durationSeconds !== null
          ? Math.round(g._avg.durationSeconds)
          : null;
      })(),
      followUpsCompleted: countOf(fuDone, 'agentId', id),
      overdueFollowUps: countOf(fuOverdue, 'agentId', id),
      interestedDispositions: countOf(interestedGroups, 'agentId', id),
      convertedLeads: countOf(convertedRows, 'assignedToId', id),
      activeCampaigns: countOf(activeCampaignGroups, 'agentId', id),
    }))
    .sort((a, b) => b.callsInitiated - a.callsInitiated);
}

export interface ProgressiveReport {
  sessionsStarted: number;
  leadsReserved: number;
  leadsReleased: number;
  leadsExpired: number;
  attemptsCreated: number;
  callsInitiated: number;
  callsCompleted: number;
  callsFailed: number;
  awaitingDispositionNow: number;
  retryEligibleNow: number | null;
}

/**
 * Progressive metrics from Stage 7 tables. Reservations/attempts are NOT
 * calls: only `TelephonyCall` rows linked from attempts count as initiated.
 * Snapshot fields (awaiting disposition, retry-eligible) relate to now and
 * are labelled as such in the UI and metric definitions.
 */
export async function getProgressiveReport(
  actor: Actor,
  range: DateRange,
): Promise<ProgressiveReport> {
  const scopes = await getReportScopes(actor);
  const [sessionsStarted, reservedG, attemptsCreated, awaitingDispositionNow] =
    await Promise.all([
      db.progressiveSession.count({
        where: {
          AND: [{ campaign: scopes.campaign }, { createdAt: { gte: range.from, lt: range.to } }],
        },
      }),
      db.leadReservation.groupBy({
        by: ["status"],
        where: {
          AND: [{ campaign: scopes.campaign }, { reservedAt: { gte: range.from, lt: range.to } }],
        },
        _count: { _all: true },
      }),
      db.progressiveAttempt.count({
        where: {
          AND: [{ campaign: scopes.campaign }, { attemptedAt: { gte: range.from, lt: range.to } }],
        },
      }),
      db.progressiveSession.count({
        where: { AND: [{ campaign: scopes.campaign }, { status: "DISPOSITION_REQUIRED" }] },
      }),
    ]);

  const released = reservedG.find((g) => g.status === "RELEASED")?._count._all ?? 0;
  const expired = reservedG.find((g) => g.status === "EXPIRED")?._count._all ?? 0;
  const reserved = reservedG.reduce((sum, g) => sum + g._count._all, 0);

  const linkedCalls = await db.telephonyCall.groupBy({
    by: ["status"],
    where: {
      AND: [
        scopes.call,
        {
          isTestCall: false,
          progressiveAttempts: { some: {} },
          createdAt: { gte: range.from, lt: range.to },
        },
      ],
    },
    _count: { _all: true },
  });
  const callsInitiated = linkedCalls.reduce((s, g) => s + g._count._all, 0);
  const callsCompleted =
    linkedCalls.find((g) => g.status === "COMPLETED")?._count._all ?? 0;
  const callsFailed = linkedCalls.find((g) => g.status === "FAILED")?._count._all ?? 0;

  // Retry-eligible snapshot reuses the Stage 7 monitoring eligibility count
  // for one campaign at a time; org-wide it is left null rather than faked.
  let retryEligibleNow: number | null = null;
  try {
    const campaigns = await db.campaign.findMany({
      where: scopes.campaign,
      select: { id: true },
      take: 1,
    });
    if (campaigns.length === 1) {
      const monitoring = await getProgressiveMonitoring(actor, campaigns[0].id);
      retryEligibleNow = monitoring.retryEligibleNow;
    }
  } catch {
    retryEligibleNow = null;
  }

  return {
    sessionsStarted,
    leadsReserved: reserved,
    leadsReleased: released,
    leadsExpired: expired,
    attemptsCreated,
    callsInitiated,
    callsCompleted,
    callsFailed,
    awaitingDispositionNow,
    retryEligibleNow,
  };
}
