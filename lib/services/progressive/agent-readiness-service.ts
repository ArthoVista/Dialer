import { requirePermission } from "@/lib/auth/authorization";
import type { Actor } from "@/lib/auth/authorization";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { getOrCreatePresence } from "@/lib/services/presence";
import { campaignAccessWhere } from "@/lib/services/campaigns/access";
import { getDialerGate } from "@/lib/services/telephony/manual-call-service";
import { getProgressiveGate } from "./progressive-gate";

/** Campaigns the actor may see that are ACTIVE and set to PROGRESSIVE mode. */
export async function listProgressiveCampaigns(actor: Actor) {
  requirePermission(actor, "progressive.view");
  const scope = await campaignAccessWhere(actor);
  return db.campaign.findMany({
    where: {
      AND: [
        scope,
        { status: "ACTIVE" },
        { archivedAt: null },
        { rules: { some: { dialingMode: "PROGRESSIVE" } } },
      ],
    },
    select: {
      id: true,
      name: true,
      campaignCode: true,
      rules: {
        select: {
          dialingMode: true,
          selectionStrategy: true,
          maxAttempts: true,
          retryIntervalMinutes: true,
          delayAfterCallSeconds: true,
          maxConsecutiveAttempts: true,
          dailyAttemptLimitPerLead: true,
          allowAgentPause: true,
          requireTelephonyReady: true,
        },
      },
    },
    orderBy: { name: "asc" },
  });
}

/**
 * An agent may join only a campaign they are actively assigned to
 * (directly, or through an assigned team). Presence is never auto-set.
 */
export async function assertAgentAssignedToCampaign(
  actor: Actor,
  campaignId: string,
): Promise<void> {
  const direct = await db.campaignAgent.findFirst({
    where: { campaignId, agentId: actor.id, isActive: true },
    select: { id: true },
  });
  if (direct) return;
  const viaTeam = await db.campaignTeam.findFirst({
    where: {
      campaignId,
      isActive: true,
      team: { members: { some: { userId: actor.id } } },
    },
    select: { id: true },
  });
  if (!viaTeam) {
    throw new AppError("NOT_FOUND", "Campaign not found.");
  }
}

export async function getAgentReadiness(actor: Actor) {
  requirePermission(actor, "progressive.view");
  const [presence, gate, progressiveGate] = await Promise.all([
    getOrCreatePresence(actor.id),
    getDialerGate(),
    getProgressiveGate(),
  ]);
  return {
    presenceStatus: presence.status,
    available: presence.status === "AVAILABLE",
    gate,
    progressiveGate,
  };
}
