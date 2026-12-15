import type { Prisma } from "@/lib/generated/prisma/client";
import type {
  CampaignPriority,
  CampaignStatus,
  CampaignType,
  LeadPriorityMode,
} from "@/lib/generated/prisma/enums";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/authorization";
import { requirePermission } from "@/lib/auth/authorization";
import { can } from "@/lib/auth/permissions";
import { recordAudit } from "@/lib/auth/audit";
import {
  DEFAULT_TIMEZONE,
  canTransition,
} from "@/lib/campaigns/constants";
import { leadAccessWhere } from "@/lib/services/leads/access";
import {
  assertCanAssignAgent,
  assertCanAssignTeam,
  assertTeamActive,
  campaignAccessWhere,
  isUuid,
  requireCampaignView,
} from "@/lib/services/campaigns/access";
import { isValidTimezone } from "@/lib/validation/campaigns";

export interface ScheduleDayInput {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  isEnabled: boolean;
  timezone?: string;
}

export interface RulesInput {
  maxAttempts: number;
  retryIntervalMinutes: number;
  leadPriorityMode: LeadPriorityMode;
  allowCallbacks: boolean;
  allowFollowUps: boolean;
  respectDoNotCall: boolean;
  timezone: string;
}

export interface CampaignBasicInput {
  name: string;
  campaignCode: string;
  description?: string;
  objective?: string;
  campaignType: CampaignType;
  priority: CampaignPriority;
  startDate?: string;
  endDate?: string;
  timezone?: string;
}

export interface CreateCampaignInput extends CampaignBasicInput {
  leadIds?: string[];
  teamIds?: string[];
  agentIds?: string[];
  rules?: RulesInput;
  schedule?: ScheduleDayInput[];
  status?: "DRAFT" | "SCHEDULED";
}

export interface CampaignListQuery {
  q?: string;
  status?: CampaignStatus;
  type?: CampaignType;
  priority?: CampaignPriority;
  from?: string;
  to?: string;
  sort?: "createdAt" | "updatedAt" | "name" | "status" | "startDate" | "endDate";
  direction?: "asc" | "desc";
  page?: number;
  pageSize?: number;
}

export const DEFAULT_RULES: RulesInput = {
  maxAttempts: 3,
  retryIntervalMinutes: 60,
  leadPriorityMode: "FIFO",
  allowCallbacks: true,
  allowFollowUps: true,
  respectDoNotCall: true,
  timezone: DEFAULT_TIMEZONE,
};

export function defaultSchedule(timezone = DEFAULT_TIMEZONE): ScheduleDayInput[] {
  return Array.from({ length: 7 }, (_, dayOfWeek) => ({
    dayOfWeek,
    startTime: "09:00",
    endTime: "18:00",
    isEnabled: dayOfWeek < 5,
    timezone,
  }));
}

function toDate(value: string | undefined, label: string): Date | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new AppError("INVALID", `Choose a valid ${label}.`);
  }
  return date;
}

function assertRules(input: RulesInput): void {
  if (!Number.isInteger(input.maxAttempts) || input.maxAttempts < 1 || input.maxAttempts > 20) {
    throw new AppError("INVALID", "Maximum attempts must be between 1 and 20.");
  }
  if (
    !Number.isInteger(input.retryIntervalMinutes) ||
    input.retryIntervalMinutes < 1 ||
    input.retryIntervalMinutes > 10080
  ) {
    throw new AppError("INVALID", "Retry interval must be between 1 and 10080 minutes.");
  }
  if (!["FIFO", "PRIORITY_FIRST", "RECENT_FIRST"].includes(input.leadPriorityMode)) {
    throw new AppError("INVALID", "Choose a valid lead priority mode.");
  }
  if (!isValidTimezone(input.timezone)) {
    throw new AppError("INVALID", "Choose a valid timezone.");
  }
}

function assertSchedule(days: ScheduleDayInput[]): void {
  const byDay = new Map<number, ScheduleDayInput>();
  for (const day of days) {
    if (!Number.isInteger(day.dayOfWeek) || day.dayOfWeek < 0 || day.dayOfWeek > 6) {
      throw new AppError("INVALID", "Choose a valid day of the week.");
    }
    if (byDay.has(day.dayOfWeek)) {
      throw new AppError("INVALID", "Each day can appear only once in the schedule.");
    }
    byDay.set(day.dayOfWeek, day);

    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(day.startTime) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(day.endTime)) {
      throw new AppError("INVALID", "Schedule times must use HH:mm format.");
    }
    if (day.isEnabled && day.endTime <= day.startTime) {
      throw new AppError("INVALID", "Schedule end time must be later than start time.");
    }
    if (day.timezone && !isValidTimezone(day.timezone)) {
      throw new AppError("INVALID", "Choose a valid timezone.");
    }
  }
}

async function assertCampaignCodeAvailable(code: string, excludeId?: string): Promise<void> {
  const existing = await db.campaign.findUnique({
    where: { campaignCode: code },
    select: { id: true },
  });
  if (existing && existing.id !== excludeId) {
    throw new AppError("CONFLICT", "A campaign with this code already exists.");
  }
}

/** Validate lead ids against CRM scope; DND excluded when respectDoNotCall. */
async function validateLeadIds(
  actor: Actor,
  leadIds: string[],
  respectDoNotCall: boolean,
): Promise<string[]> {
  const unique = [...new Set(leadIds)];
  if (unique.length === 0) return [];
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

  if (respectDoNotCall) {
    const dnd = leads.find((lead) => lead.status === "DND");
    if (dnd) {
      throw new AppError("INVALID", `Do-not-call lead ${dnd.fullName} cannot be added to this campaign.`);
    }
  }

  return unique;
}

async function validateTeamIds(actor: Actor, teamIds: string[]): Promise<string[]> {
  const unique = [...new Set(teamIds)];
  for (const teamId of unique) {
    await assertTeamActive(teamId);
    await assertCanAssignTeam(actor, teamId);
  }
  return unique;
}

async function validateAgentIds(actor: Actor, agentIds: string[]): Promise<string[]> {
  const unique = [...new Set(agentIds)];
  for (const agentId of unique) {
    if (!isUuid(agentId)) throw new AppError("INVALID", "Choose an active agent.");
    await assertCanAssignAgent(actor, agentId);
  }
  return unique;
}

export async function createCampaign(
  actor: Actor,
  input: CreateCampaignInput,
  ipAddress?: string | null,
): Promise<{ id: string; campaignCode: string; status: CampaignStatus }> {
  requirePermission(actor, "campaigns.create");

  const code = input.campaignCode.trim().toUpperCase();
  await assertCampaignCodeAvailable(code);

  const timezone = input.timezone ?? DEFAULT_TIMEZONE;
  if (!isValidTimezone(timezone)) {
    throw new AppError("INVALID", "Choose a valid timezone.");
  }

  const startDate = toDate(input.startDate, "start date");
  const endDate = toDate(input.endDate, "end date");
  if (startDate && endDate && endDate < startDate) {
    throw new AppError("INVALID", "End date must be on or after the start date.");
  }

  const rules = input.rules ?? { ...DEFAULT_RULES, timezone };
  assertRules(rules);
  const schedule = input.schedule ?? defaultSchedule(timezone);
  assertSchedule(schedule);

  const leadIds = await validateLeadIds(actor, input.leadIds ?? [], rules.respectDoNotCall);
  const teamIds = await validateTeamIds(actor, input.teamIds ?? []);
  const agentIds = await validateAgentIds(actor, input.agentIds ?? []);

  const status: CampaignStatus =
    (input.status ?? "DRAFT") === "SCHEDULED" ? "SCHEDULED" : "DRAFT";

  let created: { id: string; campaignCode: string; status: CampaignStatus };

  try {
    created = await db.$transaction(async (tx) => {
      const campaign = await tx.campaign.create({
        data: {
          name: input.name.trim(),
          campaignCode: code,
          description: input.description || null,
          objective: input.objective || null,
          campaignType: input.campaignType,
          status,
          priority: input.priority,
          startDate,
          endDate,
          timezone,
          createdById: actor.id,
        },
        select: { id: true, campaignCode: true, status: true },
      });

      await tx.campaignRule.create({
        data: {
          campaignId: campaign.id,
          maxAttempts: rules.maxAttempts,
          retryIntervalMinutes: rules.retryIntervalMinutes,
          leadPriorityMode: rules.leadPriorityMode,
          allowCallbacks: rules.allowCallbacks,
          allowFollowUps: rules.allowFollowUps,
          respectDoNotCall: rules.respectDoNotCall,
          timezone: rules.timezone,
        },
      });

      if (schedule.length > 0) {
        await tx.campaignSchedule.createMany({
          data: schedule.map((day) => ({
            campaignId: campaign.id,
            dayOfWeek: day.dayOfWeek,
            startTime: day.startTime,
            endTime: day.endTime,
            isEnabled: day.isEnabled,
            timezone: day.timezone ?? rules.timezone,
          })),
        });
      }

      if (teamIds.length > 0) {
        await tx.campaignTeam.createMany({
          data: teamIds.map((teamId) => ({
            campaignId: campaign.id,
            teamId,
            assignedById: actor.id,
          })),
        });
      }

      if (agentIds.length > 0) {
        await tx.campaignAgent.createMany({
          data: agentIds.map((agentId) => ({
            campaignId: campaign.id,
            agentId,
            assignedById: actor.id,
          })),
        });
      }

      if (leadIds.length > 0) {
        await tx.campaignLead.createMany({
          data: leadIds.map((leadId) => ({
            campaignId: campaign.id,
            leadId,
            addedById: actor.id,
          })),
        });
      }

      return campaign;
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("CONFLICT", "The campaign could not be created. Check the campaign code.");
  }

  await recordAudit({
    actorId: actor.id,
    action: "CAMPAIGN_CREATED",
    entityType: "campaign",
    entityId: created.id,
    metadata: {
      campaignCode: created.campaignCode,
      leadCount: leadIds.length,
      teamCount: teamIds.length,
      agentCount: agentIds.length,
    },
    ipAddress,
  });

  if (status === "SCHEDULED") {
    await recordAudit({
      actorId: actor.id,
      action: "CAMPAIGN_SCHEDULED",
      entityType: "campaign",
      entityId: created.id,
      metadata: { campaignCode: created.campaignCode },
      ipAddress,
    });
  }

  return created;
}

export async function updateCampaign(
  actor: Actor,
  campaignId: string,
  input: CampaignBasicInput,
  ipAddress?: string | null,
): Promise<void> {
  requirePermission(actor, "campaigns.edit");
  const campaign = await requireCampaignView(actor, campaignId);

  if (campaign.status === "ARCHIVED" || campaign.status === "COMPLETED") {
    throw new AppError("CONFLICT", "Completed or archived campaigns cannot be edited.");
  }

  const code = input.campaignCode.trim().toUpperCase();
  await assertCampaignCodeAvailable(code, campaignId);

  const timezone = input.timezone ?? campaign.timezone;
  if (!isValidTimezone(timezone)) {
    throw new AppError("INVALID", "Choose a valid timezone.");
  }

  const startDate = toDate(input.startDate, "start date");
  const endDate = toDate(input.endDate, "end date");
  if (startDate && endDate && endDate < startDate) {
    throw new AppError("INVALID", "End date must be on or after the start date.");
  }

  await db.campaign.update({
    where: { id: campaignId },
    data: {
      name: input.name.trim(),
      campaignCode: code,
      description: input.description || null,
      objective: input.objective || null,
      campaignType: input.campaignType,
      priority: input.priority,
      startDate,
      endDate,
      timezone,
    },
  });

  await recordAudit({
    actorId: actor.id,
    action: "CAMPAIGN_UPDATED",
    entityType: "campaign",
    entityId: campaignId,
    metadata: { campaignCode: code },
    ipAddress,
  });
}

async function assertActivationReady(campaignId: string): Promise<void> {
  const [eligibleLeads, teams, agents] = await Promise.all([
    db.campaignLead.count({
      where: {
        campaignId,
        isActive: true,
        status: { in: ["QUEUED", "IN_PROGRESS"] },
      },
    }),
    db.campaignTeam.count({ where: { campaignId, isActive: true } }),
    db.campaignAgent.count({ where: { campaignId, isActive: true } }),
  ]);

  if (eligibleLeads === 0) {
    throw new AppError(
      "CONFLICT",
      "Add at least one eligible lead before activating this campaign.",
    );
  }

  if (teams === 0 && agents === 0) {
    throw new AppError(
      "CONFLICT",
      "Assign at least one team or agent before activating this campaign.",
    );
  }
}

const AUDIT_BY_TARGET: Partial<Record<CampaignStatus, "CAMPAIGN_SCHEDULED" | "CAMPAIGN_ACTIVATED" | "CAMPAIGN_PAUSED" | "CAMPAIGN_COMPLETED" | "CAMPAIGN_ARCHIVED">> = {
  SCHEDULED: "CAMPAIGN_SCHEDULED",
  ACTIVE: "CAMPAIGN_ACTIVATED",
  PAUSED: "CAMPAIGN_PAUSED",
  COMPLETED: "CAMPAIGN_COMPLETED",
  ARCHIVED: "CAMPAIGN_ARCHIVED",
};

export async function transitionCampaign(
  actor: Actor,
  campaignId: string,
  target: CampaignStatus,
  ipAddress?: string | null,
): Promise<{ status: CampaignStatus }> {
  requirePermission(actor, "campaigns.activate");
  const campaign = await requireCampaignView(actor, campaignId);

  if (!canTransition(campaign.status, target)) {
    throw new AppError(
      "CONFLICT",
      `You cannot move a ${campaign.status.toLowerCase()} campaign to ${target.toLowerCase()}.`,
    );
  }

  if (target === "ACTIVE") {
    await assertActivationReady(campaignId);
  }

  await db.campaign.update({
    where: { id: campaignId },
    data: {
      status: target,
      archivedAt: target === "ARCHIVED" ? new Date() : campaign.archivedAt,
    },
  });

  const auditAction = AUDIT_BY_TARGET[target];
  if (auditAction) {
    await recordAudit({
      actorId: actor.id,
      action: auditAction,
      entityType: "campaign",
      entityId: campaignId,
      metadata: { from: campaign.status, to: target },
      ipAddress,
    });
  }

  return { status: target };
}

export async function listCampaigns(actor: Actor, query: CampaignListQuery = {}) {
  const scope = await campaignAccessWhere(actor);
  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(50, Math.max(5, query.pageSize ?? 10));
  const clauses: Prisma.CampaignWhereInput[] = [scope];

  if (query.q) {
    clauses.push({
      OR: [
        { name: { contains: query.q, mode: "insensitive" } },
        { campaignCode: { contains: query.q, mode: "insensitive" } },
        { description: { contains: query.q, mode: "insensitive" } },
      ],
    });
  }
  if (query.status) clauses.push({ status: query.status });
  if (query.type) clauses.push({ campaignType: query.type });
  if (query.priority) clauses.push({ priority: query.priority });

  const from = toDate(query.from, "start date");
  const to = toDate(query.to, "end date");
  if (from) clauses.push({ startDate: { gte: from } });
  if (to) {
    const end = new Date(to);
    end.setHours(23, 59, 59, 999);
    clauses.push({ startDate: { lte: end } });
  }

  const where: Prisma.CampaignWhereInput = { AND: clauses };
  const sort = query.sort ?? "createdAt";
  const direction = query.direction ?? "desc";

  const [rows, total, scopeTotal] = await Promise.all([
    db.campaign.findMany({
      where,
      orderBy: [{ [sort]: direction }, { id: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        name: true,
        campaignCode: true,
        campaignType: true,
        status: true,
        priority: true,
        startDate: true,
        endDate: true,
        timezone: true,
        createdAt: true,
        createdBy: { select: { id: true, name: true } },
        teams: {
          where: { isActive: true },
          select: { team: { select: { id: true, name: true } } },
        },
        agents: {
          where: { isActive: true },
          select: { agent: { select: { id: true, name: true } } },
        },
        _count: {
          select: {
            leads: { where: { isActive: true } },
          },
        },
      },
    }),
    db.campaign.count({ where }),
    db.campaign.count({ where: scope }),
  ]);

  const countsWhere: Prisma.CampaignWhereInput = { AND: [scope] };
  const [activeCount, pausedCount, draftCount] = await Promise.all([
    db.campaign.count({ where: { AND: [countsWhere, { status: "ACTIVE" }] } }),
    db.campaign.count({ where: { AND: [countsWhere, { status: "PAUSED" }] } }),
    db.campaign.count({ where: { AND: [countsWhere, { status: "DRAFT" }] } }),
  ]);

  return {
    campaigns: rows.map((row) => ({
      id: row.id,
      name: row.name,
      campaignCode: row.campaignCode,
      campaignType: row.campaignType,
      status: row.status,
      priority: row.priority,
      startDate: row.startDate,
      endDate: row.endDate,
      timezone: row.timezone,
      createdAt: row.createdAt,
      createdBy: row.createdBy,
      teams: row.teams.map((entry) => entry.team),
      agents: row.agents.map((entry) => entry.agent),
      leadCount: row._count.leads,
    })),
    total,
    scopeTotal,
    counts: { active: activeCount, paused: pausedCount, draft: draftCount },
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function getCampaignDetail(actor: Actor, campaignId: string) {
  const campaign = await db.campaign.findFirst({
    where: { AND: [{ id: campaignId }, await campaignAccessWhere(actor)] },
    include: {
      createdBy: { select: { id: true, name: true, email: true } },
      teams: {
        where: { isActive: true },
        include: {
          team: {
            select: {
              id: true,
              name: true,
              isActive: true,
              manager: { select: { id: true, name: true } },
              _count: { select: { members: true } },
            },
          },
        },
        orderBy: { assignedAt: "asc" },
      },
      agents: {
        where: { isActive: true },
        include: {
          agent: {
            select: {
              id: true,
              name: true,
              email: true,
              isActive: true,
              presence: { select: { status: true } },
              teamMembership: { select: { teamId: true, team: { select: { name: true } } } },
            },
          },
        },
        orderBy: { assignedAt: "asc" },
      },
      rules: true,
      schedules: { orderBy: { dayOfWeek: "asc" } },
      scripts: { orderBy: { version: "desc" } },
    },
  });

  if (!campaign) {
    throw new AppError("NOT_FOUND", "Campaign not found.");
  }

  const agentCanEdit = can(actor.role, "campaigns.edit");

  return {
    ...campaign,
    scripts: agentCanEdit
      ? campaign.scripts
      : campaign.scripts.filter((script) => script.isActive),
  };
}

export async function getCampaignDashboardStats(actor: Actor) {
  const scope = await campaignAccessWhere(actor);

  const [active, scheduled, totalCampaignLeads, byStatus] = await Promise.all([
    db.campaign.count({ where: { AND: [scope, { status: "ACTIVE" }] } }),
    db.campaign.count({ where: { AND: [scope, { status: "SCHEDULED" }] } }),
    db.campaignLead.count({
      where: { isActive: true, campaign: scope },
    }),
    db.campaign.groupBy({
      by: ["status"],
      where: scope,
      _count: { _all: true },
    }),
  ]);

  return {
    active,
    scheduled,
    totalCampaignLeads,
    byStatus: byStatus
      .map((row) => ({ status: row.status, count: row._count._all }))
      .sort((a, b) => b.count - a.count),
  };
}

export async function getCampaignWizardOptions(actor: Actor) {
  const teamIds = can(actor.role, "campaigns.viewAll")
    ? undefined
    : await (async () => {
        const { assignableTeamIds } = await import("@/lib/services/campaigns/access");
        return assignableTeamIds(actor);
      })();

  const [teams, agents] = await Promise.all([
    db.team.findMany({
      where: {
        isActive: true,
        ...(teamIds ? { id: { in: teamIds } } : {}),
      },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    db.user.findMany({
      where: {
        role: "AGENT",
        isActive: true,
        ...(teamIds
          ? { teamMembership: { is: { teamId: { in: teamIds }, team: { isActive: true } } } }
          : { teamMembership: { is: { team: { isActive: true } } } }),
      },
      select: {
        id: true,
        name: true,
        email: true,
        presence: { select: { status: true } },
        teamMembership: { select: { teamId: true } },
      },
      orderBy: { name: "asc" },
    }),
  ]);

  const [sources, tags] = await Promise.all([
    db.leadSource.findMany({
      where: { isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    db.leadTag.findMany({
      where: { isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);

  return {
    teams,
    agents: agents
      .filter((agent) => agent.teamMembership)
      .map((agent) => ({
        id: agent.id,
        name: agent.name,
        email: agent.email,
        teamId: agent.teamMembership!.teamId,
        presenceStatus: agent.presence?.status ?? "OFFLINE",
      })),
    sources,
    tags,
  };
}

export interface LeadCandidateQuery {
  q?: string;
  status?: string;
  sourceId?: string;
  priority?: string;
  city?: string;
  tagId?: string;
  page?: number;
  pageSize?: number;
  excludeDnd?: boolean;
}

export async function listLeadCandidates(actor: Actor, query: LeadCandidateQuery = {}) {
  const scope = await leadAccessWhere(actor);
  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(50, Math.max(5, query.pageSize ?? 20));
  const clauses: Prisma.LeadWhereInput[] = [{ deletedAt: null }, scope];

  if (query.excludeDnd !== false) {
    clauses.push({ status: { not: "DND" } });
  }
  if (query.q) {
    clauses.push({
      OR: [
        { fullName: { contains: query.q, mode: "insensitive" } },
        { phone: { contains: query.q } },
        { email: { contains: query.q, mode: "insensitive" } },
        { companyName: { contains: query.q, mode: "insensitive" } },
        { leadNumber: { contains: query.q, mode: "insensitive" } },
      ],
    });
  }
  if (query.status && query.status !== "ALL") {
    const valid = ["NEW","CONTACTED","INTERESTED","NOT_INTERESTED","CALLBACK","FOLLOW_UP","CONVERTED","LOST","DND"];
    if (valid.includes(query.status)) {
      clauses.push({ status: query.status as never });
    }
  }
  if (query.sourceId) clauses.push({ sourceId: query.sourceId });
  if (query.priority && query.priority !== "ALL") {
    if (["LOW","MEDIUM","HIGH","URGENT"].includes(query.priority)) {
      clauses.push({ priority: query.priority as never });
    }
  }
  if (query.city) clauses.push({ city: { contains: query.city, mode: "insensitive" } });
  if (query.tagId) clauses.push({ tags: { some: { tagId: query.tagId } } });

  const where: Prisma.LeadWhereInput = { AND: clauses };

  const [rows, total] = await Promise.all([
    db.lead.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        leadNumber: true,
        fullName: true,
        phone: true,
        city: true,
        status: true,
        priority: true,
        source: { select: { id: true, name: true } },
        assignedTo: { select: { id: true, name: true } },
      },
    }),
    db.lead.count({ where }),
  ]);

  return { leads: rows, total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function resolveMatchingLeadIds(actor: Actor, query: LeadCandidateQuery): Promise<string[]> {
  const scope = await leadAccessWhere(actor);
  const clauses: Prisma.LeadWhereInput[] = [{ deletedAt: null }, scope];
  if (query.excludeDnd !== false) clauses.push({ status: { not: "DND" } });
  if (query.q) {
    clauses.push({
      OR: [
        { fullName: { contains: query.q, mode: "insensitive" } },
        { phone: { contains: query.q } },
        { email: { contains: query.q, mode: "insensitive" } },
        { companyName: { contains: query.q, mode: "insensitive" } },
        { leadNumber: { contains: query.q, mode: "insensitive" } },
      ],
    });
  }
  if (query.status && query.status !== "ALL") {
    const valid = ["NEW","CONTACTED","INTERESTED","NOT_INTERESTED","CALLBACK","FOLLOW_UP","CONVERTED","LOST","DND"];
    if (valid.includes(query.status)) clauses.push({ status: query.status as never });
  }
  if (query.sourceId) clauses.push({ sourceId: query.sourceId });
  if (query.priority && query.priority !== "ALL") {
    if (["LOW","MEDIUM","HIGH","URGENT"].includes(query.priority)) {
      clauses.push({ priority: query.priority as never });
    }
  }
  if (query.city) clauses.push({ city: { contains: query.city, mode: "insensitive" } });
  if (query.tagId) clauses.push({ tags: { some: { tagId: query.tagId } } });

  const rows = await db.lead.findMany({
    where: { AND: clauses },
    select: { id: true },
    take: 500,
  });
  return rows.map((row) => row.id);
}

export async function updateRulesAndSchedule(
  actor: Actor,
  campaignId: string,
  rules: RulesInput,
  schedule: ScheduleDayInput[],
  ipAddress?: string | null,
): Promise<void> {
  requirePermission(actor, "campaigns.manageRules");
  const campaign = await requireCampaignView(actor, campaignId);

  if (campaign.status === "ARCHIVED" || campaign.status === "COMPLETED") {
    throw new AppError("CONFLICT", "Completed or archived campaigns cannot be configured.");
  }

  assertRules(rules);
  assertSchedule(schedule);

  if (rules.respectDoNotCall) {
    const dnd = await db.campaignLead.findFirst({
      where: {
        campaignId,
        isActive: true,
        status: { notIn: ["EXCLUDED"] },
        lead: { status: "DND" },
      },
      select: { id: true },
    });
    if (dnd) {
      throw new AppError(
        "CONFLICT",
        "This campaign contains a do-not-call lead. Exclude or remove it before enabling DND respect.",
      );
    }
  }

  await db.$transaction(async (tx) => {
    await tx.campaignRule.upsert({
      where: { campaignId },
      create: {
        campaignId,
        maxAttempts: rules.maxAttempts,
        retryIntervalMinutes: rules.retryIntervalMinutes,
        leadPriorityMode: rules.leadPriorityMode,
        allowCallbacks: rules.allowCallbacks,
        allowFollowUps: rules.allowFollowUps,
        respectDoNotCall: rules.respectDoNotCall,
        timezone: rules.timezone,
      },
      update: {
        maxAttempts: rules.maxAttempts,
        retryIntervalMinutes: rules.retryIntervalMinutes,
        leadPriorityMode: rules.leadPriorityMode,
        allowCallbacks: rules.allowCallbacks,
        allowFollowUps: rules.allowFollowUps,
        respectDoNotCall: rules.respectDoNotCall,
        timezone: rules.timezone,
      },
    });

    await tx.campaignSchedule.deleteMany({ where: { campaignId } });
    if (schedule.length > 0) {
      await tx.campaignSchedule.createMany({
        data: schedule.map((day) => ({
          campaignId,
          dayOfWeek: day.dayOfWeek,
          startTime: day.startTime,
          endTime: day.endTime,
          isEnabled: day.isEnabled,
          timezone: day.timezone ?? rules.timezone,
        })),
      });
    }
  });

  await recordAudit({
    actorId: actor.id,
    action: "CAMPAIGN_RULES_UPDATED",
    entityType: "campaign",
    entityId: campaignId,
    metadata: { maxAttempts: rules.maxAttempts, retryIntervalMinutes: rules.retryIntervalMinutes },
    ipAddress,
  });
  await recordAudit({
    actorId: actor.id,
    action: "CAMPAIGN_SCHEDULE_UPDATED",
    entityType: "campaign",
    entityId: campaignId,
    metadata: { enabledDays: schedule.filter((d) => d.isEnabled).length },
    ipAddress,
  });
}

export async function getCampaignActivity(actor: Actor, campaignId: string) {
  await requireCampaignView(actor, campaignId);

  return db.auditLog.findMany({
    where: { entityType: "campaign", entityId: campaignId },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { actor: { select: { id: true, name: true } } },
  });
}

export { assertActivationReady, validateLeadIds, validateTeamIds, validateAgentIds };
