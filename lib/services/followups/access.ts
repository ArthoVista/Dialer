import type { Prisma } from "@/lib/generated/prisma/client";

import { requirePermission, type Actor } from "@/lib/auth/authorization";
import { can } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { managedTeamIds } from "@/lib/services/leads/access";

/**
 * Follow-up scope, applied in every follow-up query before any aggregation.
 * A follow-up copies its owner/team from the lead assignment when created,
 * so scope follows those persisted fields. Agents see only their own
 * follow-ups; managers their managed teams' follow-ups (owned by a team
 * member, or tagged with a managed team); admins see all.
 */
export async function followUpScopeWhere(
  actor: Actor,
): Promise<Prisma.FollowUpWhereInput> {
  if (can(actor.role, "followups.viewAll")) {
    return {};
  }
  if (can(actor.role, "followups.viewTeam")) {
    const teamIds = await managedTeamIds(actor);
    if (teamIds.length === 0) {
      return { agentId: actor.id };
    }
    const members = await db.teamMember.findMany({
      where: { teamId: { in: teamIds } },
      select: { userId: true },
    });
    const memberIds = [...new Set(members.map((m) => m.userId))];
    return {
      OR: [
        { agentId: actor.id },
        { agentId: { in: memberIds } },
        { teamId: { in: teamIds } },
      ],
    };
  }
  if (can(actor.role, "followups.viewOwn")) {
    return { agentId: actor.id };
  }
  throw new AppError("FORBIDDEN", "You cannot view follow-ups.");
}

export function assertFollowUpManage(actor: Actor): void {
  requirePermission(actor, "followups.manage");
}

/** Load one follow-up inside the actor's scope, or NOT_FOUND (no IDOR leak). */
export async function requireFollowUpView(actor: Actor, followUpId: string) {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      followUpId,
    )
  ) {
    throw new AppError("NOT_FOUND", "Follow-up not found.");
  }
  const scope = await followUpScopeWhere(actor);
  const followUp = await db.followUp.findFirst({
    where: { AND: [{ id: followUpId }, scope] },
  });
  if (!followUp) {
    throw new AppError("NOT_FOUND", "Follow-up not found.");
  }
  return followUp;
}
