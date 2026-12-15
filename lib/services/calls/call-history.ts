import type { Prisma } from "@/lib/generated/prisma/client";
import type {
  CallDisposition,
  TelephonyCallDirection,
  TelephonyCallStatus,
} from "@/lib/generated/prisma/enums";

import type { Actor } from "@/lib/auth/authorization";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { isUuid, managedTeamIds } from "@/lib/services/leads/access";
import {
  CALL_STATUS_LABELS,
  DISPOSITION_LABELS,
  callAccessWhere,
} from "@/lib/services/telephony/manual-call-service";

/**
 * Stage 8 call history on top of the Stage 6 `TelephonyCall` records.
 * Scope comes from `callAccessWhere` (agent own / manager team / admin all)
 * and is applied in the database query — never filtered in the browser.
 * No raw webhook payloads are exposed; only event type + received time.
 */

const DIRECTIONS = ["OUTBOUND", "INBOUND"] as const;

export interface CallHistoryListQuery {
  from?: string;
  to?: string;
  agentId?: string;
  teamId?: string;
  campaignId?: string;
  status?: string;
  disposition?: string;
  direction?: string;
  leadId?: string;
  page?: number;
  pageSize?: number;
}

const LIST_INCLUDE = {
  lead: { select: { id: true, fullName: true, leadNumber: true, phone: true } },
  campaign: { select: { id: true, name: true } },
  agent: { select: { id: true, name: true } },
  followUps: {
    select: { id: true, scheduledAt: true, status: true, type: true },
    orderBy: { scheduledAt: "asc" },
    take: 1,
  },
  recordings: {
    select: { id: true, status: true, durationSeconds: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 1,
  },
} as const;

export interface CallHistoryItem {
  id: string;
  leadId: string | null;
  leadName: string | null;
  leadNumber: string | null;
  phone: string | null;
  manualNumber: string | null;
  agentId: string | null;
  agentName: string | null;
  campaignId: string | null;
  campaignName: string | null;
  direction: TelephonyCallDirection;
  status: TelephonyCallStatus;
  statusLabel: string;
  disposition: CallDisposition | null;
  dispositionLabel: string | null;
  startedAt: Date | null;
  answeredAt: Date | null;
  endedAt: Date | null;
  durationSeconds: number | null;
  providerCallId: string | null;
  isTestCall: boolean;
  followUpId: string | null;
  recordingStatus: string | null;
  createdAt: Date;
}

function mapItem(
  row: Prisma.TelephonyCallGetPayload<{ include: typeof LIST_INCLUDE }>,
): CallHistoryItem {
  return {
    id: row.id,
    leadId: row.leadId,
    leadName: row.lead?.fullName ?? null,
    leadNumber: row.lead?.leadNumber ?? null,
    phone: row.lead?.phone ?? null,
    manualNumber: row.leadId ? null : row.destinationNumber,
    agentId: row.agentId,
    agentName: row.agent?.name ?? null,
    campaignId: row.campaignId,
    campaignName: row.campaign?.name ?? null,
    direction: row.direction,
    status: row.status,
    statusLabel: CALL_STATUS_LABELS[row.status],
    disposition: row.disposition,
    dispositionLabel: row.disposition
      ? DISPOSITION_LABELS[row.disposition]
      : null,
    startedAt: row.startedAt,
    answeredAt: row.answeredAt,
    endedAt: row.endedAt,
    durationSeconds: row.durationSeconds,
    providerCallId: row.providerCallId,
    isTestCall: row.isTestCall,
    followUpId: row.followUps[0]?.id ?? null,
    recordingStatus: row.recordings[0]?.status ?? null,
    createdAt: row.createdAt,
  };
}

function parseBoundary(value: string | undefined, endOfDay: boolean): Date | null {
  if (!value) return null;
  const date = new Date(endOfDay ? `${value}T23:59:59.999Z` : `${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Build the scoped Prisma where for the list. Date filter values are
 * `yyyy-mm-dd` treated as UTC day bounds for the filter itself; report
 * pages pass explicit IST-bounded range dates instead (see reports).
 */
export async function callHistoryWhere(
  actor: Actor,
  query: CallHistoryListQuery,
): Promise<Prisma.TelephonyCallWhereInput> {
  const scope = await callAccessWhere(actor);
  const and: Prisma.TelephonyCallWhereInput[] = [scope];

  const from = parseBoundary(query.from, false);
  const to = parseBoundary(query.to, true);
  if (from || to) {
    and.push({
      createdAt: {
        ...(from ? { gte: from } : {}),
        ...(to ? { lte: to } : {}),
      },
    });
  }
  if (query.agentId && isUuid(query.agentId)) and.push({ agentId: query.agentId });
  if (query.campaignId && isUuid(query.campaignId)) {
    and.push({ campaignId: query.campaignId });
  }
  if (query.leadId && isUuid(query.leadId)) and.push({ leadId: query.leadId });
  if (
    query.status &&
    (Object.keys(CALL_STATUS_LABELS) as string[]).includes(query.status)
  ) {
    and.push({ status: query.status as TelephonyCallStatus });
  }
  if (
    query.disposition &&
    (Object.keys(DISPOSITION_LABELS) as string[]).includes(query.disposition)
  ) {
    and.push({ disposition: query.disposition as CallDisposition });
  }
  if (
    query.direction &&
    (DIRECTIONS as readonly string[]).includes(query.direction)
  ) {
    and.push({ direction: query.direction as TelephonyCallDirection });
  }
  if (query.teamId && isUuid(query.teamId)) {
    // A team filter narrows within the actor scope: calls by team members,
    // or on leads assigned to that team. Team membership is read here so the
    // filter stays inside the database query.
    const members = await db.teamMember.findMany({
      where: { teamId: query.teamId },
      select: { userId: true },
    });
    const memberIds = members.map((m) => m.userId);
    and.push({
      OR: [
        { agentId: { in: memberIds } },
        { lead: { assignedTeamId: query.teamId } },
      ],
    });
    void managedTeamIds;
  }
  return { AND: and };
}

export async function listCallHistoryPage(
  actor: Actor,
  query: CallHistoryListQuery = {},
) {
  const where = await callHistoryWhere(actor, query);
  const page = Math.max(1, Math.min(100000, Math.floor(query.page ?? 1) || 1));
  const pageSize = Math.max(1, Math.min(100, Math.floor(query.pageSize ?? 25) || 25));
  const [total, rows] = await Promise.all([
    db.telephonyCall.count({ where }),
    db.telephonyCall.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: LIST_INCLUDE,
    }),
  ]);
  return {
    items: rows.map(mapItem),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export interface CallDetail {
  id: string;
  leadId: string | null;
  leadName: string | null;
  leadNumber: string | null;
  phone: string | null;
  manualNumber: string | null;
  agentId: string | null;
  agentName: string | null;
  campaignId: string | null;
  campaignName: string | null;
  direction: TelephonyCallDirection;
  status: TelephonyCallStatus;
  statusLabel: string;
  disposition: CallDisposition | null;
  dispositionLabel: string | null;
  dispositionNotes: string | null;
  dispositionByName: string | null;
  dispositionAt: Date | null;
  failureReason: string | null;
  providerCallId: string | null;
  isTestCall: boolean;
  timeline: Array<{ label: string; at: Date }>;
  events: Array<{ eventType: string; receivedAt: Date; status: string }>;
  recordings: Array<{
    id: string;
    status: string;
    durationSeconds: number | null;
    mimeType: string | null;
    fileSizeBytes: number | null;
    availableAt: Date | null;
    recordedAt: Date | null;
    retentionExpiresAt: Date | null;
    failureReason: string | null;
    createdAt: Date;
  }>;
  followUps: Array<{
    id: string;
    type: string;
    status: string;
    scheduledAt: Date;
  }>;
  createdAt: Date;
}

/** One call inside scope, or NOT_FOUND. No raw payloads/credentials exposed. */
export async function getCallDetail(
  actor: Actor,
  callId: string,
): Promise<CallDetail> {
  if (!isUuid(callId)) {
    throw new AppError("NOT_FOUND", "Call not found.");
  }
  const scope = await callAccessWhere(actor);
  const call = await db.telephonyCall.findFirst({
    where: { AND: [{ id: callId }, scope] },
    include: {
      lead: { select: { id: true, fullName: true, leadNumber: true, phone: true } },
      campaign: { select: { id: true, name: true } },
      agent: { select: { id: true, name: true } },
      dispositionBy: { select: { id: true, name: true } },
      events: {
        select: { eventType: true, receivedAt: true, status: true },
        orderBy: { receivedAt: "asc" },
      },
      recordings: {
        select: {
          id: true,
          status: true,
          durationSeconds: true,
          mimeType: true,
          fileSizeBytes: true,
          availableAt: true,
          recordedAt: true,
          retentionExpiresAt: true,
          failureReason: true,
          createdAt: true,
        },
        orderBy: { createdAt: "asc" },
      },
      followUps: {
        select: { id: true, type: true, status: true, scheduledAt: true },
        orderBy: { scheduledAt: "asc" },
      },
    },
  });
  if (!call) {
    throw new AppError("NOT_FOUND", "Call not found.");
  }

  const timeline: Array<{ label: string; at: Date }> = [
    { label: "Created", at: call.createdAt },
  ];
  if (call.startedAt) timeline.push({ label: "Started", at: call.startedAt });
  if (call.answeredAt) timeline.push({ label: "Answered", at: call.answeredAt });
  if (call.endedAt) timeline.push({ label: "Ended", at: call.endedAt });
  if (call.dispositionAt) {
    timeline.push({ label: "Disposition submitted", at: call.dispositionAt });
  }
  timeline.sort((a, b) => a.at.getTime() - b.at.getTime());

  return {
    id: call.id,
    leadId: call.leadId,
    leadName: call.lead?.fullName ?? null,
    leadNumber: call.lead?.leadNumber ?? null,
    phone: call.lead?.phone ?? null,
    manualNumber: call.leadId ? null : call.destinationNumber,
    agentId: call.agentId,
    agentName: call.agent?.name ?? null,
    campaignId: call.campaignId,
    campaignName: call.campaign?.name ?? null,
    direction: call.direction,
    status: call.status,
    statusLabel: CALL_STATUS_LABELS[call.status],
    disposition: call.disposition,
    dispositionLabel: call.disposition
      ? DISPOSITION_LABELS[call.disposition]
      : null,
    dispositionNotes: call.dispositionNotes,
    dispositionByName: call.dispositionBy?.name ?? null,
    dispositionAt: call.dispositionAt,
    failureReason: call.failureReason,
    providerCallId: call.providerCallId,
    isTestCall: call.isTestCall,
    timeline,
    events: call.events.map((e) => ({
      eventType: e.eventType,
      receivedAt: e.receivedAt,
      status: e.status,
    })),
    recordings: call.recordings.map((r) => ({
      id: r.id,
      status: r.status,
      durationSeconds: r.durationSeconds,
      mimeType: r.mimeType,
      fileSizeBytes: r.fileSizeBytes,
      availableAt: r.availableAt,
      recordedAt: r.recordedAt,
      retentionExpiresAt: r.retentionExpiresAt,
      failureReason: r.failureReason,
      createdAt: r.createdAt,
    })),
    followUps: call.followUps.map((f) => ({
      id: f.id,
      type: f.type,
      status: f.status,
      scheduledAt: f.scheduledAt,
    })),
    createdAt: call.createdAt,
  };
}
