import { recordAudit } from "@/lib/auth/audit";
import { db } from "@/lib/db";
import { errorName, log } from "@/lib/observability/logger";
import { getRecordingStorage } from "@/lib/recordings/s3-storage";
import type { PrivateRecordingStorage } from "@/lib/recordings/storage";

/**
 * Retention cleanup. Legal hold is NOT implemented: the app cannot know that
 * a hold exists, so operators must disable retention (or the worker) for any
 * matter under hold. Documented as a limitation in docs/CALL_RECORDING.md.
 *
 * Idempotent: only AVAILABLE rows past their expiry are considered. A failed
 * storage delete leaves the row AVAILABLE so the next sweep retries.
 */
export interface PurgeReport {
  purged: number;
  failed: number;
  skipped: number;
}

export interface RetentionDeps {
  storage?: PrivateRecordingStorage | null;
}

export async function purgeExpiredRecordings(
  now: Date = new Date(),
  deps: RetentionDeps = {},
): Promise<PurgeReport> {
  const report: PurgeReport = { purged: 0, failed: 0, skipped: 0 };
  const storage = deps.storage === undefined ? getRecordingStorage() : deps.storage;
  if (!storage) {
    report.skipped = 1;
    return report;
  }

  const due = await db.callRecording.findMany({
    where: {
      status: "AVAILABLE",
      retentionExpiresAt: { lte: now },
    },
    orderBy: { retentionExpiresAt: "asc" },
    take: 50,
    select: { id: true, callId: true, storageKey: true },
  });

  for (const row of due) {
    if (!row.storageKey) {
      await db.callRecording.update({
        where: { id: row.id },
        data: { status: "DELETED", deletedAt: now, failureReason: null },
      });
      report.purged += 1;
      continue;
    }
    try {
      await storage.deleteObject(row.storageKey);
    } catch (error) {
      report.failed += 1;
      log("warn", "recording_delete_failed", {
        recordingId: row.id,
        errorName: errorName(error),
      });
      await db.callRecording.update({
        where: { id: row.id },
        data: {
          failureReason: "Storage deletion failed. The worker will retry.",
        },
      });
      continue;
    }

    await db.callRecording.update({
      where: { id: row.id },
      data: {
        status: "DELETED",
        deletedAt: now,
        failureReason: null,
      },
    });
    await recordAudit({
      actorId: null,
      action: "RECORDING_DELETED",
      entityType: "call_recording",
      entityId: row.id,
      metadata: { callId: row.callId, reason: "retention_expired" },
    });
    report.purged += 1;
  }

  return report;
}
