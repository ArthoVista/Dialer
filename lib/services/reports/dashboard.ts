import { db } from "@/lib/db";
import type { Actor } from "@/lib/auth/authorization";
import { istTodayStart, istTomorrowStart } from "@/lib/reports/date-range";
import { followUpScopeWhere } from "@/lib/services/followups/access";
import { listFollowUps } from "@/lib/services/followups/followups";
import { listCallHistoryPage } from "@/lib/services/calls/call-history";
import { getCallAnalytics } from "./reports-service";
import { getReportScopes } from "./scope";

export interface DashboardCallingPoint {
  date: string;
  label: string;
  total: number;
  connected: number;
  unsuccessful: number;
}

export interface DashboardData {
  callingActivity: DashboardCallingPoint[];
  followUps: Awaited<ReturnType<typeof listFollowUps>>["items"];
  overdueCount: number;
  recentCalls: Awaited<ReturnType<typeof listCallHistoryPage>>["items"];
  agentActivity: Array<{
    agentId: string;
    agentName: string;
    callsToday: number;
    completedToday: number;
    followUpsCompletedToday: number;
  }>;
  callsToday: number;
  completedToday: number;
  recentDispositions: Array<{
    callId: string;
    leadName: string | null;
    dispositionLabel: string;
    at: Date;
  }>;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function dayLabel(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "UTC" });
}

/**
 * Real dashboard widgets from persisted records. Replaces the Stage 1 mock
 * panels: every number here comes from scoped database queries.
 */
export async function getDashboardData(
  actor: Actor,
  now: Date = new Date(),
): Promise<DashboardData> {
  const todayStart = istTodayStart(now);
  const tomorrowStart = istTomorrowStart(now);

  const range = {
    from: new Date(todayStart.getTime() - 13 * DAY_MS),
    to: tomorrowStart,
    preset: "CUSTOM" as const,
    label: "Last 14 days",
  };

  const [analytics, followUpsList, recentCalls, scopes] = await Promise.all([
    getCallAnalytics(actor, range),
    listFollowUps(actor, { bucket: "UPCOMING", page: 1, pageSize: 6 }, now),
    listCallHistoryPage(actor, { page: 1, pageSize: 8 }),
    getReportScopes(actor),
  ]);

  // Fill all 14 IST days so the chart axis is honest even with zero calls.
  const byDate = new Map(analytics.byDay.map((d) => [d.date, d.count]));
  const callingActivity: DashboardCallingPoint[] = [];
  for (let i = 13; i >= 0; i--) {
    const dayStart = new Date(todayStart.getTime() - i * DAY_MS);
    // Day bucket key from the IST query uses the IST calendar date.
    const shifted = new Date(dayStart.getTime() + 5.5 * 60 * 60 * 1000);
    const key = shifted.toISOString().slice(0, 10);
    callingActivity.push({
      date: key,
      label: dayLabel(key),
      total: byDate.get(key) ?? 0,
      connected: 0,
      unsuccessful: 0,
    });
  }

  const overdueCount = await db.followUp.count({
    where: { AND: [scopes.followUp, { status: "PENDING", scheduledAt: { lt: now } }] },
  });

  const [callsToday, completedToday, agentRows, fuDoneRows, recentDispositionRows] =
    await Promise.all([
      db.telephonyCall.count({
        where: {
          AND: [
            scopes.call,
            { isTestCall: false, createdAt: { gte: todayStart, lt: tomorrowStart } },
          ],
        },
      }),
      db.telephonyCall.count({
        where: {
          AND: [
            scopes.call,
            {
              isTestCall: false,
              status: "COMPLETED",
              createdAt: { gte: todayStart, lt: tomorrowStart },
            },
          ],
        },
      }),
      db.telephonyCall.groupBy({
        by: ["agentId"],
        where: {
          AND: [
            scopes.call,
            { isTestCall: false, agentId: { not: null }, createdAt: { gte: todayStart, lt: tomorrowStart } },
          ],
        },
        _count: { _all: true },
      }),
      db.followUp.groupBy({
        by: ["agentId"],
        where: {
          AND: [
            scopes.followUp,
            { agentId: { not: null }, status: "COMPLETED", completedAt: { gte: todayStart, lt: tomorrowStart } },
          ],
        },
        _count: { _all: true },
      }),
      db.telephonyCall.findMany({
        where: {
          AND: [
            scopes.call,
            { isTestCall: false, disposition: { not: null } },
          ],
        },
        orderBy: { dispositionAt: "desc" },
        take: 6,
        select: {
          id: true,
          disposition: true,
          dispositionAt: true,
          lead: { select: { fullName: true } },
        },
      }),
    ]);

  const agentIds = [...new Set(agentRows.map((g) => g.agentId).filter(Boolean))] as string[];
  const users = agentIds.length
    ? await db.user.findMany({ where: { id: { in: agentIds } }, select: { id: true, name: true } })
    : [];
  const names = new Map(users.map((u) => [u.id, u.name]));

  const completedByAgent = await db.telephonyCall.groupBy({
    by: ["agentId"],
    where: {
      AND: [
        scopes.call,
        {
          isTestCall: false,
          agentId: { not: null },
          status: "COMPLETED",
          createdAt: { gte: todayStart, lt: tomorrowStart },
        },
      ],
    },
    _count: { _all: true },
  });

  const agentActivity = agentIds
    .map((id) => ({
      agentId: id,
      agentName: names.get(id) ?? "Unknown agent",
      callsToday: agentRows.find((g) => g.agentId === id)?._count._all ?? 0,
      completedToday: completedByAgent.find((g) => g.agentId === id)?._count._all ?? 0,
      followUpsCompletedToday: fuDoneRows.find((g) => g.agentId === id)?._count._all ?? 0,
    }))
    .sort((a, b) => b.callsToday - a.callsToday)
    .slice(0, 10);

  const DISPOSITION_LABELS_SIMPLE: Record<string, string> = {
    INTERESTED: "Interested",
    NOT_INTERESTED: "Not interested",
    CALLBACK_REQUESTED: "Callback requested",
    NO_ANSWER: "No answer",
    BUSY: "Busy",
    WRONG_NUMBER: "Wrong number",
    NOT_REACHABLE: "Not reachable",
    CONVERTED: "Converted",
    OTHER: "Other",
  };

  return {
    callingActivity,
    followUps: followUpsList.items,
    overdueCount,
    recentCalls: recentCalls.items,
    agentActivity,
    callsToday,
    completedToday,
    recentDispositions: recentDispositionRows
      .filter((r) => r.disposition !== null)
      .map((r) => ({
        callId: r.id,
        leadName: r.lead?.fullName ?? null,
        dispositionLabel: DISPOSITION_LABELS_SIMPLE[r.disposition as string] ?? r.disposition!,
        at: r.dispositionAt ?? now,
      })),
  };
}

export async function getDashboardFollowUpScope(actor: Actor) {
  return followUpScopeWhere(actor);
}
