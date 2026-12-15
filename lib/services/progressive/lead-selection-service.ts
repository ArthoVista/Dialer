import type { Prisma } from "@/lib/generated/prisma/client";
import { db } from "@/lib/db";
import { ACTIVE_CALL_STATUSES } from "@/lib/services/telephony/manual-call-service";
import { leadAccessWhere } from "@/lib/services/leads/access";
import type { Actor } from "@/lib/auth/authorization";
import type { ProgressiveRuleView } from "./progressive-rules-service";

const PRIORITY_RANK: Record<string, number> = {
  URGENT: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
};

/** ORDER BY fragment for the selection strategy. */
export function strategyOrderBy(strategy: string): string {
  switch (strategy) {
    case "PRIORITY_FIRST":
      return `CASE cl."priority"::text WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END ASC, cl."addedAt" ASC`;
    case "NEWEST_FIRST":
      return `cl."addedAt" DESC`;
    case "OLDEST_FIRST":
    case "FIFO":
    default:
      return `cl."addedAt" ASC`;
  }
}

export { PRIORITY_RANK };

/**
 * Prisma-level eligibility filter (no locking). The reservation step re-runs
 * this inside a transaction with FOR UPDATE SKIP LOCKED.
 */
export async function eligibleCampaignLeadWhere(
  actor: Actor,
  campaignId: string,
  rule: ProgressiveRuleView,
  now: Date,
): Promise<Prisma.CampaignLeadWhereInput> {
  const leadScope = await leadAccessWhere(actor);
  const retryBefore = new Date(now.getTime() - rule.retryIntervalMinutes * 60_000);
  return {
    campaignId,
    isActive: true,
    removedAt: null,
    status: { in: ["QUEUED", "IN_PROGRESS"] },
    attemptsCount: { lt: rule.maxAttempts },
    OR: [{ lastAttemptAt: null }, { lastAttemptAt: { lte: retryBefore } }],
    lead: {
      AND: [
        leadScope,
        { deletedAt: null },
        ...(rule.respectDoNotCall ? [{ status: { not: "DND" as const } }] : []),
        {
          OR: [{ nextFollowUpAt: null }, { nextFollowUpAt: { lte: now } }],
        },
      ],
    },
    reservations: { none: { status: "ACTIVE" } },
  };
}

/** Non-locking preview of the next eligible lead (display only). */
export async function findNextEligibleCampaignLead(
  actor: Actor,
  campaignId: string,
  rule: ProgressiveRuleView,
  now: Date = new Date(),
) {
  const where = await eligibleCampaignLeadWhere(actor, campaignId, rule, now);
  const orderBy: Prisma.CampaignLeadOrderByWithRelationInput =
    rule.selectionStrategy === "PRIORITY_FIRST"
      ? { priority: "desc" }
      : rule.selectionStrategy === "NEWEST_FIRST"
        ? { addedAt: "desc" }
        : { addedAt: "asc" };
  const rows = await db.campaignLead.findMany({
    where,
    orderBy,
    take: 5,
    select: { id: true, attemptsCount: true, lastAttemptAt: true },
  });
  for (const row of rows) {
    const activeCall = await db.telephonyCall.findFirst({
      where: {
        campaignId,
        leadId: (
          await db.campaignLead.findUniqueOrThrow({
            where: { id: row.id },
            select: { leadId: true },
          })
        ).leadId,
        status: { in: [...ACTIVE_CALL_STATUSES] },
      },
      select: { id: true },
    });
    if (!activeCall) return row;
  }
  return null;
}
