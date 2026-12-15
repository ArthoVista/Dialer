import type { Prisma } from "@/lib/generated/prisma/client";
import type { LeadStatus } from "@/lib/generated/prisma/enums";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/authorization";
import { can } from "@/lib/auth/permissions";
import { AGENT_ALLOWED_STATUSES } from "@/lib/leads/constants";

/**
 * Ownership is applied here, in every lead query. A page or server action must
 * never filter lead rows after they leave the database.
 */
export async function leadAccessWhere(
  actor: Actor,
): Promise<Prisma.LeadWhereInput> {
  if (can(actor.role, "leads.viewAll")) {
    return {};
  }

  if (can(actor.role, "leads.viewTeam")) {
    const teams = await db.team.findMany({
      where: { managerId: actor.id },
      select: { id: true },
    });

    if (teams.length === 0) {
      return { id: { in: [] } };
    }

    return { assignedTeamId: { in: teams.map((team) => team.id) } };
  }

  if (can(actor.role, "leads.viewAssigned")) {
    return { assignedToId: actor.id };
  }

  throw new AppError("FORBIDDEN", "You cannot view leads.");
}

export async function managedTeamIds(actor: Actor): Promise<string[]> {
  if (can(actor.role, "leads.viewAll")) {
    const teams = await db.team.findMany({
      where: { isActive: true },
      select: { id: true },
    });
    return teams.map((team) => team.id);
  }

  const teams = await db.team.findMany({
    where: { managerId: actor.id, isActive: true },
    select: { id: true },
  });
  return teams.map((team) => team.id);
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

export async function requireLeadView(actor: Actor, leadId: string) {
  if (!isUuid(leadId)) {
    throw new AppError("NOT_FOUND", "Lead not found.");
  }

  const where = await leadAccessWhere(actor);
  const lead = await db.lead.findFirst({
    where: { AND: [{ id: leadId }, where] },
  });

  if (!lead) {
    // Do not reveal whether the lead exists outside the actor's scope.
    throw new AppError("NOT_FOUND", "Lead not found.");
  }

  return lead;
}

export function assertAgentStatusAllowed(
  actor: Actor,
  status: LeadStatus,
): void {
  if (
    can(actor.role, "leads.edit") ||
    can(actor.role, "leads.assign")
  ) {
    return;
  }

  if (!AGENT_ALLOWED_STATUSES.includes(status)) {
    throw new AppError(
      "FORBIDDEN",
      "Only a manager or admin can mark a lead converted or lost.",
    );
  }
}
