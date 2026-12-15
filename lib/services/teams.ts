import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/authorization";
import { requirePermission } from "@/lib/auth/authorization";
import { can } from "@/lib/auth/permissions";
import { recordAudit } from "@/lib/auth/audit";

export { listManagerOptions } from "@/lib/services/users";

export interface TeamMemberRow {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
  phone: string;
  isActive: boolean;
  joinedAt: Date;
  lastLoginAt: Date | null;
}

export interface TeamListItem {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  createdAt: Date;
  manager: { id: string; name: string; email: string } | null;
  memberCount: number;
}

export interface TeamDetail extends TeamListItem {
  updatedAt: Date;
  members: TeamMemberRow[];
}

export interface TeamInput {
  name: string;
  description?: string;
  managerId?: string;
}

function canAccessTeam(actor: Actor, team: { managerId: string | null }): boolean {
  if (can(actor.role, "teams.viewAll")) {
    return true;
  }

  return team.managerId === actor.id;
}

function requireTeamAccess(
  actor: Actor,
  team: { managerId: string | null },
): void {
  if (!canAccessTeam(actor, team)) {
    throw new AppError("FORBIDDEN", "You cannot access this team.");
  }
}

function requireTeamManagement(actor: Actor, team: { managerId: string | null }): void {
  if (can(actor.role, "teams.manageAll")) {
    return;
  }

  if (can(actor.role, "teams.manageAssigned") && team.managerId === actor.id) {
    return;
  }

  throw new AppError("FORBIDDEN", "You cannot manage this team.");
}

async function validateManager(managerId: string | null): Promise<void> {
  if (!managerId) {
    return;
  }

  const manager = await db.user.findUnique({
    where: { id: managerId },
    select: { role: true, isActive: true },
  });

  if (!manager || manager.role !== "MANAGER" || !manager.isActive) {
    throw new AppError(
      "INVALID",
      "Choose an active user with the Manager role.",
    );
  }
}

async function assertTeamNameAvailable(
  name: string,
  excludeTeamId?: string,
): Promise<void> {
  const existing = await db.team.findUnique({
    where: { name },
    select: { id: true },
  });

  if (existing && existing.id !== excludeTeamId) {
    throw new AppError("CONFLICT", "A team with this name already exists.");
  }
}

export async function listTeams(actor: Actor): Promise<TeamListItem[]> {
  if (!can(actor.role, "teams.viewAll") && !can(actor.role, "teams.manageAssigned")) {
    throw new AppError("FORBIDDEN", "You cannot view teams.");
  }

  const teams = await db.team.findMany({
    where: can(actor.role, "teams.viewAll") ? {} : { managerId: actor.id },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      description: true,
      isActive: true,
      createdAt: true,
      manager: { select: { id: true, name: true, email: true } },
      _count: { select: { members: true } },
    },
  });

  return teams.map((team) => ({
    id: team.id,
    name: team.name,
    description: team.description,
    isActive: team.isActive,
    createdAt: team.createdAt,
    manager: team.manager,
    memberCount: team._count.members,
  }));
}

export async function getTeamDetail(
  actor: Actor,
  teamId: string,
): Promise<TeamDetail> {
  const team = await db.team.findUnique({
    where: { id: teamId },
    select: {
      id: true,
      name: true,
      description: true,
      isActive: true,
      managerId: true,
      createdAt: true,
      updatedAt: true,
      manager: { select: { id: true, name: true, email: true } },
      members: {
        orderBy: { joinedAt: "asc" },
        select: {
          id: true,
          joinedAt: true,
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              isActive: true,
              lastLoginAt: true,
            },
          },
        },
      },
    },
  });

  if (!team) {
    throw new AppError("NOT_FOUND", "Team not found.");
  }

  requireTeamAccess(actor, team);

  return {
    id: team.id,
    name: team.name,
    description: team.description,
    isActive: team.isActive,
    createdAt: team.createdAt,
    updatedAt: team.updatedAt,
    manager: team.manager,
    memberCount: team.members.length,
    members: team.members.map((member) => ({
      membershipId: member.id,
      userId: member.user.id,
      name: member.user.name,
      email: member.user.email,
      phone: member.user.phone,
      isActive: member.user.isActive,
      joinedAt: member.joinedAt,
      lastLoginAt: member.user.lastLoginAt,
    })),
  };
}

export async function createTeam(
  actor: Actor,
  input: TeamInput,
  ipAddress?: string | null,
): Promise<{ id: string }> {
  requirePermission(actor, "teams.manageAll");

  await assertTeamNameAvailable(input.name);

  const managerId = input.managerId || null;
  await validateManager(managerId);

  const team = await db.team.create({
    data: {
      name: input.name,
      description: input.description || null,
      managerId,
    },
    select: { id: true },
  });

  await recordAudit({
    actorId: actor.id,
    action: "TEAM_CREATED",
    entityType: "team",
    entityId: team.id,
    metadata: { managerId },
    ipAddress,
  });

  return team;
}

export async function updateTeam(
  actor: Actor,
  teamId: string,
  input: TeamInput & { isActive?: boolean },
  ipAddress?: string | null,
): Promise<void> {
  const team = await db.team.findUnique({
    where: { id: teamId },
    select: { id: true, managerId: true, isActive: true, name: true },
  });

  if (!team) {
    throw new AppError("NOT_FOUND", "Team not found.");
  }

  requireTeamManagement(actor, team);

  const canManageAll = can(actor.role, "teams.manageAll");
  const nextManagerId = canManageAll
    ? input.managerId || null
    : team.managerId;

  await assertTeamNameAvailable(input.name, teamId);
  await validateManager(nextManagerId);

  await db.team.update({
    where: { id: teamId },
    data: {
      name: input.name,
      description: input.description || null,
      managerId: nextManagerId,
      isActive: canManageAll ? (input.isActive ?? team.isActive) : team.isActive,
    },
  });

  await recordAudit({
    actorId: actor.id,
    action: "TEAM_UPDATED",
    entityType: "team",
    entityId: teamId,
    ipAddress,
  });

  if (team.managerId !== nextManagerId) {
    await recordAudit({
      actorId: actor.id,
      action: "TEAM_MANAGER_CHANGED",
      entityType: "team",
      entityId: teamId,
      metadata: { from: team.managerId, to: nextManagerId },
      ipAddress,
    });
  }
}

export async function setTeamActive(
  actor: Actor,
  teamId: string,
  isActive: boolean,
  ipAddress?: string | null,
): Promise<void> {
  requirePermission(actor, "teams.manageAll");

  const team = await db.team.findUnique({
    where: { id: teamId },
    select: { id: true, isActive: true },
  });

  if (!team) {
    throw new AppError("NOT_FOUND", "Team not found.");
  }

  await db.team.update({ where: { id: teamId }, data: { isActive } });

  await recordAudit({
    actorId: actor.id,
    action: isActive ? "TEAM_ACTIVATED" : "TEAM_DEACTIVATED",
    entityType: "team",
    entityId: teamId,
    ipAddress,
  });
}

export async function listAssignableAgents(
  actor: Actor,
  teamId: string,
): Promise<Array<{ id: string; name: string; email: string }>> {
  const team = await db.team.findUnique({
    where: { id: teamId },
    select: { managerId: true },
  });

  if (!team) {
    throw new AppError("NOT_FOUND", "Team not found.");
  }

  requireTeamManagement(actor, team);

  return db.user.findMany({
    where: {
      role: "AGENT",
      isActive: true,
      teamMembership: null,
    },
    select: { id: true, name: true, email: true },
    orderBy: { name: "asc" },
  });
}

export async function addTeamMember(
  actor: Actor,
  teamId: string,
  userId: string,
  ipAddress?: string | null,
): Promise<void> {
  const team = await db.team.findUnique({
    where: { id: teamId },
    select: { id: true, managerId: true, isActive: true, name: true },
  });

  if (!team) {
    throw new AppError("NOT_FOUND", "Team not found.");
  }

  requireTeamManagement(actor, team);

  if (!team.isActive) {
    throw new AppError("CONFLICT", "Activate the team before adding agents.");
  }

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, isActive: true, teamMembership: { select: { id: true } } },
  });

  if (!user) {
    throw new AppError("NOT_FOUND", "Agent not found.");
  }

  if (user.role !== "AGENT") {
    throw new AppError("INVALID", "Only agents can be added to a team.");
  }

  if (!user.isActive) {
    throw new AppError("INVALID", "This agent is inactive.");
  }

  if (user.teamMembership) {
    throw new AppError("CONFLICT", "This agent already belongs to a team.");
  }

  await db.teamMember.create({ data: { teamId, userId } });

  await recordAudit({
    actorId: actor.id,
    action: "TEAM_MEMBER_ADDED",
    entityType: "team",
    entityId: teamId,
    metadata: { userId },
    ipAddress,
  });
}

export async function removeTeamMember(
  actor: Actor,
  teamId: string,
  userId: string,
  ipAddress?: string | null,
): Promise<void> {
  const team = await db.team.findUnique({
    where: { id: teamId },
    select: { id: true, managerId: true },
  });

  if (!team) {
    throw new AppError("NOT_FOUND", "Team not found.");
  }

  requireTeamManagement(actor, team);

  const membership = await db.teamMember.findFirst({
    where: { teamId, userId },
    select: { id: true },
  });

  if (!membership) {
    throw new AppError("NOT_FOUND", "This agent is not in the team.");
  }

  await db.teamMember.delete({ where: { id: membership.id } });

  await recordAudit({
    actorId: actor.id,
    action: "TEAM_MEMBER_REMOVED",
    entityType: "team",
    entityId: teamId,
    metadata: { userId },
    ipAddress,
  });
}
