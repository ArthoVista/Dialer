import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/authorization";
import { requirePermission } from "@/lib/auth/authorization";
import { can } from "@/lib/auth/permissions";
import { recordAudit } from "@/lib/auth/audit";
import { isUuid, requireCampaignView } from "@/lib/services/campaigns/access";

export interface ScriptInput {
  title: string;
  content: string;
  makeActive?: boolean;
}

export async function listCampaignScripts(actor: Actor, campaignId: string) {
  const campaign = await requireCampaignView(actor, campaignId);
  void campaign;

  const scripts = await db.callingScript.findMany({
    where: { campaignId },
    orderBy: { version: "desc" },
    include: {
      createdBy: { select: { id: true, name: true } },
      updatedBy: { select: { id: true, name: true } },
    },
  });

  // Agents see only the active version.
  if (!can(actor.role, "campaigns.manageScripts") && !can(actor.role, "campaigns.edit")) {
    return scripts.filter((script) => script.isActive);
  }

  return scripts;
}

export async function getActiveScript(actor: Actor, campaignId: string) {
  await requireCampaignView(actor, campaignId);

  return db.callingScript.findFirst({
    where: { campaignId, isActive: true },
    include: {
      createdBy: { select: { id: true, name: true } },
      updatedBy: { select: { id: true, name: true } },
    },
  });
}

export async function createScriptVersion(
  actor: Actor,
  campaignId: string,
  input: ScriptInput,
  ipAddress?: string | null,
): Promise<{ id: string; version: number }> {
  requirePermission(actor, "campaigns.manageScripts");
  const campaign = await requireCampaignView(actor, campaignId);

  if (campaign.status === "ARCHIVED") {
    throw new AppError("CONFLICT", "Archived campaigns cannot take new scripts.");
  }

  const title = input.title.trim();
  const content = input.content.trim();

  if (title.length < 2 || title.length > 160) {
    throw new AppError("INVALID", "Enter a script title of 2 to 160 characters.");
  }
  if (content.length < 10 || content.length > 20000) {
    throw new AppError("INVALID", "Enter script content of 10 to 20000 characters.");
  }

  const created = await db.$transaction(async (tx) => {
    const latest = await tx.callingScript.findFirst({
      where: { campaignId },
      orderBy: { version: "desc" },
      select: { version: true },
    });
    const version = (latest?.version ?? 0) + 1;

    if (input.makeActive) {
      await tx.callingScript.updateMany({
        where: { campaignId, isActive: true },
        data: { isActive: false },
      });
    }

    return tx.callingScript.create({
      data: {
        campaignId,
        title,
        content,
        version,
        isActive: Boolean(input.makeActive),
        createdById: actor.id,
        updatedById: actor.id,
      },
      select: { id: true, version: true },
    });
  });

  await recordAudit({
    actorId: actor.id,
    action: "CAMPAIGN_SCRIPT_CREATED",
    entityType: "campaign",
    entityId: campaignId,
    metadata: { scriptId: created.id, version: created.version, madeActive: Boolean(input.makeActive) },
    ipAddress,
  });

  return created;
}

export async function setActiveScriptVersion(
  actor: Actor,
  campaignId: string,
  scriptId: string,
  ipAddress?: string | null,
): Promise<void> {
  requirePermission(actor, "campaigns.manageScripts");
  await requireCampaignView(actor, campaignId);

  if (!isUuid(scriptId)) {
    throw new AppError("NOT_FOUND", "Script version not found.");
  }

  const script = await db.callingScript.findFirst({
    where: { id: scriptId, campaignId },
    select: { id: true, version: true },
  });
  if (!script) throw new AppError("NOT_FOUND", "Script version not found.");

  await db.$transaction(async (tx) => {
    await tx.callingScript.updateMany({
      where: { campaignId, isActive: true },
      data: { isActive: false },
    });
    await tx.callingScript.update({
      where: { id: scriptId },
      data: { isActive: true, updatedById: actor.id },
    });
  });

  await recordAudit({
    actorId: actor.id,
    action: "CAMPAIGN_SCRIPT_ACTIVATED",
    entityType: "campaign",
    entityId: campaignId,
    metadata: { scriptId, version: script.version },
    ipAddress,
  });
}
