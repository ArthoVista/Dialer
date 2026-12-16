import { recordAudit } from "@/lib/auth/audit";
import { db } from "@/lib/db";
import { errorName, log } from "@/lib/observability/logger";
import { getRuntimeStorageForProvider } from "@/lib/recordings/runtime";
import type { PrivateRecordingStorage } from "@/lib/recordings/storage";
import { isValidStorageProvider } from "@/lib/recordings/storage/types";

/**
 * Retention cleanup. Legal hold is NOT implemented: the app cannot know that
 * a hold exists, so operators must disable retention (or the worker) for any
 * matter under hold. Documented as a limitation in docs/CALL_RECORDING.md.
 *
 * Idempotent: only AVAILABLE rows past their expiry are considered. A failed
 * storage delete leaves the row AVAILABLE so the next sweep retries.
 *
 * Each row is deleted from the provider stored on that row
 * (CallRecording.storageProvider), not automatically from the currently
 * selected provider. A missing old-provider configuration is reported and
 * leaves the row AVAILABLE; it never marks the row DELETED.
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

  const due = await db.callRecording.findMany({
    where: {
      status: "AVAILABLE",
      retentionExpiresAt: { lte: now },
    },
    orderBy: { retentionExpiresAt: "asc" },
    take: 50,
    select: {
      id: true,
      callId: true,
      storageKey: true,
      storageProvider: true,
    },
  });

  const resolved = new Map<string, PrivateRecordingStorage | null>();
  async function storageForRow(row: {
    storageProvider: string | null;
  }): Promise<PrivateRecordingStorage | null> {
    if (deps.storage !== undefined) return deps.storage;
    if (!row.storageProvider || !isValidStorageProvider(row.storageProvider)) {
      return null;
    }
    if (resolved.has(row.storageProvider)) {
      return resolved.get(row.storageProvider) ?? null;
    }
    const driver = await getRuntimeStorageForProvider(row.storageProvider);
    resolved.set(row.storageProvider, driver);
    return driver;
  }

  for (const row of due) {
    if (!row.storageKey) {
      await db.callRecording.update({
        where: { id: row.id },
        data: { status: "DELETED", deletedAt: now, failureReason: null },
      });
      report.purged += 1;
      continue;
    }

    const storage = await storageForRow(row);
    if (!storage) {
      report.failed += 1;
      log("warn", "recording_delete_provider_unavailable", {
        recordingId: row.id,
        storageProvider: row.storageProvider ?? null,
      });
      await db.callRecording.update({
        where: { id: row.id },
        data: {
          failureReason:
            "Storage configuration for this recording's provider is missing. The worker will retry.",
        },
      });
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
