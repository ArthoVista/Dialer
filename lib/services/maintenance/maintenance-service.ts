import { db } from "@/lib/db";
import { errorName, log } from "@/lib/observability/logger";
import { expireStaleReservations } from "@/lib/services/progressive/lead-reservation-service";
import { forcePresenceOffline } from "@/lib/services/presence";
import { deriveFollowUpStatus } from "@/lib/services/followups/followups";
import { processPendingRecordings } from "@/lib/services/recordings/ingest-service";
import { purgeExpiredRecordings } from "@/lib/services/recordings/retention-service";

/**
 * Stage 9 maintenance sweep. Idempotent and safe to run repeatedly.
 *
 * - Expires stale progressive reservations (existing service, active-call
 *   guarded, status-guarded). Never reserves, never calls.
 * - Forces OFFLINE presence for agents whose heartbeat is older than
 *   5 minutes (tab closed without logout).
 * - Deletes expired sessions and login attempts older than 30 days.
 * - Counts overdue follow-ups for the log line only. OVERDUE stays derived;
 *   no reminder is sent and nothing is dialed because a follow-up is due.
 * - Counts stuck webhook events (RECEIVED > 1 hour) for operators. They are
 *   NOT auto-reprocessed: Exotel retry semantics and idempotency keys are
 *   provider-owned; a human reviews the FAILED/RECEIVED rows.
 */
export interface SweepReport {
  expiredReservations: number;
  offlinedAgents: number;
  deletedSessions: number;
  prunedLoginAttempts: number;
  overdueFollowUps: number;
  stuckWebhookEvents: number;
  recordingsStored: number;
  recordingsFailed: number;
  recordingsPurged: number;
}

const HEARTBEAT_STALE_MS = 5 * 60 * 1000;
const LOGIN_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const STUCK_WEBHOOK_MS = 60 * 60 * 1000;
const BATCH = 100;

export async function runMaintenanceSweep(
  now: Date = new Date(),
): Promise<SweepReport> {
  const report: SweepReport = {
    expiredReservations: 0,
    offlinedAgents: 0,
    deletedSessions: 0,
    prunedLoginAttempts: 0,
    overdueFollowUps: 0,
    stuckWebhookEvents: 0,
    recordingsStored: 0,
    recordingsFailed: 0,
    recordingsPurged: 0,
  };

  try {
    report.expiredReservations = await expireStaleReservations();
  } catch (error) {
    log("error", "sweep_reservation_expiry_failed", { errorName: errorName(error) });
  }

  try {
    const stale = await db.agentPresence.findMany({
      where: {
        status: { not: "OFFLINE" },
        lastHeartbeatAt: { lt: new Date(now.getTime() - HEARTBEAT_STALE_MS) },
      },
      select: { userId: true },
      take: BATCH,
    });
    for (const row of stale) {
      await forcePresenceOffline(row.userId, "Heartbeat stale");
      report.offlinedAgents += 1;
    }
  } catch (error) {
    log("error", "sweep_presence_failed", { errorName: errorName(error) });
  }

  try {
    const deleted = await db.session.deleteMany({
      where: { expiresAt: { lt: now } },
    });
    report.deletedSessions = deleted.count;
  } catch (error) {
    log("error", "sweep_session_cleanup_failed", { errorName: errorName(error) });
  }

  try {
    const pruned = await db.loginAttempt.deleteMany({
      where: { createdAt: { lt: new Date(now.getTime() - LOGIN_RETENTION_MS) } },
    });
    report.prunedLoginAttempts = pruned.count;
  } catch (error) {
    log("error", "sweep_login_prune_failed", { errorName: errorName(error) });
  }

  try {
    // Derived status only — read-only count for operator visibility.
    report.overdueFollowUps = await db.followUp.count({
      where: { status: "PENDING", scheduledAt: { lt: now } },
    });
    void deriveFollowUpStatus;
  } catch (error) {
    log("error", "sweep_followup_count_failed", { errorName: errorName(error) });
  }

  try {
    // Recording ingestion and retention. Both no-op safely when recording or
    // private storage is not configured.
    const ingest = await processPendingRecordings(10, { now: () => now });
    report.recordingsStored = ingest.stored;
    report.recordingsFailed = ingest.failed;
    const purge = await purgeExpiredRecordings(now);
    report.recordingsPurged = purge.purged;
  } catch (error) {
    log("error", "sweep_recordings_failed", { errorName: errorName(error) });
  }

  try {
    report.stuckWebhookEvents = await db.telephonyWebhookEvent.count({
      where: {
        status: "RECEIVED",
        receivedAt: { lt: new Date(now.getTime() - STUCK_WEBHOOK_MS) },
      },
    });
  } catch (error) {
    log("error", "sweep_webhook_count_failed", { errorName: errorName(error) });
  }

  return report;
}
