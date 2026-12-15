import { requirePermission } from "@/lib/auth/authorization";
import type { Actor } from "@/lib/auth/authorization";
import { recordAudit } from "@/lib/auth/audit";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { isUuid } from "@/lib/services/leads/access";
import { requireCampaignView } from "@/lib/services/campaigns/access";
import { getOrCreatePresence } from "@/lib/services/presence";
import { ACTIVE_CALL_STATUSES } from "@/lib/services/telephony/manual-call-service";
import { assertAgentAssignedToCampaign } from "./agent-readiness-service";
import { releaseReservation } from "./lead-reservation-service";
import type { ProgressiveGateView } from "./progressive-gate";

export interface ProgressiveSessionView {
  id: string;
  campaignId: string;
  campaignName: string;
  status: string;
  hasActiveCall: boolean;
  currentLead: {
    leadId: string;
    fullName: string;
    phone: string;
    companyName: string | null;
    leadStatus: string;
    reservationId: string | null;
    expiresAt: string | null;
  } | null;
  currentCallId: string | null;
  attemptsToday: number;
  consecutiveAttempts: number;
}

async function loadSessionOrThrow(actor: Actor, sessionId: string) {
  if (!isUuid(sessionId)) throw new AppError("NOT_FOUND", "Session not found.");
  const session = await db.progressiveSession.findFirst({
    where: { id: sessionId, agentId: actor.id },
    include: {
      campaign: { select: { id: true, name: true, status: true } },
    },
  });
  if (!session) throw new AppError("NOT_FOUND", "Session not found.");
  return session;
}

export async function joinProgressiveSession(
  actor: Actor,
  campaignId: string,
  ipAddress?: string | null,
) {
  requirePermission(actor, "progressive.view");
  await requireCampaignView(actor, campaignId);
  await assertAgentAssignedToCampaign(actor, campaignId);
  const campaign = await db.campaign.findUniqueOrThrow({
    where: { id: campaignId },
    select: { status: true, archivedAt: true, rules: { select: { dialingMode: true } } },
  });
  if (campaign.status !== "ACTIVE" || campaign.archivedAt) {
    throw new AppError("INVALID", "This campaign is not active for progressive dialing.");
  }
  if (campaign.rules[0]?.dialingMode !== "PROGRESSIVE") {
    throw new AppError("INVALID", "This campaign is not set to progressive dialing.");
  }
  const user = await db.user.findUniqueOrThrow({
    where: { id: actor.id },
    select: { isActive: true },
  });
  if (!user.isActive) throw new AppError("FORBIDDEN", "Your account is inactive.");

  const existing = await db.progressiveSession.findFirst({
    where: { campaignId, agentId: actor.id },
    orderBy: { updatedAt: "desc" },
  });
  const now = new Date();
  let session;
  if (existing && existing.status !== "STOPPED") {
    session = await db.progressiveSession.update({
      where: { id: existing.id },
      data: { lastActivityAt: now },
    });
  } else if (existing) {
    session = await db.progressiveSession.update({
      where: { id: existing.id },
      data: { status: "READY", stoppedAt: null, joinedAt: now, lastActivityAt: now },
    });
  } else {
    session = await db.progressiveSession.create({
      data: { campaignId, agentId: actor.id, status: "READY", joinedAt: now, lastActivityAt: now },
    });
  }
  await recordAudit({
    actorId: actor.id,
    action: "PROGRESSIVE_SESSION_JOINED",
    entityType: "progressive_session",
    entityId: session.id,
    metadata: { campaignId },
    ipAddress: ipAddress ?? null,
  });
  return session;
}

export async function pauseProgressiveSession(
  actor: Actor,
  sessionId: string,
  ipAddress?: string | null,
) {
  requirePermission(actor, "progressive.view");
  const session = await loadSessionOrThrow(actor, sessionId);
  if (["CALL_ACTIVE", "CALL_INITIATING", "DISPOSITION_REQUIRED"].includes(session.status)) {
    throw new AppError("INVALID", "Finish the current call and disposition before pausing.");
  }
  const updated = await db.progressiveSession.update({
    where: { id: session.id },
    data: { status: "PAUSED", lastActivityAt: new Date() },
  });
  await recordAudit({
    actorId: actor.id,
    action: "PROGRESSIVE_SESSION_PAUSED",
    entityType: "progressive_session",
    entityId: session.id,
    ipAddress: ipAddress ?? null,
  });
  return updated;
}

export async function resumeProgressiveSession(
  actor: Actor,
  sessionId: string,
  ipAddress?: string | null,
) {
  requirePermission(actor, "progressive.view");
  const session = await loadSessionOrThrow(actor, sessionId);
  const updated = await db.progressiveSession.update({
    where: { id: session.id },
    data: { status: "READY", lastActivityAt: new Date() },
  });
  await recordAudit({
    actorId: actor.id,
    action: "PROGRESSIVE_SESSION_RESUMED",
    entityType: "progressive_session",
    entityId: session.id,
    ipAddress: ipAddress ?? null,
  });
  return updated;
}

export async function stopProgressiveSession(
  actor: Actor,
  sessionId: string,
  ipAddress?: string | null,
) {
  requirePermission(actor, "progressive.view");
  const session = await loadSessionOrThrow(actor, sessionId);
  if (session.currentReservationId) {
    await releaseReservation(actor, session.currentReservationId, "SESSION_STOPPED", ipAddress).catch(() => undefined);
  }
  const updated = await db.progressiveSession.update({
    where: { id: session.id },
    data: { status: "STOPPED", stoppedAt: new Date(), currentReservationId: null, lastActivityAt: new Date() },
  });
  await recordAudit({
    actorId: actor.id,
    action: "PROGRESSIVE_SESSION_LEFT",
    entityType: "progressive_session",
    entityId: session.id,
    ipAddress: ipAddress ?? null,
  });
  return updated;
}

/** Stop every open session for an agent (logout / deactivation safety). */
export async function stopAllSessionsForAgent(agentId: string): Promise<void> {
  await db.progressiveSession.updateMany({
    where: { agentId, status: { not: "STOPPED" } },
    data: { status: "STOPPED", stoppedAt: new Date(), lastActivityAt: new Date() },
  });
  await db.leadReservation.updateMany({
    where: { agentId, status: "ACTIVE", callId: null },
    data: { status: "RELEASED", releasedAt: new Date(), releaseReason: "AGENT_STOPPED" },
  });
}

export async function getProgressiveSessionView(
  actor: Actor,
  gate?: ProgressiveGateView,
): Promise<ProgressiveSessionView | null> {
  requirePermission(actor, "progressive.view");
  void gate;
  const session = await db.progressiveSession.findFirst({
    where: { agentId: actor.id, status: { not: "STOPPED" } },
    include: {
      campaign: { select: { id: true, name: true } },
      reservations: {
        where: { status: "ACTIVE" },
        include: {
          lead: { select: { id: true, fullName: true, phone: true, companyName: true, status: true } },
        },
        orderBy: { reservedAt: "desc" },
        take: 1,
      },
    },
    orderBy: { updatedAt: "desc" },
  });
  if (!session) return null;

  const [activeCall, attemptsToday, consecutive] = await Promise.all([
    db.telephonyCall.findFirst({
      where: { agentId: actor.id, status: { in: [...ACTIVE_CALL_STATUSES] } },
      select: { id: true },
    }),
    db.progressiveAttempt.count({
      where: {
        agentId: actor.id,
        campaignId: session.campaignId,
        attemptedAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) },
      },
    }),
    db.progressiveAttempt.count({ where: { agentId: actor.id, campaignId: session.campaignId, sessionId: session.id } }),
  ]);

  const reserved = session.reservations[0];
  return {
    id: session.id,
    campaignId: session.campaignId,
    campaignName: session.campaign.name,
    status: session.status,
    hasActiveCall: Boolean(activeCall),
    currentLead: reserved
      ? {
          leadId: reserved.lead.id,
          fullName: reserved.lead.fullName,
          phone: reserved.lead.phone,
          companyName: reserved.lead.companyName,
          leadStatus: reserved.lead.status,
          reservationId: reserved.id,
          expiresAt: reserved.expiresAt.toISOString(),
        }
      : null,
    currentCallId: session.currentCallId,
    attemptsToday,
    consecutiveAttempts: consecutive,
  };
}

export async function getRuleForCampaign(campaignId: string) {
  const rule = await db.campaignRule.findUnique({ where: { campaignId } });
  if (!rule) return null;
  return {
    maxAttempts: rule.maxAttempts,
    retryIntervalMinutes: rule.retryIntervalMinutes,
    dialingMode: rule.dialingMode,
    selectionStrategy: rule.selectionStrategy,
    delayAfterCallSeconds: rule.delayAfterCallSeconds,
    maxConsecutiveAttempts: rule.maxConsecutiveAttempts,
    dailyAttemptLimitPerLead: rule.dailyAttemptLimitPerLead,
    allowAgentPause: rule.allowAgentPause,
    requireTelephonyReady: rule.requireTelephonyReady,
    respectDoNotCall: rule.respectDoNotCall,
  };
}

export async function assertPresenceAvailable(actor: Actor): Promise<void> {
  const presence = await getOrCreatePresence(actor.id);
  if (presence.status !== "AVAILABLE") {
    throw new AppError("INVALID", "Your presence is not Available. Set your status to Available first.");
  }
}
