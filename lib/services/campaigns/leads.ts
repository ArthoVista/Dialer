import type {
  CampaignLeadStatus,
  LeadPriority,
} from "@/lib/generated/prisma/enums";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/authorization";
import { requirePermission } from "@/lib/auth/authorization";
import { recordAudit } from "@/lib/auth/audit";
import { CAMPAIGN_LEAD_STATUSES } from "@/lib/campaigns/constants";
import { LEAD_PRIORITIES } from "@/lib/leads/constants";
import { leadAccessWhere } from "@/lib/services/leads/access";
import { isUuid, requireCampaignView } from "@/lib/services/campaigns/access";
import { listLeadCandidates, type LeadCandidateQuery } from "@/lib/services/campaigns/campaigns";

export interface CampaignLeadFilters extends LeadCandidateQuery {
  campaignStatus?: string;
  page?: number;
  pageSize?: number;
}

export async function listCampaignLeads(actor: Actor, campaignId: string, filters: CampaignLeadFilters = {}) {
  await requireCampaignView(actor, campaignId);

  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(50, Math.max(5, filters.pageSize ?? 20));

  const where: Parameters<typeof db.campaignLead.findMany>[0] extends never ? never : Record<string, unknown> = {
    campaignId,
    isActive: true,
  };

  if (filters.campaignStatus && CAMPAIGN_LEAD_STATUSES.includes(filters.campaignStatus as CampaignLeadStatus)) {
    (where as Record<string, unknown>).status = filters.campaignStatus;
  }
  if (filters.q) {
    (where as Record<string, unknown>).lead = {
      OR: [
        { fullName: { contains: filters.q, mode: "insensitive" } },
        { phone: { contains: filters.q } },
        { leadNumber: { contains: filters.q, mode: "insensitive" } },
      ],
    };
  }

  const [rows, total] = await Promise.all([
    db.campaignLead.findMany({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      where: where as any,
      orderBy: [{ addedAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        lead: {
          select: {
            id: true,
            leadNumber: true,
            fullName: true,
            phone: true,
            status: true,
            priority: true,
            assignedTo: { select: { id: true, name: true } },
          },
        },
      },
    }),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    db.campaignLead.count({ where: where as any }),
  ]);

  return {
    leads: rows,
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function listCampaignLeadCandidates(
  actor: Actor,
  campaignId: string,
  filters: LeadCandidateQuery = {},
) {
  await requireCampaignView(actor, campaignId);
  const result = await listLeadCandidates(actor, filters);

  const existing = await db.campaignLead.findMany({
    where: { campaignId, isActive: true },
    select: { leadId: true },
  });
  const existingIds = new Set(existing.map((row) => row.leadId));

  return {
    ...result,
    leads: result.leads.map((lead) => ({
      ...lead,
      alreadyInCampaign: existingIds.has(lead.id),
    })),
  };
}

async function campaignRespectDnd(campaignId: string): Promise<boolean> {
  const rule = await db.campaignRule.findUnique({
    where: { campaignId },
    select: { respectDoNotCall: true },
  });
  return rule?.respectDoNotCall ?? true;
}

export async function addCampaignLeads(
  actor: Actor,
  campaignId: string,
  leadIds: string[],
  ipAddress?: string | null,
): Promise<{ added: number; skippedDuplicates: number }> {
  requirePermission(actor, "campaigns.assignLeads");
  const campaign = await requireCampaignView(actor, campaignId);

  if (campaign.status === "ARCHIVED" || campaign.status === "COMPLETED") {
    throw new AppError("CONFLICT", "Completed or archived campaigns cannot take new leads.");
  }

  const unique = [...new Set(leadIds)];
  if (unique.length === 0) {
    throw new AppError("INVALID", "Select at least one lead.");
  }
  if (unique.length > 500) {
    throw new AppError("INVALID", "Add no more than 500 leads at a time.");
  }
  if (unique.some((id) => !isUuid(id))) {
    throw new AppError("INVALID", "One or more selected leads are not available.");
  }

  const scope = await leadAccessWhere(actor);
  const leads = await db.lead.findMany({
    where: { AND: [{ id: { in: unique }, deletedAt: null }, scope] },
    select: { id: true, status: true, fullName: true },
  });

  if (leads.length !== unique.length) {
    throw new AppError("FORBIDDEN", "One or more selected leads are outside your access.");
  }

  const respectDnd = await campaignRespectDnd(campaignId);
  if (respectDnd) {
    const dnd = leads.find((lead) => lead.status === "DND");
    if (dnd) {
      throw new AppError("INVALID", `Do-not-call lead ${dnd.fullName} cannot be added to this campaign.`);
    }
  }

  const existing = await db.campaignLead.findMany({
    where: { campaignId, isActive: true, leadId: { in: unique } },
    select: { leadId: true },
  });
  const existingIds = new Set(existing.map((row) => row.leadId));
  const toAdd = unique.filter((id) => !existingIds.has(id));

  if (toAdd.length > 0) {
    await db.campaignLead.createMany({
      data: toAdd.map((leadId) => ({
        campaignId,
        leadId,
        addedById: actor.id,
      })),
    });
  }

  await recordAudit({
    actorId: actor.id,
    action: "CAMPAIGN_LEAD_ADDED",
    entityType: "campaign",
    entityId: campaignId,
    metadata: { added: toAdd.length, skippedDuplicates: unique.length - toAdd.length },
    ipAddress,
  });

  return { added: toAdd.length, skippedDuplicates: unique.length - toAdd.length };
}

export async function removeCampaignLead(
  actor: Actor,
  campaignLeadId: string,
  ipAddress?: string | null,
): Promise<{ campaignId: string }> {
  requirePermission(actor, "campaigns.assignLeads");

  if (!isUuid(campaignLeadId)) {
    throw new AppError("NOT_FOUND", "Campaign lead not found.");
  }

  const row = await db.campaignLead.findUnique({
    where: { id: campaignLeadId },
    select: { id: true, campaignId: true, leadId: true, isActive: true },
  });

  if (!row || !row.isActive) {
    throw new AppError("NOT_FOUND", "Campaign lead not found.");
  }

  await requireCampaignView(actor, row.campaignId);

  // Soft removal: the CRM lead and campaign history are preserved.
  await db.campaignLead.update({
    where: { id: campaignLeadId },
    data: { isActive: false, removedAt: new Date(), removedById: actor.id },
  });

  await recordAudit({
    actorId: actor.id,
    action: "CAMPAIGN_LEAD_REMOVED",
    entityType: "campaign",
    entityId: row.campaignId,
    metadata: { campaignLeadId, leadId: row.leadId },
    ipAddress,
  });

  return { campaignId: row.campaignId };
}

export async function setCampaignLeadStatus(
  actor: Actor,
  campaignLeadId: string,
  status: CampaignLeadStatus,
  ipAddress?: string | null,
): Promise<{ campaignId: string }> {
  requirePermission(actor, "campaigns.assignLeads");

  if (!CAMPAIGN_LEAD_STATUSES.includes(status)) {
    throw new AppError("INVALID", "Choose a valid campaign lead status.");
  }

  const row = await db.campaignLead.findUnique({
    where: { id: campaignLeadId },
    select: { id: true, campaignId: true, status: true },
  });
  if (!row) throw new AppError("NOT_FOUND", "Campaign lead not found.");

  await requireCampaignView(actor, row.campaignId);

  await db.campaignLead.update({
    where: { id: campaignLeadId },
    data: {
      status,
      completedAt: status === "COMPLETED" ? new Date() : null,
    },
  });

  await recordAudit({
    actorId: actor.id,
    action: "CAMPAIGN_LEAD_STATUS_CHANGED",
    entityType: "campaign",
    entityId: row.campaignId,
    metadata: { campaignLeadId, from: row.status, to: status },
    ipAddress,
  });

  return { campaignId: row.campaignId };
}

export async function setCampaignLeadPriority(
  actor: Actor,
  campaignLeadId: string,
  priority: LeadPriority,
  ipAddress?: string | null,
): Promise<{ campaignId: string }> {
  requirePermission(actor, "campaigns.assignLeads");

  if (!LEAD_PRIORITIES.includes(priority)) {
    throw new AppError("INVALID", "Choose a valid priority.");
  }

  const row = await db.campaignLead.findUnique({
    where: { id: campaignLeadId },
    select: { id: true, campaignId: true },
  });
  if (!row) throw new AppError("NOT_FOUND", "Campaign lead not found.");

  await requireCampaignView(actor, row.campaignId);
  await db.campaignLead.update({ where: { id: campaignLeadId }, data: { priority } });

  await recordAudit({
    actorId: actor.id,
    action: "CAMPAIGN_LEAD_STATUS_CHANGED",
    entityType: "campaign",
    entityId: row.campaignId,
    metadata: { campaignLeadId, priority },
    ipAddress,
  });

  return { campaignId: row.campaignId };
}

export async function getCampaignLeadStats(actor: Actor, campaignId: string) {
  await requireCampaignView(actor, campaignId);

  const grouped = await db.campaignLead.groupBy({
    by: ["status"],
    where: { campaignId, isActive: true },
    _count: { _all: true },
  });

  const byStatus = Object.fromEntries(
    CAMPAIGN_LEAD_STATUSES.map((status) => [status, 0]),
  ) as Record<CampaignLeadStatus, number>;

  for (const row of grouped) {
    byStatus[row.status] = row._count._all;
  }

  const total = Object.values(byStatus).reduce((sum, value) => sum + value, 0);

  return { total, byStatus };
}
