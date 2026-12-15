import type { LeadStatus } from "@/lib/generated/prisma/enums";
import { db } from "@/lib/db";
import type { Actor } from "@/lib/auth/authorization";
import { leadAccessWhere } from "@/lib/services/leads/access";
import { LEAD_STATUS_LABELS } from "@/lib/leads/constants";

export interface LeadDashboardStats {
  total: number;
  newLeads: number;
  interested: number;
  followUpPending: number;
  byStatus: Array<{ status: LeadStatus; label: string; count: number }>;
  bySource: Array<{ id: string; name: string; count: number }>;
}

export async function getLeadDashboardStats(
  actor: Actor,
): Promise<LeadDashboardStats> {
  const scope = await leadAccessWhere(actor);
  const where = { AND: [{ deletedAt: null }, scope] };

  const [total, newLeads, interested, followUpPending, statusGroups, sourceGroups, sources] =
    await Promise.all([
      db.lead.count({ where }),
      db.lead.count({ where: { AND: [where, { status: "NEW" }] } }),
      db.lead.count({ where: { AND: [where, { status: "INTERESTED" }] } }),
      db.lead.count({
        where: {
          AND: [where, { status: { in: ["FOLLOW_UP", "CALLBACK"] } }],
        },
      }),
      db.lead.groupBy({
        by: ["status"],
        where,
        _count: { _all: true },
      }),
      db.lead.groupBy({
        by: ["sourceId"],
        where,
        _count: { _all: true },
      }),
      db.leadSource.findMany({
        select: { id: true, name: true },
      }),
    ]);

  const sourceNames = new Map(sources.map((source) => [source.id, source.name]));

  return {
    total,
    newLeads,
    interested,
    followUpPending,
    byStatus: statusGroups
      .map((group) => ({
        status: group.status,
        label: LEAD_STATUS_LABELS[group.status],
        count: group._count._all,
      }))
      .sort((a, b) => b.count - a.count),
    bySource: sourceGroups
      .map((group) => ({
        id: group.sourceId,
        name: sourceNames.get(group.sourceId) ?? "Unknown",
        count: group._count._all,
      }))
      .sort((a, b) => b.count - a.count),
  };
}
