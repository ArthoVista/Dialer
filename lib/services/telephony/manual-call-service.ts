import type { Prisma } from "@/lib/generated/prisma/client";
import type {
  CallDisposition,
  TelephonyCallStatus,
} from "@/lib/generated/prisma/enums";

import { requirePermission, type Actor } from "@/lib/auth/authorization";
import { recordAudit } from "@/lib/auth/audit";
import { can } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { normalizePhone } from "@/lib/leads/phone";
import { getTelephonyProvider } from "@/lib/telephony/provider";
import type { TelephonyProviderAdapter } from "@/lib/telephony/provider";
import {
  getExotelConfig,
  getExotelConfigStatus,
  isWithinCallingWindow,
  kolkataHour,
} from "@/lib/telephony/exotel/config";
import { isRecordingEnabled } from "@/lib/recordings/config";
import { buildExotelStatusCallbackUrl } from "@/lib/telephony/exotel/callbacks";
import { getEffectiveEnv } from "@/lib/settings/effective-env";
import { getOrCreateExotelProvider } from "./telephony-service";
import { leadAccessWhere, requireLeadView, isUuid } from "@/lib/services/leads/access";
import { addLeadActivity } from "@/lib/services/leads/activity";
import { setNextFollowUp } from "@/lib/services/leads/leads";
import { createCallbackFollowUp } from "@/lib/services/followups/followups";
import { getOrCreatePresence } from "@/lib/services/presence";
import { requireCampaignView } from "@/lib/services/campaigns/access";
import { managedTeamIds } from "@/lib/services/leads/access";

export const ACTIVE_CALL_STATUSES: readonly TelephonyCallStatus[] = [
  "INITIATED",
  "QUEUED",
  "RINGING",
  "IN_PROGRESS",
  "ANSWERED",
  "UNKNOWN",
];

export const TERMINAL_CALL_STATUSES: readonly TelephonyCallStatus[] = [
  "COMPLETED",
  "FAILED",
  "BUSY",
  "NO_ANSWER",
  "CANCELED",
];

export const DISPOSITION_LABELS: Record<CallDisposition, string> = {
  INTERESTED: "Interested",
  NOT_INTERESTED: "Not interested",
  CALLBACK_REQUESTED: "Callback requested",
  NO_ANSWER: "No answer",
  BUSY: "Busy",
  WRONG_NUMBER: "Wrong number",
  NOT_REACHABLE: "Not reachable",
  CONVERTED: "Converted",
  OTHER: "Other",
};

export const CALL_STATUS_LABELS: Record<TelephonyCallStatus, string> = {
  INITIATED: "Initiating",
  QUEUED: "Queued at Exotel",
  RINGING: "Ringing",
  IN_PROGRESS: "In progress",
  ANSWERED: "Answered",
  COMPLETED: "Completed",
  FAILED: "Failed",
  BUSY: "Busy",
  NO_ANSWER: "No answer",
  CANCELED: "Canceled",
  UNKNOWN: "Unknown",
};

export interface ServiceOptions {
  provider?: TelephonyProviderAdapter;
}

export interface CallView {
  id: string;
  status: TelephonyCallStatus;
  statusLabel: string;
  providerCallId: string | null;
  leadId: string | null;
  leadName: string | null;
  campaignId: string | null;
  campaignName: string | null;
  agentId: string | null;
  agentName: string | null;
  startedAt: string | null;
  endedAt: string | null;
  durationSeconds: number | null;
  failureReason: string | null;
  disposition: CallDisposition | null;
  dispositionLabel: string | null;
  dispositionNotes: string | null;
  dispositionAt: string | null;
  createdAt: string;
  isTestCall: boolean;
}

export interface DialerGateView {
  configured: boolean;
  missingVariables: string[];
  manualCallingEnabled: boolean;
  callerIdConfigured: boolean;
  agentFromConfigured: boolean;
  callbackConfigured: boolean;
  withinCallingWindow: boolean;
  ready: boolean;
  /** Voice v1 has no documented REST hang-up endpoint. */
  hangupSupported: false;
  /** Connect bridges two phones; it is not browser audio. */
  phoneBridge: true;
  browserCalling: false;
}

export interface DialerLeadSummary {
  id: string;
  leadNumber: string;
  fullName: string;
  phone: string;
  alternatePhone: string | null;
  email: string | null;
  companyName: string | null;
  status: string;
  assignedToName: string | null;
  lastContactedAt: string | null;
}

function mapCall(call: {
  id: string;
  status: TelephonyCallStatus;
  providerCallId: string | null;
  leadId: string | null;
  lead?: { fullName: string } | null;
  campaignId: string | null;
  campaign?: { name: string } | null;
  agentId: string | null;
  agent?: { name: string } | null;
  startedAt: Date | null;
  endedAt: Date | null;
  durationSeconds: number | null;
  failureReason: string | null;
  disposition: CallDisposition | null;
  dispositionNotes: string | null;
  dispositionAt: Date | null;
  createdAt: Date;
  isTestCall: boolean;
}): CallView {
  return {
    id: call.id,
    status: call.status,
    statusLabel: CALL_STATUS_LABELS[call.status],
    providerCallId: call.providerCallId,
    leadId: call.leadId,
    leadName: call.lead?.fullName ?? null,
    campaignId: call.campaignId,
    campaignName: call.campaign?.name ?? null,
    agentId: call.agentId,
    agentName: call.agent?.name ?? null,
    startedAt: call.startedAt?.toISOString() ?? null,
    endedAt: call.endedAt?.toISOString() ?? null,
    durationSeconds: call.durationSeconds,
    failureReason: call.failureReason,
    disposition: call.disposition,
    dispositionLabel: call.disposition
      ? DISPOSITION_LABELS[call.disposition]
      : null,
    dispositionNotes: call.dispositionNotes,
    dispositionAt: call.dispositionAt?.toISOString() ?? null,
    createdAt: call.createdAt.toISOString(),
    isTestCall: call.isTestCall,
  };
}

const CALL_INCLUDE = {
  lead: { select: { fullName: true } },
  campaign: { select: { name: true } },
  agent: { select: { name: true } },
} satisfies Prisma.TelephonyCallInclude;

/** Server-side call-history scope. Never filtered in the browser. */
export async function callAccessWhere(
  actor: Actor,
): Promise<Prisma.TelephonyCallWhereInput> {
  if (can(actor.role, "calls.viewAll")) {
    return {};
  }
  if (can(actor.role, "calls.viewTeam")) {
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
      OR: [{ agentId: actor.id }, { agentId: { in: memberIds } }],
    };
  }
  if (can(actor.role, "calls.viewOwn")) {
    return { agentId: actor.id };
  }
  throw new AppError("FORBIDDEN", "You cannot view call history.");
}

export async function getDialerGate(): Promise<DialerGateView> {
  const env = await getEffectiveEnv();
  const config = getExotelConfigStatus(env);
  const callbackConfigured = buildExotelStatusCallbackUrl(env) !== null;
  const withinCallingWindow = isWithinCallingWindow(
    config.callingWindowStartHour,
    config.callingWindowEndHour,
    kolkataHour(),
  );
  const ready =
    config.configured &&
    config.manualCallingEnabled &&
    config.callerIdConfigured &&
    config.agentFromConfigured &&
    callbackConfigured &&
    withinCallingWindow;
  return {
    configured: config.configured,
    missingVariables: config.missing,
    manualCallingEnabled: config.manualCallingEnabled,
    callerIdConfigured: config.callerIdConfigured,
    agentFromConfigured: config.agentFromConfigured,
    callbackConfigured,
    withinCallingWindow,
    ready,
    hangupSupported: false,
    phoneBridge: true,
    browserCalling: false,
  };
}

export async function getDialerWorkspace(actor: Actor) {
  requirePermission(actor, "dialer.view");
  const [presence, gate, activeCall] = await Promise.all([
    getOrCreatePresence(actor.id),
    getDialerGate(),
    db.telephonyCall.findFirst({
      where: {
        agentId: actor.id,
        status: { in: [...ACTIVE_CALL_STATUSES] },
      },
      orderBy: { createdAt: "desc" },
      include: CALL_INCLUDE,
    }),
  ]);
  return {
    presenceStatus: presence.status,
    gate,
    activeCall: activeCall ? mapCall(activeCall) : null,
  };
}

export async function searchDialerLeads(
  actor: Actor,
  rawQuery: string,
): Promise<DialerLeadSummary[]> {
  requirePermission(actor, "dialer.view");
  const q = rawQuery.trim().slice(0, 80);
  if (q.length < 2) return [];
  const scope = await leadAccessWhere(actor);
  const digits = q.replace(/\D/g, "");
  const or: Prisma.LeadWhereInput[] = [
    { fullName: { contains: q, mode: "insensitive" } },
    { email: { contains: q, mode: "insensitive" } },
    { companyName: { contains: q, mode: "insensitive" } },
  ];
  if (digits.length >= 3) {
    or.push({ normalizedPhone: { contains: digits.slice(-10) } });
    or.push({ alternatePhoneNormalized: { contains: digits.slice(-10) } });
  }
  const leads = await db.lead.findMany({
    where: { AND: [{ deletedAt: null }, scope, { OR: or }] },
    orderBy: { updatedAt: "desc" },
    take: 20,
    select: {
      id: true,
      leadNumber: true,
      fullName: true,
      phone: true,
      alternatePhone: true,
      email: true,
      companyName: true,
      status: true,
      lastContactedAt: true,
      assignedTo: { select: { name: true } },
    },
  });
  return leads.map((lead) => ({
    id: lead.id,
    leadNumber: lead.leadNumber,
    fullName: lead.fullName,
    phone: lead.phone,
    alternatePhone: lead.alternatePhone,
    email: lead.email,
    companyName: lead.companyName,
    status: lead.status,
    assignedToName: lead.assignedTo?.name ?? null,
    lastContactedAt: lead.lastContactedAt?.toISOString() ?? null,
  }));
}

export interface DialerLeadDetails {
  lead: DialerLeadSummary & {
    description: string | null;
    sourceName: string;
    nextFollowUpAt: string | null;
    priority: string;
  };
  recentNotes: { id: string; body: string; createdAt: string }[];
  previousCalls: CallView[];
}

export async function getDialerLeadDetails(
  actor: Actor,
  leadId: string,
): Promise<DialerLeadDetails> {
  requirePermission(actor, "dialer.view");
  const lead = await requireLeadView(actor, leadId);
  const [full, notes, callScope] = await Promise.all([
    db.lead.findUniqueOrThrow({
      where: { id: lead.id },
      include: {
        source: { select: { name: true } },
        assignedTo: { select: { name: true } },
      },
    }),
    db.leadNote.findMany({
      where: { leadId: lead.id },
      orderBy: { createdAt: "desc" },
      take: 3,
      select: { id: true, body: true, createdAt: true },
    }),
    callAccessWhere(actor),
  ]);
  const calls = await db.telephonyCall.findMany({
    where: { AND: [{ leadId: lead.id }, callScope] },
    orderBy: { createdAt: "desc" },
    take: 5,
    include: CALL_INCLUDE,
  });
  return {
    lead: {
      id: full.id,
      leadNumber: full.leadNumber,
      fullName: full.fullName,
      phone: full.phone,
      alternatePhone: full.alternatePhone,
      email: full.email,
      companyName: full.companyName,
      status: full.status,
      assignedToName: full.assignedTo?.name ?? null,
      lastContactedAt: full.lastContactedAt?.toISOString() ?? null,
      description: full.description,
      sourceName: full.source.name,
      nextFollowUpAt: full.nextFollowUpAt?.toISOString() ?? null,
      priority: full.priority,
    },
    recentNotes: notes.map((n) => ({
      id: n.id,
      body: n.body,
      createdAt: n.createdAt.toISOString(),
    })),
    previousCalls: calls.map(mapCall),
  };
}

export interface InitiateManualCallInput {
  leadId?: string | null;
  campaignId?: string | null;
  destinationNumber?: string | null;
  useAlternatePhone?: boolean;
}

export async function initiateManualCall(
  actor: Actor,
  input: InitiateManualCallInput,
  ipAddress?: string | null,
  opts: ServiceOptions = {},
): Promise<CallView> {
  requirePermission(actor, "calls.dial");
  const provider = opts.provider ?? getTelephonyProvider();
  const exotelProvider = await getOrCreateExotelProvider();

  const fail = async (message: string, code: "INVALID" | "FORBIDDEN" = "INVALID") => {
    await recordAudit({
      actorId: actor.id,
      action: "CALL_INITIATION_FAILED",
      entityType: "telephony_provider",
      entityId: exotelProvider.id,
      metadata: { reason: message.slice(0, 200) },
      ipAddress: ipAddress ?? null,
    });
    throw new AppError(code, message);
  };

  const runtimeEnv = await getEffectiveEnv();
  const requirePresence =
    (runtimeEnv.TELEPHONY_REQUIRE_AGENT_PRESENCE ?? "true") === "true";
  const requireTelephonyReady =
    runtimeEnv.TELEPHONY_REQUIRE_TELEPHONY_READY === "true";
  const maxConcurrent = Math.max(
    1,
    Math.min(
      50,
      Number.parseInt(runtimeEnv.TELEPHONY_MAX_CONCURRENT_CALLS ?? "20", 10) ||
        20,
    ),
  );

  // 1. Presence and telephony readiness follow the saved requirements.
  if (requirePresence) {
    const presence = await getOrCreatePresence(actor.id);
    if (presence.status !== "AVAILABLE") {
      return fail(
        "Your presence is not Available. Set your status to Available before calling.",
      );
    }
  }
  if (requireTelephonyReady) {
    const session = await db.agentTelephonySession.findFirst({
      where: { userId: actor.id, connectionStatus: "CONNECTED" },
      select: { id: true },
    });
    if (!session) {
      return fail(
        "Telephony readiness is required. Connect your agent telephony session before calling.",
      );
    }
  }

  // 2. Telephony gate (names only, never values).
  const gate = await getDialerGate();
  if (!gate.configured) {
    return fail(
      `Calling is not configured. Missing server variables: ${gate.missingVariables.join(", ")}.`,
    );
  }
  if (!gate.manualCallingEnabled) {
    return fail(
      "Manual calling is disabled. An administrator must set EXOTEL_MANUAL_CALLING_ENABLED=true after account verification.",
    );
  }
  if (!gate.callerIdConfigured) {
    return fail("EXOTEL_CALLER_ID is not set on the server.");
  }
  if (!gate.agentFromConfigured) {
    return fail("EXOTEL_AGENT_FROM_NUMBER is not set on the server.");
  }
  if (!gate.callbackConfigured) {
    return fail("No callback URL is configured on the server (EXOTEL_WEBHOOK_URL).");
  }
  if (!gate.withinCallingWindow) {
    return fail("Outside the configured calling window (Asia/Kolkata).");
  }

  // 3. Resolve destination and lead/campaign context with authorization.
  let leadId: string | null = null;
  let campaignId: string | null = null;
  let destinationDigits: string;

  if (input.leadId) {
    const lead = await requireLeadView(actor, input.leadId);
    if (lead.deletedAt) {
      throw new AppError("NOT_FOUND", "Lead not found.");
    }
    if (lead.status === "DND") {
      return fail("This lead is marked Do Not Call (DND). The call was blocked.");
    }
    leadId = lead.id;
    const rawDestination =
      input.useAlternatePhone && lead.alternatePhone
        ? lead.alternatePhone
        : lead.phone;
    const normalized = normalizePhone(rawDestination);
    if (!normalized.ok) {
      return fail("The lead phone number is not valid.");
    }
    destinationDigits = normalized.normalized;

    if (input.campaignId) {
      if (!isUuid(input.campaignId)) {
        throw new AppError("NOT_FOUND", "Campaign not found.");
      }
      await requireCampaignView(actor, input.campaignId);
      const row = await db.campaignLead.findFirst({
        where: {
          campaignId: input.campaignId,
          leadId: lead.id,
          isActive: true,
          removedAt: null,
        },
        select: { id: true },
      });
      if (!row) {
        return fail("This lead is not an active member of that campaign.");
      }
      campaignId = input.campaignId;
    }
  } else {
    const raw = (input.destinationNumber ?? "").trim();
    if (!raw) {
      return fail("Enter a phone number or select a lead.");
    }
    const normalized = normalizePhone(raw);
    if (!normalized.ok) {
      return fail(normalized.message);
    }
    destinationDigits = normalized.normalized;
    // Block a manual number that belongs to a DND lead in the caller's scope.
    const scope = await leadAccessWhere(actor);
    const dndLead = await db.lead.findFirst({
      where: {
        AND: [
          scope,
          {
            OR: [
              { normalizedPhone: destinationDigits },
              { alternatePhoneNormalized: destinationDigits },
            ],
          },
          { status: "DND" },
          { deletedAt: null },
        ],
      },
      select: { id: true },
    });
    if (dndLead) {
      return fail("That number belongs to a lead marked Do Not Call (DND). The call was blocked.");
    }
  }

  if (!destinationDigits.startsWith("91") || destinationDigits.length !== 12) {
    return fail("Stage 6 manual calling supports Indian numbers only.");
  }

  // 4. One active outbound call per agent, plus the workspace cap.
  const activeCalls = await db.telephonyCall.count({
    where: { status: { in: [...ACTIVE_CALL_STATUSES] } },
  });
  if (activeCalls >= maxConcurrent) {
    return fail(
      "The workspace has reached its maximum concurrent calls. Wait for a call to finish.",
    );
  }
  const active = await db.telephonyCall.findFirst({
    where: {
      agentId: actor.id,
      status: { in: [...ACTIVE_CALL_STATUSES] },
    },
    select: { id: true },
  });
  if (active) {
    return fail(
      "You already have an active call. Wait for it to finish before calling again.",
    );
  }

  const config = getExotelConfig(runtimeEnv);
  const callerId = config?.callerId ?? runtimeEnv.EXOTEL_CALLER_ID?.trim();
  const agentFrom = runtimeEnv.EXOTEL_AGENT_FROM_NUMBER?.trim();
  const callbackUrl = buildExotelStatusCallbackUrl(runtimeEnv);
  if (!callerId || !agentFrom || !callbackUrl) {
    return fail("Calling configuration is incomplete on the server.");
  }

  // 5. Record the attempt, then call the provider once.
  const call = await db.telephonyCall.create({
    data: {
      providerId: exotelProvider.id,
      agentId: actor.id,
      initiatedById: actor.id,
      leadId,
      campaignId,
      direction: "OUTBOUND",
      status: "INITIATED",
      isTestCall: false,
      destinationNumber: destinationDigits,
    },
  });

  try {
    const initiated = await provider.initiateCall({
      from: agentFrom,
      to: `+${destinationDigits}`,
      callerId,
      record: isRecordingEnabled(runtimeEnv),
      statusCallbackUrl: callbackUrl,
      customField: call.id,
    });
    const updated = await db.telephonyCall.update({
      where: { id: call.id },
      data: {
        providerCallId: initiated.providerCallId,
        status: initiated.status,
        startedAt: new Date(),
      },
      include: CALL_INCLUDE,
    });
    await recordAudit({
      actorId: actor.id,
      action: "CALL_INITIATED",
      entityType: "telephony_call",
      entityId: call.id,
      metadata: {
        providerCallId: initiated.providerCallId,
        status: initiated.status,
        leadId: leadId ?? null,
        campaignId: campaignId ?? null,      },
      ipAddress: ipAddress ?? null,
    });
    if (leadId) {
      await db.$transaction(async (tx) => {
        await addLeadActivity(tx, {
          leadId,
          actorId: actor.id,
          type: "CALL_PLACED",
          summary: `Call placed (${CALL_STATUS_LABELS[initiated.status]})`,
          metadata: { callId: call.id },
        });
      });
    }
    return mapCall(updated);
  } catch (error) {
    const reason =
      error instanceof Error ? error.message.slice(0, 200) : "Provider request failed.";
    await db.telephonyCall.update({
      where: { id: call.id },
      data: { status: "FAILED", failureReason: reason, endedAt: new Date() },
    });
    await recordAudit({
      actorId: actor.id,
      action: "CALL_INITIATION_FAILED",
      entityType: "telephony_call",
      entityId: call.id,
      metadata: { reason: reason.slice(0, 200) },
      ipAddress: ipAddress ?? null,
    });
    throw new AppError("INVALID", "Exotel did not accept the call. " + reason);
  }
}

export async function getCallForActor(
  actor: Actor,
  callId: string,
): Promise<CallView> {
  requirePermission(actor, "calls.viewOwn");
  if (!isUuid(callId)) {
    throw new AppError("NOT_FOUND", "Call not found.");
  }
  const scope = await callAccessWhere(actor);
  const call = await db.telephonyCall.findFirst({
    where: { AND: [{ id: callId }, scope] },
    include: CALL_INCLUDE,
  });
  if (!call) {
    throw new AppError("NOT_FOUND", "Call not found.");
  }
  return mapCall(call);
}

export async function refreshCallStatus(
  actor: Actor,
  callId: string,
  opts: ServiceOptions = {},
): Promise<CallView> {
  requirePermission(actor, "calls.viewOwn");
  if (!isUuid(callId)) {
    throw new AppError("NOT_FOUND", "Call not found.");
  }
  const scope = await callAccessWhere(actor);
  const call = await db.telephonyCall.findFirst({
    where: { AND: [{ id: callId }, scope] },
  });
  if (!call) {
    throw new AppError("NOT_FOUND", "Call not found.");
  }
  if (TERMINAL_CALL_STATUSES.includes(call.status) || !call.providerCallId) {
    const fresh = await db.telephonyCall.findUniqueOrThrow({
      where: { id: call.id },
      include: CALL_INCLUDE,
    });
    return mapCall(fresh);
  }
  const provider = opts.provider ?? getTelephonyProvider();
  try {
    const details = await provider.getCallDetails(call.providerCallId);
    const storedTerminal = TERMINAL_CALL_STATUSES.includes(call.status);
    const updated = await db.telephonyCall.update({
      where: { id: call.id },
      data: {
        status: storedTerminal ? call.status : details.status,
        startedAt: call.startedAt ?? details.startedAt,
        endedAt: call.endedAt ?? details.endedAt,
        durationSeconds: call.durationSeconds ?? details.durationSeconds,
      },
      include: CALL_INCLUDE,
    });
    return mapCall(updated);
  } catch {
    const fresh = await db.telephonyCall.findUniqueOrThrow({
      where: { id: call.id },
      include: CALL_INCLUDE,
    });
    return mapCall(fresh);
  }
}

export interface SubmitDispositionInput {
  disposition: CallDisposition;
  notes?: string | null;
  callbackAt?: string | null;
}

export async function submitDisposition(
  actor: Actor,
  callId: string,
  input: SubmitDispositionInput,
  ipAddress?: string | null,
): Promise<CallView> {
  requirePermission(actor, "calls.disposition");
  if (!isUuid(callId)) {
    throw new AppError("NOT_FOUND", "Call not found.");
  }
  const scope = await callAccessWhere(actor);
  const call = await db.telephonyCall.findFirst({
    where: { AND: [{ id: callId }, scope] },
  });
  if (!call) {
    throw new AppError("NOT_FOUND", "Call not found.");
  }
  if (!TERMINAL_CALL_STATUSES.includes(call.status)) {
    throw new AppError(
      "INVALID",
      "A disposition can be submitted only after the call has finished.",
    );
  }
  const notes = (input.notes ?? "").trim().slice(0, 2000) || null;
  const now = new Date();

  const updated = await db.$transaction(async (tx) => {
    const row = await tx.telephonyCall.update({
      where: { id: call.id },
      data: {
        disposition: input.disposition,
        dispositionNotes: notes,
        dispositionById: actor.id,
        dispositionAt: now,
      },
      include: CALL_INCLUDE,
    });
    if (call.leadId) {
      await tx.lead.update({
        where: { id: call.leadId },
        data: { lastContactedAt: now },
      });
      await addLeadActivity(tx, {
        leadId: call.leadId,
        actorId: actor.id,
        type: "CALL_DISPOSITION",
        summary: `Call disposition: ${DISPOSITION_LABELS[input.disposition]}`,
        metadata: { callId: call.id, disposition: input.disposition },
      });
    }
    return row;
  });

  if (input.disposition === "CALLBACK_REQUESTED" && call.leadId && input.callbackAt) {
    await setNextFollowUp(actor, call.leadId, input.callbackAt, ipAddress);
    // Stage 8: also keep a real FollowUp row linked to this call. Best-effort
    // after the pointer sync; a linkage failure must not lose the disposition.
    try {
      await createCallbackFollowUp(
        actor,
        {
          leadId: call.leadId,
          callId: call.id,
          callbackAtISO: input.callbackAt,
          campaignId: call.campaignId ?? null,
          agentId: call.agentId ?? null,
        },
        ipAddress,
      );
    } catch {
      // Lead.nextFollowUpAt already records the callback time.
    }
  }

  await recordAudit({
    actorId: actor.id,
    action: "CALL_DISPOSITION_SUBMITTED",
    entityType: "telephony_call",
    entityId: call.id,
    metadata: {
      disposition: input.disposition,
      leadId: call.leadId ?? null,
    },
    ipAddress: ipAddress ?? null,
  });

  return mapCall(updated);
}

export interface CallHistoryQuery {
  page?: number;
  pageSize?: number;
  status?: string;
  disposition?: string;
  q?: string;
}

export async function listCallHistory(
  actor: Actor,
  query: CallHistoryQuery = {},
) {
  requirePermission(actor, "calls.viewOwn");
  const page = Math.max(1, Math.min(10000, Math.floor(query.page ?? 1) || 1));
  const pageSize = Math.max(1, Math.min(50, Math.floor(query.pageSize ?? 20) || 20));
  const scope = await callAccessWhere(actor);

  const and: Prisma.TelephonyCallWhereInput[] = [scope];
  if (query.status && (Object.keys(CALL_STATUS_LABELS) as string[]).includes(query.status)) {
    and.push({ status: query.status as TelephonyCallStatus });
  }
  if (
    query.disposition &&
    (Object.keys(DISPOSITION_LABELS) as string[]).includes(query.disposition)
  ) {
    and.push({ disposition: query.disposition as CallDisposition });
  }
  const q = (query.q ?? "").trim();
  if (q) {
    and.push({
      OR: [
        { lead: { fullName: { contains: q, mode: "insensitive" } } },
        { campaign: { name: { contains: q, mode: "insensitive" } } },
        { agent: { name: { contains: q, mode: "insensitive" } } },
        { destinationNumber: { contains: q.replace(/\D/g, "") } },
      ],
    });
  }

  const where: Prisma.TelephonyCallWhereInput = { AND: and };
  const [total, rows] = await Promise.all([
    db.telephonyCall.count({ where }),
    db.telephonyCall.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: CALL_INCLUDE,
    }),
  ]);
  return {
    items: rows.map(mapCall),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}
