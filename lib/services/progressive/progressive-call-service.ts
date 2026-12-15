import { requirePermission } from "@/lib/auth/authorization";
import type { Actor } from "@/lib/auth/authorization";
import { recordAudit } from "@/lib/auth/audit";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { isUuid } from "@/lib/services/leads/access";
import {
  ACTIVE_CALL_STATUSES,
  TERMINAL_CALL_STATUSES,
  initiateManualCall,
  submitDisposition,
  type ServiceOptions,
  type SubmitDispositionInput,
} from "@/lib/services/telephony/manual-call-service";
import { getProgressiveGate } from "./progressive-gate";
import {
  campaignLeadStatusAfterDisposition,
  computeNextEligibleAt,
} from "./progressive-rules-service";
import { getRuleForCampaign, assertPresenceAvailable } from "./progressive-session-service";
import { expireStaleReservations, releaseReservation } from "./lead-reservation-service";

async function loadOwnedSession(actor: Actor, sessionId: string) {
  if (!isUuid(sessionId)) throw new AppError("NOT_FOUND", "Session not found.");
  const session = await db.progressiveSession.findFirst({
    where: { id: sessionId, agentId: actor.id },
    include: { campaign: { select: { id: true, status: true, archivedAt: true } } },
  });
  if (!session) throw new AppError("NOT_FOUND", "Session not found.");
  return session;
}

/**
 * Initiate the reserved lead's call. In PREVIEW mode (any gate missing) the
 * provider is never called. In REAL_CALLING mode this delegates to the Stage 6
 * initiation path — the single provider boundary — after re-checking every
 * gate immediately before the call.
 */
export async function initiateProgressiveCall(
  actor: Actor,
  sessionId: string,
  ipAddress?: string | null,
  opts: ServiceOptions = {},
) {
  requirePermission(actor, "progressive.view");
  requirePermission(actor, "calls.dial");
  const session = await loadOwnedSession(actor, sessionId);
  // A paused/stopped/error session must never place a call (checked before
  // the reservation and gate paths, so even PREVIEW returns are blocked).
  if (
    session.status === "PAUSED" ||
    session.status === "STOPPED" ||
    session.status === "ERROR"
  ) {
    throw new AppError("INVALID", "This session is not running. Resume it before calling.");
  }
  const gate = await getProgressiveGate();

  if (!session.currentReservationId) {
    throw new AppError("INVALID", "No lead is reserved. Get the next lead first.");
  }
  const reservation = await db.leadReservation.findUnique({
    where: { id: session.currentReservationId },
    select: { id: true, status: true, expiresAt: true, leadId: true, campaignLeadId: true },
  });
  if (!reservation || reservation.status !== "ACTIVE") {
    throw new AppError("INVALID", "This reservation is no longer active. Get the next lead again.");
  }
  if (reservation.expiresAt <= new Date()) {
    await expireStaleReservations(session.campaignId);
    throw new AppError("INVALID", "This reservation has expired. Get the next lead again.");
  }

  if (!gate.realCallingReady) {
    return { mode: "PREVIEW" as const, gate, call: null };
  }

  // Re-check campaign + rule + presence immediately before initiation.
  if (session.campaign.status !== "ACTIVE" || session.campaign.archivedAt) {
    throw new AppError("INVALID", "This campaign is not active. The call was not placed.");
  }
  const rule = await getRuleForCampaign(session.campaignId);
  if (!rule || rule.dialingMode !== "PROGRESSIVE") {
    throw new AppError("INVALID", "This campaign is not set to progressive dialing.");
  }
  await assertPresenceAvailable(actor);

  const active = await db.telephonyCall.findFirst({
    where: { agentId: actor.id, status: { in: [...ACTIVE_CALL_STATUSES] } },
    select: { id: true },
  });
  if (active) throw new AppError("INVALID", "You already have an active call.");

  await db.progressiveSession.update({
    where: { id: session.id },
    data: { status: "CALL_INITIATING", lastActivityAt: new Date() },
  });

  let call;
  try {
    call = await initiateManualCall(
      actor,
      { leadId: reservation.leadId, campaignId: session.campaignId },
      ipAddress,
      opts,
    );
  } catch (error) {
    await releaseReservation(actor, reservation.id, "PROVIDER_FAILED", ipAddress).catch(() => undefined);
    await db.progressiveSession.update({
      where: { id: session.id },
      data: { status: "DISPOSITION_REQUIRED", currentReservationId: null, lastActivityAt: new Date() },
    });
    await recordAudit({
      actorId: actor.id,
      action: "PROGRESSIVE_CALL_FAILED",
      entityType: "progressive_session",
      entityId: session.id,
      metadata: { campaignId: session.campaignId, message: error instanceof Error ? error.message.slice(0, 200) : "failed" },
      ipAddress: ipAddress ?? null,
    });
    throw error;
  }

  await db.$transaction(async (tx) => {
    await tx.leadReservation.update({
      where: { id: reservation.id },
      data: { status: "CONSUMED", callId: call.id, releasedAt: new Date(), releaseReason: "CALL_CREATED" },
    });
    await tx.campaignLead.update({
      where: { id: reservation.campaignLeadId },
      data: {
        attemptsCount: { increment: 1 },
        lastAttemptAt: new Date(),
        status: "IN_PROGRESS",
      },
    });
    await tx.progressiveAttempt.create({
      data: {
        campaignLeadId: reservation.campaignLeadId,
        leadId: reservation.leadId,
        campaignId: session.campaignId,
        agentId: actor.id,
        sessionId: session.id,
        callId: call.id,
        attemptedAt: new Date(),
      },
    });
    await tx.progressiveSession.update({
      where: { id: session.id },
      data: { status: "CALL_ACTIVE", currentCallId: call.id, currentReservationId: null, lastActivityAt: new Date() },
    });
  });
  await recordAudit({
    actorId: actor.id,
    action: "PROGRESSIVE_CALL_INITIATED",
    entityType: "progressive_session",
    entityId: session.id,
    metadata: { campaignId: session.campaignId, callId: call.id, providerStatus: call.status },
    ipAddress: ipAddress ?? null,
  });
  return { mode: "REAL_CALLING" as const, gate, call };
}

/**
 * Complete a progressive call: Stage 6 disposition (single writer), then
 * campaign-lead outcome, retry timing, reservation/session transitions.
 */
export async function completeProgressiveCall(
  actor: Actor,
  sessionId: string,
  input: SubmitDispositionInput,
  ipAddress?: string | null,
) {
  requirePermission(actor, "calls.disposition");
  const session = await loadOwnedSession(actor, sessionId);
  if (!session.currentCallId) {
    throw new AppError("INVALID", "There is no current call to complete.");
  }
  const callId = session.currentCallId;
  const callView = await submitDisposition(actor, callId, input, ipAddress);

  const rule = await getRuleForCampaign(session.campaignId);
  if (rule) {
    const attempt = await db.progressiveAttempt.findFirst({
      where: { callId },
      orderBy: { createdAt: "desc" },
    });
    const callbackAt = input.callbackAt ? new Date(input.callbackAt) : null;
    const nextEligibleAt = computeNextEligibleAt(input.disposition, rule, new Date(), callbackAt);
    const newStatus = campaignLeadStatusAfterDisposition(input.disposition);
    if (attempt) {
      await db.$transaction(async (tx) => {
        await tx.progressiveAttempt.update({
          where: { id: attempt.id },
          data: { disposition: input.disposition, nextEligibleAt },
        });
        await tx.campaignLead.update({
          where: { id: attempt.campaignLeadId },
          data: {
            status: newStatus,
            completedAt: newStatus === "COMPLETED" || newStatus === "EXCLUDED" ? new Date() : undefined,
          },
        });
        await tx.leadReservation.updateMany({
          where: { callId, status: "CONSUMED" },
          data: { releasedAt: new Date(), releaseReason: "DISPOSITION_SUBMITTED" },
        });
      });
    }
  }
  await db.progressiveSession.update({
    where: { id: session.id },
    data: {
      status: "READY",
      currentCallId: null,
      lastCallEndedAt: new Date(),
      lastActivityAt: new Date(),
    },
  });
  return callView;
}

/** True when the session's current call has reached a terminal state. */
export async function syncSessionWithCall(actor: Actor, sessionId: string): Promise<string> {
  const session = await loadOwnedSession(actor, sessionId);
  if (!session.currentCallId) return session.status;
  const call = await db.telephonyCall.findUnique({
    where: { id: session.currentCallId },
    select: { status: true, disposition: true },
  });
  if (!call) return session.status;
  if (TERMINAL_CALL_STATUSES.includes(call.status) && session.status === "CALL_ACTIVE") {
    const updated = await db.progressiveSession.update({
      where: { id: session.id },
      data: { status: call.disposition ? "READY" : "DISPOSITION_REQUIRED", lastCallEndedAt: new Date(), lastActivityAt: new Date() },
    });
    return updated.status;
  }
  return session.status;
}
