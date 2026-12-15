import type { Prisma } from "@/lib/generated/prisma/client";

import type { Actor } from "@/lib/auth/authorization";
import { can } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { leadAccessWhere, managedTeamIds } from "@/lib/services/leads/access";
import { campaignAccessWhere } from "@/lib/services/campaigns/access";
import { callAccessWhere } from "@/lib/services/telephony/manual-call-service";
import { followUpScopeWhere } from "@/lib/services/followups/access";

/**
 * One scope resolver per report source. Aggregations always run inside
 * these wheres, so a manager's counts can never include another team's
 * rows. Lead scope reuses `leadAccessWhere`; call scope reuses Stage 6
 * `callAccessWhere`; follow-up scope reuses Stage 8 `followUpScopeWhere`.
 */
export interface ReportScopes {
  lead: Prisma.LeadWhereInput;
  call: Prisma.TelephonyCallWhereInput;
  followUp: Prisma.FollowUpWhereInput;
  campaign: Prisma.CampaignWhereInput;
}

export function assertReportsView(actor: Actor): void {
  if (
    !can(actor.role, "reports.viewAll") &&
    !can(actor.role, "reports.viewTeam") &&
    !can(actor.role, "reports.viewSelf")
  ) {
    throw new AppError("FORBIDDEN", "You cannot view reports.");
  }
}

export async function getReportScopes(actor: Actor): Promise<ReportScopes> {
  assertReportsView(actor);
  const [lead, call, followUp, campaign] = await Promise.all([
    leadAccessWhere(actor),
    callAccessWhere(actor),
    followUpScopeWhere(actor),
    campaignAccessWhere(actor),
  ]);
  return { lead, call, followUp, campaign };
}

/**
 * SQL fragment (parameterized) describing the call scope for raw day-bucket
 * queries. `$1..$n` are bound by the caller in the same order.
 */
export interface CallScopeSql {
  clause: string;
  params: unknown[];
}

export async function callScopeSql(actor: Actor): Promise<CallScopeSql> {
  if (can(actor.role, "calls.viewAll")) {
    return { clause: "TRUE", params: [] };
  }
  if (can(actor.role, "calls.viewTeam")) {
    const teamIds = await managedTeamIds(actor);
    if (teamIds.length === 0) {
      return { clause: '"agentId" = $1', params: [actor.id] };
    }
    const members = await db.teamMember.findMany({
      where: { teamId: { in: teamIds } },
      select: { userId: true },
    });
    const memberIds = [...new Set(members.map((m) => m.userId))];
    return {
      clause: '("agentId" = $1 OR "agentId" = ANY($2::uuid[]))',
      params: [actor.id, memberIds],
    };
  }
  return { clause: '"agentId" = $1', params: [actor.id] };
}

export async function leadScopeSql(actor: Actor): Promise<CallScopeSql> {
  if (can(actor.role, "leads.viewAll")) {
    return { clause: "TRUE", params: [] };
  }
  if (can(actor.role, "leads.viewTeam")) {
    const teamIds = await managedTeamIds(actor);
    if (teamIds.length === 0) {
      return { clause: "FALSE", params: [] };
    }
    return { clause: '"assignedTeamId" = ANY($1::uuid[])', params: [teamIds] };
  }
  return { clause: '"assignedToId" = $1', params: [actor.id] };
}
