import type { Prisma } from "@/lib/generated/prisma/client";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/authorization";
import { can } from "@/lib/auth/permissions";
import { isUuid, managedTeamIds } from "@/lib/services/leads/access";

export { isUuid };

/**
 * Campaign scope, applied in every Prisma query:
 * - campaigns.viewAll: everything
 * - campaigns.viewTeam (Manager): campaigns assigned (active) to a team they manage
 * - campaigns.viewAssigned (Agent): campaigns where they are an active agent
 */
export async function campaignAccessWhere(
  actor: Actor,
): Promise<Prisma.CampaignWhereInput> {
  if (can(actor.role, "campaigns.viewAll")) {
    return {};
  }

  if (can(actor.role, "campaigns.viewTeam")) {
    const teamIds = await managedTeamIds(actor);
    return {
      teams: {
        some: { isActive: true, teamId: { in: teamIds } },
      },
    };
  }

  if (can(actor.role, "campaigns.viewAssigned")) {
    return {
      agents: {
        some: { isActive: true, agentId: actor.id },
      },
    };
  }

  throw new AppError("FORBIDDEN", "You cannot view campaigns.");
}

export async function requireCampaignView(actor: Actor, campaignId: string) {
  if (!isUuid(campaignId)) {
    throw new AppError("NOT_FOUND", "Campaign not found.");
  }

  const where = await campaignAccessWhere(actor);
  const campaign = await db.campaign.findFirst({
    where: { AND: [{ id: campaignId }, where] },
  });

  if (!campaign) {
    throw new AppError("NOT_FOUND", "Campaign not found.");
  }

  return campaign;
}

/** Teams an actor may assign to a campaign (for managers: only their teams). */
export async function assignableTeamIds(actor: Actor): Promise<string[]> {
  if (can(actor.role, "campaigns.viewAll")) {
    const teams = await db.team.findMany({
      where: { isActive: true },
      select: { id: true },
    });
    return teams.map((team) => team.id);
  }

  if (can(actor.role, "campaigns.viewTeam")) {
    return managedTeamIds(actor);
  }

  return [];
}

export async function assertCanAssignTeam(
  actor: Actor,
  teamId: string,
): Promise<void> {
  const allowed = await assignableTeamIds(actor);
  if (!allowed.includes(teamId)) {
    throw new AppError("FORBIDDEN", "You cannot assign that team to a campaign.");
  }
}

export async function assertCanAssignAgent(
  actor: Actor,
  agentId: string,
): Promise<{ teamId: string | null }> {
  const agent = await db.user.findUnique({
    where: { id: agentId },
    select: {
      id: true,
      role: true,
      isActive: true,
      teamMembership: {
        select: { teamId: true, team: { select: { isActive: true, managerId: true } } },
      },
    },
  });

  if (!agent || agent.role !== "AGENT") {
    throw new AppError("INVALID", "Choose an active agent.");
  }

  if (!agent.isActive) {
    throw new AppError("INVALID", "This agent is inactive.");
  }

  const teamId = agent.teamMembership?.teamId ?? null;

  if (can(actor.role, "campaigns.viewAll")) {
    return { teamId };
  }

  if (can(actor.role, "campaigns.viewTeam")) {
    if (!teamId || agent.teamMembership?.team.managerId !== actor.id) {
      throw new AppError("FORBIDDEN", "You cannot assign an agent outside your team.");
    }
    return { teamId };
  }

  throw new AppError("FORBIDDEN", "You cannot assign agents to campaigns.");
}

export async function assertTeamActive(teamId: string): Promise<void> {
  if (!isUuid(teamId)) {
    throw new AppError("INVALID", "Choose an active team.");
  }

  const team = await db.team.findUnique({
    where: { id: teamId },
    select: { id: true, isActive: true },
  });

  if (!team || !team.isActive) {
    throw new AppError("INVALID", "Choose an active team.");
  }
}
