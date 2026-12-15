import type { Prisma } from "@/lib/generated/prisma/client";
import type {
  FollowUpStatus,
  FollowUpType,
  LeadPriority,
} from "@/lib/generated/prisma/enums";

import { recordAudit } from "@/lib/auth/audit";
import type { Actor } from "@/lib/auth/authorization";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import {
  istTodayStart,
  istTomorrowStart,
  istWeekStart,
} from "@/lib/reports/date-range";
import { requireLeadView } from "@/lib/services/leads/access";
import { addLeadActivity } from "@/lib/services/leads/activity";
import {
  assertFollowUpManage,
  followUpScopeWhere,
  requireFollowUpView,
} from "./access";

/**
 * Follow-up lifecycle service (Stage 8).
 *
 * One row per scheduled item. Rescheduling updates the same row and appends
 * a history entry — rows are never deleted, so history stays auditable.
 * OVERDUE is derived (PENDING with scheduledAt in the past), never stored.
 * `Lead.nextFollowUpAt` is kept as a pointer to the earliest PENDING row.
 */

export type DerivedFollowUpStatus =
  | "PENDING"
  | "COMPLETED"
  | "CANCELLED"
  | "OVERDUE";

export function deriveFollowUpStatus(
  row: { status: FollowUpStatus; scheduledAt: Date },
  now: Date = new Date(),
): DerivedFollowUpStatus {
  if (row.status === "COMPLETED") return "COMPLETED";
  if (row.status === "CANCELLED") return "CANCELLED";
  return row.scheduledAt.getTime() < now.getTime() ? "OVERDUE" : "PENDING";
}

function parseScheduledAt(value: string): Date {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new AppError("INVALID", "Choose a valid follow-up date and time.");
  }
  // Small grace window matches setNextFollowUp's behaviour.
  if (date.getTime() < Date.now() - 60_000) {
    throw new AppError("INVALID", "Choose a future follow-up date.");
  }
  return date;
}

function requireReason(reason: string | undefined, label: string): string {
  const text = (reason ?? "").trim();
  if (text.length < 3) {
    throw new AppError("INVALID", `A ${label} reason is required.`);
  }
  return text.slice(0, 500);
}

/** Earliest PENDING scheduledAt for the lead (or null) → Lead pointer. */
export async function syncLeadFollowUpPointer(
  tx: Prisma.TransactionClient,
  leadId: string,
): Promise<void> {
  const next = await tx.followUp.findFirst({
    where: { leadId, status: "PENDING" },
    orderBy: { scheduledAt: "asc" },
    select: { scheduledAt: true },
  });
  await tx.lead.update({
    where: { id: leadId },
    data: { nextFollowUpAt: next?.scheduledAt ?? null },
  });
}

export interface CreateFollowUpInput {
  leadId: string;
  scheduledAt: string;
  type?: FollowUpType;
  priority?: LeadPriority;
  notes?: string | null;
  campaignId?: string | null;
  callId?: string | null;
}

/**
 * Create a follow-up for a visible lead. Owner/team are copied from the
 * lead assignment (falling back to the actor) so scope stays predictable.
 * An identical pending row (same lead, type and minute) is returned instead
 * of creating a duplicate.
 */
export async function createFollowUp(
  actor: Actor,
  input: CreateFollowUpInput,
  ipAddress?: string | null,
) {
  assertFollowUpManage(actor);
  const lead = await requireLeadView(actor, input.leadId);
  const scheduledAt = parseScheduledAt(input.scheduledAt);
  const type = input.type ?? "SALES_FOLLOW_UP";

  const minuteStart = new Date(scheduledAt);
  minuteStart.setSeconds(0, 0);
  const existing = await db.followUp.findFirst({
    where: {
      leadId: lead.id,
      type,
      status: "PENDING",
      scheduledAt: {
        gte: minuteStart,
        lt: new Date(minuteStart.getTime() + 60_000),
      },
    },
  });
  if (existing) return existing;

  const agentId = lead.assignedToId ?? actor.id;
  const followUp = await db.$transaction(async (tx) => {
    const row = await tx.followUp.create({
      data: {
        leadId: lead.id,
        agentId,
        teamId: lead.assignedTeamId ?? null,
        campaignId: input.campaignId ?? null,
        callId: input.callId ?? null,
        type,
        priority: input.priority ?? lead.priority,
        scheduledAt,
        notes: (input.notes ?? "").trim().slice(0, 2000) || null,
        createdById: actor.id,
      },
    });
    await tx.followUpHistory.create({
      data: {
        followUpId: row.id,
        actorId: actor.id,
        action: "CREATED",
        toScheduledAt: scheduledAt,
        note: row.notes,
      },
    });
    await addLeadActivity(tx, {
      leadId: lead.id,
      actorId: actor.id,
      type: "FOLLOW_UP_UPDATED",
      summary: "Follow-up scheduled",
      metadata: { followUpId: row.id, scheduledAt: scheduledAt.toISOString() },
    });
    await syncLeadFollowUpPointer(tx, lead.id);
    return row;
  });

  await recordAudit({
    actorId: actor.id,
    action: "FOLLOWUP_CREATED",
    entityType: "follow_up",
    entityId: followUp.id,
    metadata: { leadId: lead.id, type, scheduledAt: scheduledAt.toISOString() },
    ipAddress: ipAddress ?? null,
  });
  return followUp;
}

/**
 * Callback follow-up created from a Stage 6/7 disposition. Reuses the same
 * service path: if a PENDING callback follow-up already exists for this
 * call+lead, it is rescheduled instead of duplicated. The caller keeps its
 * existing `setNextFollowUp` call, which syncs the lead pointer.
 */
export async function createCallbackFollowUp(
  actor: Actor,
  params: {
    leadId: string;
    callId: string;
    callbackAtISO: string;
    campaignId?: string | null;
    agentId?: string | null;
  },
  ipAddress?: string | null,
) {
  assertFollowUpManage(actor);
  const lead = await requireLeadView(actor, params.leadId);
  const scheduledAt = parseScheduledAt(params.callbackAtISO);

  const existing = await db.followUp.findFirst({
    where: {
      leadId: lead.id,
      callId: params.callId,
      type: "SCHEDULED_CALLBACK",
      status: "PENDING",
    },
  });
  if (existing) {
    return rescheduleFollowUp(
      actor,
      existing.id,
      params.callbackAtISO,
      "Callback time updated from call disposition",
      ipAddress,
    );
  }

  const created = await createFollowUp(
    actor,
    {
      leadId: lead.id,
      scheduledAt: params.callbackAtISO,
      type: "SCHEDULED_CALLBACK",
      campaignId: params.campaignId ?? null,
      callId: params.callId,
    },
    ipAddress,
  );
  // createFollowUp copies the lead assignee; a disposition callback belongs
  // to the calling agent when the lead is unassigned. Assigned leads keep
  // their assignee (documented scope rule).
  void scheduledAt;
  return created;
}

export async function rescheduleFollowUp(
  actor: Actor,
  followUpId: string,
  newScheduledAtISO: string,
  reason: string,
  ipAddress?: string | null,
) {
  assertFollowUpManage(actor);
  const reasonText = requireReason(reason, "rescheduling");
  const current = await requireFollowUpView(actor, followUpId);
  if (current.status !== "PENDING") {
    throw new AppError("INVALID", "Only a pending follow-up can be rescheduled.");
  }
  const next = parseScheduledAt(newScheduledAtISO);

  const updated = await db.$transaction(async (tx) => {
    const row = await tx.followUp.update({
      where: { id: current.id },
      data: { scheduledAt: next },
    });
    await tx.followUpHistory.create({
      data: {
        followUpId: row.id,
        actorId: actor.id,
        action: "RESCHEDULED",
        fromScheduledAt: current.scheduledAt,
        toScheduledAt: next,
        note: reasonText,
      },
    });
    await addLeadActivity(tx, {
      leadId: row.leadId,
      actorId: actor.id,
      type: "FOLLOW_UP_UPDATED",
      summary: "Follow-up rescheduled",
      metadata: { followUpId: row.id, reason: reasonText },
    });
    await syncLeadFollowUpPointer(tx, row.leadId);
    return row;
  });

  await recordAudit({
    actorId: actor.id,
    action: "FOLLOWUP_RESCHEDULED",
    entityType: "follow_up",
    entityId: updated.id,
    metadata: {
      leadId: updated.leadId,
      from: current.scheduledAt.toISOString(),
      to: next.toISOString(),
    },
    ipAddress: ipAddress ?? null,
  });
  return updated;
}

export async function completeFollowUp(
  actor: Actor,
  followUpId: string,
  note?: string | null,
  ipAddress?: string | null,
) {
  assertFollowUpManage(actor);
  const current = await requireFollowUpView(actor, followUpId);
  if (current.status !== "PENDING") {
    throw new AppError("INVALID", "Only a pending follow-up can be completed.");
  }
  const now = new Date();
  const noteText = (note ?? "").trim().slice(0, 1000) || null;

  const updated = await db.$transaction(async (tx) => {
    const row = await tx.followUp.update({
      where: { id: current.id },
      data: { status: "COMPLETED", completedAt: now, completedById: actor.id },
    });
    await tx.followUpHistory.create({
      data: {
        followUpId: row.id,
        actorId: actor.id,
        action: "COMPLETED",
        note: noteText,
      },
    });
    await addLeadActivity(tx, {
      leadId: row.leadId,
      actorId: actor.id,
      type: "FOLLOW_UP_UPDATED",
      summary: "Follow-up completed",
      metadata: { followUpId: row.id },
    });
    await syncLeadFollowUpPointer(tx, row.leadId);
    return row;
  });

  await recordAudit({
    actorId: actor.id,
    action: "FOLLOWUP_COMPLETED",
    entityType: "follow_up",
    entityId: updated.id,
    metadata: { leadId: updated.leadId },
    ipAddress: ipAddress ?? null,
  });
  return updated;
}

export async function cancelFollowUp(
  actor: Actor,
  followUpId: string,
  reason: string,
  ipAddress?: string | null,
) {
  assertFollowUpManage(actor);
  const reasonText = requireReason(reason, "cancellation");
  const current = await requireFollowUpView(actor, followUpId);
  if (current.status !== "PENDING") {
    throw new AppError("INVALID", "Only a pending follow-up can be cancelled.");
  }
  const now = new Date();

  const updated = await db.$transaction(async (tx) => {
    const row = await tx.followUp.update({
      where: { id: current.id },
      data: {
        status: "CANCELLED",
        cancelledAt: now,
        cancelledById: actor.id,
        cancelReason: reasonText,
      },
    });
    await tx.followUpHistory.create({
      data: {
        followUpId: row.id,
        actorId: actor.id,
        action: "CANCELLED",
        note: reasonText,
      },
    });
    await addLeadActivity(tx, {
      leadId: row.leadId,
      actorId: actor.id,
      type: "FOLLOW_UP_UPDATED",
      summary: "Follow-up cancelled",
      metadata: { followUpId: row.id, reason: reasonText },
    });
    await syncLeadFollowUpPointer(tx, row.leadId);
    return row;
  });

  await recordAudit({
    actorId: actor.id,
    action: "FOLLOWUP_CANCELLED",
    entityType: "follow_up",
    entityId: updated.id,
    metadata: { leadId: updated.leadId, reason: reasonText },
    ipAddress: ipAddress ?? null,
  });
  return updated;
}

export async function addFollowUpNote(
  actor: Actor,
  followUpId: string,
  note: string,
  ipAddress?: string | null,
) {
  assertFollowUpManage(actor);
  const noteText = (note ?? "").trim().slice(0, 1000);
  if (noteText.length < 1) {
    throw new AppError("INVALID", "A note is required.");
  }
  const current = await requireFollowUpView(actor, followUpId);
  const history = await db.followUpHistory.create({
    data: {
      followUpId: current.id,
      actorId: actor.id,
      action: "NOTE_ADDED",
      note: noteText,
    },
  });
  await recordAudit({
    actorId: actor.id,
    action: "FOLLOWUP_NOTE_ADDED",
    entityType: "follow_up",
    entityId: current.id,
    metadata: { leadId: current.leadId },
    ipAddress: ipAddress ?? null,
  });
  return history;
}

/** Follow-up history entries for one follow-up, oldest first. */
export async function listFollowUpHistory(actor: Actor, followUpId: string) {
  const followUp = await requireFollowUpView(actor, followUpId);
  return db.followUpHistory.findMany({
    where: { followUpId: followUp.id },
    orderBy: { createdAt: "asc" },
    include: { actor: { select: { id: true, name: true } } },
  });
}

export type FollowUpBucket =
  | "TODAY"
  | "TOMORROW"
  | "THIS_WEEK"
  | "OVERDUE"
  | "UPCOMING"
  | "COMPLETED"
  | "CANCELLED";

export interface FollowUpListQuery {
  bucket?: FollowUpBucket | string;
  agentId?: string;
  teamId?: string;
  campaignId?: string;
  type?: string;
  page?: number;
  pageSize?: number;
}

export interface FollowUpListItem {
  id: string;
  leadId: string;
  leadName: string;
  leadNumber: string;
  phone: string;
  agentId: string | null;
  agentName: string | null;
  teamId: string | null;
  teamName: string | null;
  campaignId: string | null;
  campaignName: string | null;
  callId: string | null;
  type: FollowUpType;
  status: FollowUpStatus;
  derivedStatus: DerivedFollowUpStatus;
  priority: LeadPriority;
  scheduledAt: Date;
  notes: string | null;
  completedAt: Date | null;
  createdAt: Date;
}

const FOLLOWUP_INCLUDE = {
  lead: { select: { id: true, fullName: true, leadNumber: true, phone: true } },
  agent: { select: { id: true, name: true } },
  team: { select: { id: true, name: true } },
  campaign: { select: { id: true, name: true } },
} as const;

function mapFollowUp(
  row: Prisma.FollowUpGetPayload<{ include: typeof FOLLOWUP_INCLUDE }>,
  now: Date,
): FollowUpListItem {
  return {
    id: row.id,
    leadId: row.leadId,
    leadName: row.lead.fullName,
    leadNumber: row.lead.leadNumber,
    phone: row.lead.phone,
    agentId: row.agentId,
    agentName: row.agent?.name ?? null,
    teamId: row.teamId,
    teamName: row.team?.name ?? null,
    campaignId: row.campaignId,
    campaignName: row.campaign?.name ?? null,
    callId: row.callId,
    type: row.type,
    status: row.status,
    derivedStatus: deriveFollowUpStatus(row, now),
    priority: row.priority,
    scheduledAt: row.scheduledAt,
    notes: row.notes,
    completedAt: row.completedAt,
    createdAt: row.createdAt,
  };
}

/** IST bucket → Prisma where fragment (status stays PENDING for open buckets). */
export function bucketWhere(
  bucket: string | undefined,
  now: Date = new Date(),
): Prisma.FollowUpWhereInput {
  const todayStart = istTodayStart(now);
  const tomorrowStart = istTomorrowStart(now);
  const weekStart = istWeekStart(now);
  const weekEnd = new Date(weekStart.getTime() + 7 * 24 * 60 * 60 * 1000);
  switch (bucket) {
    case "TODAY":
      return {
        status: "PENDING",
        scheduledAt: { gte: todayStart, lt: tomorrowStart },
      };
    case "TOMORROW":
      return {
        status: "PENDING",
        scheduledAt: {
          gte: tomorrowStart,
          lt: new Date(tomorrowStart.getTime() + 24 * 60 * 60 * 1000),
        },
      };
    case "THIS_WEEK":
      return {
        status: "PENDING",
        scheduledAt: { gte: weekStart, lt: weekEnd },
      };
    case "OVERDUE":
      return { status: "PENDING", scheduledAt: { lt: now } };
    case "UPCOMING":
      return { status: "PENDING", scheduledAt: { gte: now } };
    case "COMPLETED":
      return { status: "COMPLETED" };
    case "CANCELLED":
      return { status: "CANCELLED" };
    default:
      return {};
  }
}

export async function listFollowUps(
  actor: Actor,
  query: FollowUpListQuery = {},
  now: Date = new Date(),
) {
  const scope = await followUpScopeWhere(actor);
  const page = Math.max(1, Math.min(100000, Math.floor(query.page ?? 1) || 1));
  const pageSize = Math.max(1, Math.min(100, Math.floor(query.pageSize ?? 25) || 25));

  const and: Prisma.FollowUpWhereInput[] = [scope, bucketWhere(query.bucket, now)];
  if (query.agentId) and.push({ agentId: query.agentId });
  if (query.teamId) and.push({ teamId: query.teamId });
  if (query.campaignId) and.push({ campaignId: query.campaignId });
  if (
    query.type &&
    ([
      "SCHEDULED_CALLBACK",
      "SALES_FOLLOW_UP",
      "INTERESTED_LEAD",
      "DOCUMENT_COLLECTION",
      "MEETING_FOLLOW_UP",
      "OTHER",
    ] as string[]).includes(query.type)
  ) {
    and.push({ type: query.type as FollowUpType });
  }

  const where: Prisma.FollowUpWhereInput = { AND: and };
  const [total, rows] = await Promise.all([
    db.followUp.count({ where }),
    db.followUp.findMany({
      where,
      orderBy: { scheduledAt: "asc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: FOLLOWUP_INCLUDE,
    }),
  ]);
  return {
    items: rows.map((r) => mapFollowUp(r, now)),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export interface FollowUpCounts {
  dueToday: number;
  upcoming: number;
  overdue: number;
  completedToday: number;
}

/** Scoped counts for the agent panel/dashboard. No reminder push: in-app only. */
export async function getFollowUpCounts(
  actor: Actor,
  now: Date = new Date(),
): Promise<FollowUpCounts> {
  const scope = await followUpScopeWhere(actor);
  const todayStart = istTodayStart(now);
  const tomorrowStart = istTomorrowStart(now);
  const [dueToday, upcoming, overdue, completedToday] = await Promise.all([
    db.followUp.count({
      where: {
        AND: [scope, { status: "PENDING", scheduledAt: { gte: todayStart, lt: tomorrowStart } }],
      },
    }),
    db.followUp.count({
      where: { AND: [scope, { status: "PENDING", scheduledAt: { gte: now } }] },
    }),
    db.followUp.count({
      where: { AND: [scope, { status: "PENDING", scheduledAt: { lt: now } }] },
    }),
    db.followUp.count({
      where: {
        AND: [scope, { status: "COMPLETED", completedAt: { gte: todayStart, lt: tomorrowStart } }],
      },
    }),
  ]);
  return { dueToday, upcoming, overdue, completedToday };
}
