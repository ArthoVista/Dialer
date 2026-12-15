import { requirePermission } from "@/lib/auth/authorization";
import type { Actor } from "@/lib/auth/authorization";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { campaignAccessWhere } from "@/lib/services/campaigns/access";
import { getProgressiveGate } from "./progressive-gate";
import { expireStaleReservations, reserveNextLead } from "./lead-reservation-service";
import { getRuleForCampaign, assertPresenceAvailable } from "./progressive-session-service";
import { syncSessionWithCall } from "./progressive-call-service";
import { isUuid } from "@/lib/services/leads/access";

/**
 * One-step orchestrator invoked by agent actions (no background worker, no
 * timers). Expire stale → sync terminal calls → reserve next when ready.
 * Never reserves while a call is active; never initiates calls.
 */
export async function advanceSession(
  actor: Actor,
  sessionId: string,
  ipAddress?: string | null,
) {
  requirePermission(actor, "progressive.view");
  if (!isUuid(sessionId)) throw new AppError("NOT_FOUND", "Session not found.");
  const session = await db.progressiveSession.findFirst({
    where: { id: sessionId, agentId: actor.id },
    include: { campaign: { select: { status: true, archivedAt: true } } },
  });
  if (!session) throw new AppError("NOT_FOUND", "Session not found.");

  await expireStaleReservations(session.campaignId);
  const synced = await syncSessionWithCall(actor, sessionId);
  const gate = await getProgressiveGate();

  const fresh = await db.progressiveSession.findUniqueOrThrow({ where: { id: session.id } });
  if (fresh.status === "PAUSED" || fresh.status === "STOPPED" || fresh.status === "ERROR") {
    return { status: fresh.status, gate, reserved: null as null };
  }
  if (fresh.status === "CALL_ACTIVE" || fresh.status === "CALL_INITIATING" || fresh.status === "DISPOSITION_REQUIRED") {
    return { status: synced, gate, reserved: null as null };
  }
  if (fresh.status === "LEAD_RESERVED") {
    return { status: fresh.status, gate, reserved: null as null };
  }
  if (session.campaign.status !== "ACTIVE" || session.campaign.archivedAt) {
    return { status: fresh.status, gate, reserved: null as null };
  }
  const rule = await getRuleForCampaign(session.campaignId);
  if (!rule || rule.dialingMode !== "PROGRESSIVE") {
    return { status: fresh.status, gate, reserved: null as null };
  }
  if (fresh.lastCallEndedAt && rule.delayAfterCallSeconds > 0) {
    const waitUntil = fresh.lastCallEndedAt.getTime() + rule.delayAfterCallSeconds * 1000;
    if (Date.now() < waitUntil) {
      return { status: "WAITING" as const, gate, reserved: null as null };
    }
  }
  await assertPresenceAvailable(actor);
  const reserved = await reserveNextLead(actor, sessionId, session.campaignId, rule, ipAddress);
  return {
    status: reserved ? ("LEAD_RESERVED" as const) : ("WAITING" as const),
    gate,
    reserved,
  };
}

export interface ProgressiveMonitoring {
  activeCampaigns: number;
  enrolledAgents: number;
  availableAgents: number;
  agentsOnCalls: number;
  waitingAgents: number;
  reservedLeads: number;
  callsInitiated: number;
  callsCompleted: number;
  callsFailed: number;
  leadsRequiringDisposition: number;
  retryEligibleNow: number;
  dndBlockedLeads: number;
}

/** Real persisted counts only, scoped by campaign access. */
export async function getProgressiveMonitoring(
  actor: Actor,
  campaignId?: string,
): Promise<ProgressiveMonitoring> {
  requirePermission(actor, "progressive.view");
  const scope = await campaignAccessWhere(actor);
  const campaignWhere = campaignId
    ? { AND: [scope, { id: campaignId }] }
    : { AND: [scope, { rules: { some: { dialingMode: "PROGRESSIVE" } } }] };

  const campaigns = await db.campaign.findMany({
    where: campaignWhere,
    select: { id: true, status: true },
  });
  const ids = campaigns.map((c) => c.id);
  const now = new Date();
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);

  const [
    sessions,
    reservedLeads,
    callsInitiated,
    callsCompleted,
    callsFailed,
    leadsRequiringDisposition,
    retryEligibleNow,
    dndBlockedLeads,
  ] = await Promise.all([
    db.progressiveSession.findMany({
      where: { campaignId: { in: ids }, status: { not: "STOPPED" } },
      select: { status: true, agentId: true },
    }),
    db.leadReservation.count({ where: { campaignId: { in: ids }, status: "ACTIVE" } }),
    db.telephonyCall.count({ where: { campaignId: { in: ids }, isTestCall: false } }),
    db.telephonyCall.count({
      where: { campaignId: { in: ids }, isTestCall: false, status: "COMPLETED" },
    }),
    db.telephonyCall.count({
      where: { campaignId: { in: ids }, isTestCall: false, status: "FAILED" },
    }),
    db.telephonyCall.count({
      where: {
        campaignId: { in: ids },
        isTestCall: false,
        status: { in: ["COMPLETED", "FAILED", "BUSY", "NO_ANSWER", "CANCELED"] },
        disposition: null,
      },
    }),
    db.campaignLead.count({
      where: {
        campaignId: { in: ids },
        isActive: true,
        status: { in: ["QUEUED", "IN_PROGRESS"] },
        OR: [{ lastAttemptAt: null }, { lastAttemptAt: { lt: now } }],
        attemptsCount: { lt: 3 },
      },
    }),
    db.campaignLead.count({
      where: {
        campaignId: { in: ids },
        isActive: true,
        lead: { status: "DND", deletedAt: null },
      },
    }),
  ]);

  const agentIds = [...new Set(sessions.map((s) => s.agentId))];
  const presences = agentIds.length
    ? await db.agentPresence.findMany({
        where: { userId: { in: agentIds } },
        select: { userId: true, status: true },
      })
    : [];

  return {
    activeCampaigns: campaigns.filter((c) => c.status === "ACTIVE").length,
    enrolledAgents: agentIds.length,
    availableAgents: presences.filter((p) => p.status === "AVAILABLE").length,
    agentsOnCalls: sessions.filter((s) => s.status === "CALL_ACTIVE").length,
    waitingAgents: sessions.filter(
      (s) => s.status === "READY" || s.status === "WAITING",
    ).length,
    reservedLeads,
    callsInitiated,
    callsCompleted,
    callsFailed,
    leadsRequiringDisposition,
    retryEligibleNow,
    dndBlockedLeads,
  };
}
