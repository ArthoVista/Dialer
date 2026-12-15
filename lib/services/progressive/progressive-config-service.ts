import { requirePermission } from "@/lib/auth/authorization";
import type { Actor } from "@/lib/auth/authorization";
import { recordAudit } from "@/lib/auth/audit";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { requireCampaignView } from "@/lib/services/campaigns/access";
import {
  validateProgressiveConfig,
  type ProgressiveConfigInput,
} from "./progressive-rules-service";

export async function updateProgressiveConfig(
  actor: Actor,
  campaignId: string,
  input: ProgressiveConfigInput,
  ipAddress?: string | null,
) {
  requirePermission(actor, "progressive.configure");
  await requireCampaignView(actor, campaignId);
  const config = validateProgressiveConfig(input);
  const updated = await db.campaignRule.update({
    where: { campaignId },
    data: {
      dialingMode: config.dialingMode,
      selectionStrategy: config.selectionStrategy,
      maxAttempts: config.maxAttempts,
      retryIntervalMinutes: config.retryIntervalMinutes,
      delayAfterCallSeconds: config.delayAfterCallSeconds,
      maxConsecutiveAttempts: config.maxConsecutiveAttempts,
      dailyAttemptLimitPerLead: config.dailyAttemptLimitPerLead,
      allowAgentPause: config.allowAgentPause,
      requireTelephonyReady: config.requireTelephonyReady,
    },
  });
  await recordAudit({
    actorId: actor.id,
    action: "PROGRESSIVE_CONFIG_UPDATED",
    entityType: "campaign",
    entityId: campaignId,
    metadata: { dialingMode: config.dialingMode, selectionStrategy: config.selectionStrategy },
    ipAddress: ipAddress ?? null,
  });
  if (config.dialingMode !== "PROGRESSIVE") return updated;
  return updated;
}

/** Manager pause/stop of execution is the campaign lifecycle itself. */
export async function pauseProgressiveExecution(
  actor: Actor,
  campaignId: string,
  ipAddress?: string | null,
): Promise<void> {
  requirePermission(actor, "progressive.control");
  const campaign = await requireCampaignView(actor, campaignId);
  if (campaign.status !== "ACTIVE") {
    throw new AppError("INVALID", "Only an active campaign can be paused.");
  }
  await db.campaign.update({ where: { id: campaignId }, data: { status: "PAUSED" } });
  await recordAudit({
    actorId: actor.id,
    action: "PROGRESSIVE_EXECUTION_PAUSED",
    entityType: "campaign",
    entityId: campaignId,
    ipAddress: ipAddress ?? null,
  });
}

export async function resumeProgressiveExecution(
  actor: Actor,
  campaignId: string,
  ipAddress?: string | null,
): Promise<void> {
  requirePermission(actor, "progressive.control");
  const campaign = await requireCampaignView(actor, campaignId);
  if (campaign.status !== "PAUSED") {
    throw new AppError("INVALID", "Only a paused campaign can be resumed.");
  }
  await db.campaign.update({ where: { id: campaignId }, data: { status: "ACTIVE" } });
  await recordAudit({
    actorId: actor.id,
    action: "PROGRESSIVE_EXECUTION_RESUMED",
    entityType: "campaign",
    entityId: campaignId,
    ipAddress: ipAddress ?? null,
  });
}
