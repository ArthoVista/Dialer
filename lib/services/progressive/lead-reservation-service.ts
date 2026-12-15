import { recordAudit } from "@/lib/auth/audit";
import type { Actor } from "@/lib/auth/authorization";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ACTIVE_CALL_STATUSES } from "@/lib/services/telephony/manual-call-service";
import { leadAccessWhere } from "@/lib/services/leads/access";
import { strategyOrderBy } from "./lead-selection-service";
import { isLeadEligibleForAttempt } from "./progressive-rules-service";
import type { ProgressiveRuleView } from "./progressive-rules-service";

export const RESERVATION_TTL_MS = 5 * 60_000;

interface ReservedLead {
  reservationId: string;
  campaignLeadId: string;
  leadId: string;
  expiresAt: Date;
}

/**
 * Atomically reserve the next eligible lead.
 *
 * One transaction: eligibility is re-checked, the chosen CampaignLead row is
 * locked with FOR UPDATE SKIP LOCKED, and the reservation row is inserted.
 * The partial unique index (one ACTIVE reservation per campaign lead) is the
 * hard backstop: if two agents race, exactly one insert succeeds.
 * CRM ownership (Lead.assignedToId) is never modified.
 */
export async function reserveNextLead(
  actor: Actor,
  sessionId: string,
  campaignId: string,
  rule: ProgressiveRuleView,
  ipAddress?: string | null,
): Promise<ReservedLead | null> {
  const now = new Date();
  const retryBefore = new Date(now.getTime() - rule.retryIntervalMinutes * 60_000);
  // Lead visibility (same rules as everywhere else) as a SQL fragment.
  const scope = await leadAccessWhere(actor);
  let scopeSql:
    | { text: string; params: string[] }
    | null = null;
  if (typeof scope.assignedToId === "string") {
    scopeSql = { text: `l."assignedToId" = $PARAM::uuid`, params: [scope.assignedToId] };
  } else if (
    scope.assignedTeamId &&
    typeof scope.assignedTeamId === "object" &&
    Array.isArray((scope.assignedTeamId as { in?: string[] }).in)
  ) {
    const ids = (scope.assignedTeamId as { in: string[] }).in;
    scopeSql =
      ids.length === 0
        ? { text: "FALSE", params: [] }
        : {
            text: `l."assignedTeamId" = ANY($PARAM::uuid[]::text[])`,
            params: [`{${ids.map((i) => `"${i}"`).join(",")}}`],
          };
  }
  const orderBy = strategyOrderBy(rule.selectionStrategy);

  return db.$transaction(async (tx) => {
    const session = await tx.progressiveSession.findFirst({
      where: { id: sessionId, agentId: actor.id, campaignId },
    });
    if (!session) throw new AppError("NOT_FOUND", "Progressive session not found.");
    if (session.status === "LEAD_RESERVED" || session.status === "CALL_ACTIVE" || session.status === "CALL_INITIATING") {
      return null;
    }

    const scopeClause = scopeSql ? scopeSql.text.replace("$PARAM", "$5") : "TRUE";
    const locked = await tx.$queryRawUnsafe<{ id: string; leadId: string }[]>(
      `SELECT cl."id" AS id, cl."leadId" AS "leadId"
       FROM "CampaignLead" cl
       JOIN "Lead" l ON l."id" = cl."leadId"
       WHERE cl."campaignId" = $1::uuid
         AND cl."isActive" = true
         AND cl."removedAt" IS NULL
         AND cl."status" IN ('QUEUED','IN_PROGRESS')
         AND cl."attemptsCount" < $2
         AND (cl."lastAttemptAt" IS NULL OR cl."lastAttemptAt" <= $3)
         AND l."deletedAt" IS NULL
         AND l."status" <> 'DND'
         AND l."normalizedPhone" LIKE '91%'
         AND length(l."normalizedPhone") = 12
         AND substring(l."normalizedPhone" from 3 for 1) IN ('6','7','8','9')
         AND (l."nextFollowUpAt" IS NULL OR l."nextFollowUpAt" <= $4)
         AND ${scopeClause}
         AND NOT EXISTS (
           SELECT 1 FROM "LeadReservation" r
           WHERE r."campaignLeadId" = cl."id" AND r."status" = 'ACTIVE'
         )
         AND NOT EXISTS (
           SELECT 1 FROM "TelephonyCall" c
           WHERE c."campaignId" = $1::uuid
             AND c."leadId" = cl."leadId"
             AND c."status" IN ('INITIATED','QUEUED','RINGING','IN_PROGRESS','ANSWERED','UNKNOWN')
         )
       ORDER BY ${orderBy}
       FOR UPDATE OF cl SKIP LOCKED
       LIMIT 1`,
      campaignId,
      rule.maxAttempts,
      retryBefore,
      now,
      scopeSql?.params[0] ?? "",
    );
    const picked = locked[0];
    if (!picked) return null;

    const row = await tx.campaignLead.findUniqueOrThrow({
      where: { id: picked.id },
      include: { lead: { select: { phone: true, status: true, deletedAt: true, nextFollowUpAt: true } } },
    });
    const attemptsToday = await tx.progressiveAttempt.count({
      where: { campaignLeadId: row.id, attemptedAt: { gte: new Date(now.getTime() - 24 * 3600_000) } },
    });
    const eligible = isLeadEligibleForAttempt(
      {
        campaignLeadStatus: row.status,
        isActive: row.isActive,
        leadDeleted: row.lead.deletedAt != null,
        leadStatus: row.lead.status,
        phone: row.lead.phone,
        attemptsCount: row.attemptsCount,
        lastAttemptAt: row.lastAttemptAt,
        nextFollowUpAt: row.lead.nextFollowUpAt,
        attemptsToday,
      },
      rule,
      now,
    );
    if (!eligible) return null;

    const expiresAt = new Date(now.getTime() + RESERVATION_TTL_MS);
    const reservation = await tx.leadReservation.create({
      data: {
        campaignId,
        campaignLeadId: row.id,
        leadId: row.leadId,
        agentId: actor.id,
        sessionId,
        status: "ACTIVE",
        reservedAt: now,
        expiresAt,
      },
    });
    await tx.progressiveSession.update({
      where: { id: sessionId },
      data: {
        status: "LEAD_RESERVED",
        currentReservationId: reservation.id,
        lastActivityAt: now,
      },
    });
    void ipAddress;
    return {
      reservationId: reservation.id,
      campaignLeadId: row.id,
      leadId: row.leadId,
      expiresAt,
    };
  });
}

/** Release only when no active call uses the reservation. Idempotent. */
export async function releaseReservation(
  actor: Actor,
  reservationId: string,
  reason: string,
  ipAddress?: string | null,
): Promise<void> {
  const reservation = await db.leadReservation.findUnique({
    where: { id: reservationId },
    select: { id: true, agentId: true, status: true, callId: true, sessionId: true },
  });
  if (!reservation || reservation.status !== "ACTIVE") return;
  if (reservation.agentId !== actor.id) {
    throw new AppError("NOT_FOUND", "Reservation not found.");
  }
  if (reservation.callId) {
    const call = await db.telephonyCall.findUnique({
      where: { id: reservation.callId },
      select: { status: true },
    });
    if (call && ACTIVE_CALL_STATUSES.includes(call.status)) return;
  }
  const now = new Date();
  // Status-guarded: a concurrent consume/release wins and is never overwritten.
  const updated = await db.leadReservation.updateMany({
    where: { id: reservation.id, status: "ACTIVE" },
    data: { status: "RELEASED", releasedAt: now, releaseReason: reason.slice(0, 120) },
  });
  if (updated.count === 0) return;
  if (reservation.sessionId) {
    await db.progressiveSession.updateMany({
      where: {
        id: reservation.sessionId,
        currentReservationId: reservation.id,
        status: { in: ["LEAD_RESERVED", "READY", "WAITING"] },
      },
      data: { status: "READY", currentReservationId: null, lastActivityAt: now },
    });
  }
  await recordAudit({
    actorId: actor.id,
    action: "PROGRESSIVE_LEAD_RELEASED",
    entityType: "lead_reservation",
    entityId: reservation.id,
    metadata: { reason: reason.slice(0, 120) },
    ipAddress: ipAddress ?? null,
  });
}

/** Expire ACTIVE reservations past expiry that have no active call. Idempotent. */
export async function expireStaleReservations(campaignId?: string): Promise<number> {
  const now = new Date();
  const stale = await db.leadReservation.findMany({
    where: {
      status: "ACTIVE",
      expiresAt: { lt: now },
      ...(campaignId ? { campaignId } : {}),
    },
    select: { id: true, sessionId: true, callId: true },
    take: 100,
  });
  let expired = 0;
  for (const r of stale) {
    if (r.callId) {
      const call = await db.telephonyCall.findFirst({
        where: { id: r.callId, status: { in: [...ACTIVE_CALL_STATUSES] } },
        select: { id: true },
      });
      if (call) continue;
    }
    // Status-guarded so a reservation consumed by a real call in the same
    // moment is never overwritten to EXPIRED.
    const updated = await db.leadReservation.updateMany({
      where: { id: r.id, status: "ACTIVE" },
      data: { status: "EXPIRED", releasedAt: now, releaseReason: "EXPIRED" },
    });
    if (updated.count === 0) continue;
    if (r.sessionId) {
      await db.progressiveSession.updateMany({
        where: { id: r.sessionId, currentReservationId: r.id, status: "LEAD_RESERVED" },
        data: { status: "WAITING", currentReservationId: null, lastActivityAt: now },
      });
    }
    expired += 1;
  }
  return expired;
}

export async function getActiveReservationForAgent(agentId: string) {
  return db.leadReservation.findFirst({
    where: { agentId, status: "ACTIVE" },
    include: {
      lead: { select: { id: true, fullName: true, phone: true, companyName: true, status: true } },
    },
    orderBy: { reservedAt: "desc" },
  });
}
