import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/authorization";
import { requirePermission } from "@/lib/auth/authorization";
import { recordAudit } from "@/lib/auth/audit";
import {
  assertCanAssignAgent,
  assertCanAssignTeam,
  assertTeamActive,
  isUuid,
  requireCampaignView,
} from "@/lib/services/campaigns/access";

function assertCampaignEditable(status: string): void {
  if (status === "ARCHIVED" || status === "COMPLETED") {
    throw new AppError("CONFLICT", "Completed or archived campaigns cannot be changed.");
  }
}

export async function assignCampaignAgents(
  actor: Actor,
  campaignId: string,
  agentIds: string[],
  ipAddress?: string | null,
): Promise<{ assigned: number; skippedDuplicates: number }> {
  requirePermission(actor, "campaigns.assignAgents");
  const campaign = await requireCampaignView(actor, campaignId);
  assertCampaignEditable(campaign.status);

  const unique = [...new Set(agentIds)];
  if (unique.length === 0) throw new AppError("INVALID", "Select at least one agent.");
  if (unique.some((id) => !isUuid(id))) throw new AppError("INVALID", "Choose an active agent.");

  for (const agentId of unique) {
    await assertCanAssignAgent(actor, agentId);
  }

  const existing = await db.campaignAgent.findMany({
    where: { campaignId, isActive: true, agentId: { in: unique } },
    select: { agentId: true },
  });
  const existingIds = new Set(existing.map((row) => row.agentId));
  const toAdd = unique.filter((id) => !existingIds.has(id));

  if (toAdd.length > 0) {
    await db.$transaction(async (tx) => {
      // Reactivate a previously removed row when present to keep history compact.
      for (const agentId of toAdd) {
        const historical = await tx.campaignAgent.findFirst({
          where: { campaignId, agentId, isActive: false },
          orderBy: { createdAt: "desc" },
          select: { id: true },
        });
        if (historical) {
          await tx.campaignAgent.update({
            where: { id: historical.id },
            data: { isActive: true, assignedById: actor.id, assignedAt: new Date() },
          });
        } else {
          await tx.campaignAgent.create({
            data: { campaignId, agentId, assignedById: actor.id },
          });
        }
      }
    });
  }

  await recordAudit({
    actorId: actor.id,
    action: "CAMPAIGN_AGENT_ASSIGNED",
    entityType: "campaign",
    entityId: campaignId,
    metadata: { assigned: toAdd.length, skippedDuplicates: unique.length - toAdd.length },
    ipAddress,
  });

  return { assigned: toAdd.length, skippedDuplicates: unique.length - toAdd.length };
}

export async function removeCampaignAgent(
  actor: Actor,
  campaignId: string,
  agentId: string,
  ipAddress?: string | null,
): Promise<void> {
  requirePermission(actor, "campaigns.assignAgents");
  const campaign = await requireCampaignView(actor, campaignId);
  assertCampaignEditable(campaign.status);

  if (!isUuid(agentId)) throw new AppError("NOT_FOUND", "Campaign agent not found.");

  const row = await db.campaignAgent.findFirst({
    where: { campaignId, agentId, isActive: true },
    select: { id: true },
  });
  if (!row) throw new AppError("NOT_FOUND", "This agent is not assigned to the campaign.");

  await db.campaignAgent.update({ where: { id: row.id }, data: { isActive: false } });

  await recordAudit({
    actorId: actor.id,
    action: "CAMPAIGN_AGENT_REMOVED",
    entityType: "campaign",
    entityId: campaignId,
    metadata: { agentId },
    ipAddress,
  });
}

export async function assignCampaignTeams(
  actor: Actor,
  campaignId: string,
  teamIds: string[],
  ipAddress?: string | null,
): Promise<{ assigned: number; skippedDuplicates: number }> {
  requirePermission(actor, "campaigns.assignAgents");
  const campaign = await requireCampaignView(actor, campaignId);
  assertCampaignEditable(campaign.status);

  const unique = [...new Set(teamIds)];
  if (unique.length === 0) throw new AppError("INVALID", "Select at least one team.");
  if (unique.some((id) => !isUuid(id))) throw new AppError("INVALID", "Choose an active team.");

  for (const teamId of unique) {
    await assertTeamActive(teamId);
    await assertCanAssignTeam(actor, teamId);
  }

  const existing = await db.campaignTeam.findMany({
    where: { campaignId, isActive: true, teamId: { in: unique } },
    select: { teamId: true },
  });
  const existingIds = new Set(existing.map((row) => row.teamId));
  const toAdd = unique.filter((id) => !existingIds.has(id));

  if (toAdd.length > 0) {
    await db.$transaction(async (tx) => {
      for (const teamId of toAdd) {
        const historical = await tx.campaignTeam.findFirst({
          where: { campaignId, teamId, isActive: false },
          orderBy: { createdAt: "desc" },
          select: { id: true },
        });
        if (historical) {
          await tx.campaignTeam.update({
            where: { id: historical.id },
            data: { isActive: true, assignedById: actor.id, assignedAt: new Date() },
          });
        } else {
          await tx.campaignTeam.create({
            data: { campaignId, teamId, assignedById: actor.id },
          });
        }
      }
    });
  }

  await recordAudit({
    actorId: actor.id,
    action: "CAMPAIGN_TEAM_ASSIGNED",
    entityType: "campaign",
    entityId: campaignId,
    metadata: { assigned: toAdd.length, skippedDuplicates: unique.length - toAdd.length },
    ipAddress,
  });

  return { assigned: toAdd.length, skippedDuplicates: unique.length - toAdd.length };
}

export async function removeCampaignTeam(
  actor: Actor,
  campaignId: string,
  teamId: string,
  ipAddress?: string | null,
): Promise<void> {
  requirePermission(actor, "campaigns.assignAgents");
  const campaign = await requireCampaignView(actor, campaignId);
  assertCampaignEditable(campaign.status);

  if (!isUuid(teamId)) throw new AppError("NOT_FOUND", "Campaign team not found.");

  const row = await db.campaignTeam.findFirst({
    where: { campaignId, teamId, isActive: true },
    select: { id: true },
  });
  if (!row) throw new AppError("NOT_FOUND", "This team is not assigned to the campaign.");

  await db.campaignTeam.update({ where: { id: row.id }, data: { isActive: false } });

  await recordAudit({
    actorId: actor.id,
    action: "CAMPAIGN_TEAM_REMOVED",
    entityType: "campaign",
    entityId: campaignId,
    metadata: { teamId },
    ipAddress,
  });
}

export async function listAssignOptions(actor: Actor, campaignId: string) {
  await requireCampaignView(actor, campaignId);

  const { assignableTeamIds } = await import("@/lib/services/campaigns/access");
  const teamIds = await assignableTeamIds(actor);

  const [teams, agents] = await Promise.all([
    db.team.findMany({
      where: { isActive: true, id: { in: teamIds } },
      select: {
        id: true,
        name: true,
        manager: { select: { id: true, name: true } },
        _count: { select: { members: true } },
      },
      orderBy: { name: "asc" },
    }),
    db.user.findMany({
      where: {
        role: "AGENT",
        isActive: true,
        teamMembership: { is: { teamId: { in: teamIds }, team: { isActive: true } } },
      },
      select: {
        id: true,
        name: true,
        email: true,
        presence: { select: { status: true } },
        teamMembership: {
          select: { teamId: true, team: { select: { name: true } } },
        },
      },
      orderBy: { name: "asc" },
    }),
  ]);

  return {
    teams: teams.map((team) => ({
      id: team.id,
      name: team.name,
      managerName: team.manager?.name ?? "—",
      activeAgents: team._count.members,
    })),
    agents: agents
      .filter((agent) => agent.teamMembership)
      .map((agent) => ({
        id: agent.id,
        name: agent.name,
        email: agent.email,
        teamId: agent.teamMembership!.teamId,
        teamName: agent.teamMembership!.team.name,
        presenceStatus: agent.presence?.status ?? "OFFLINE",
      })),
  };
}
