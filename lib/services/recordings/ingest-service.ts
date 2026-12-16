import { recordAudit } from "@/lib/auth/audit";
import { db } from "@/lib/db";
import { errorName, log } from "@/lib/observability/logger";
import { retentionExpiresAt } from "@/lib/recordings/config";
import {
  getRuntimeRecordingConfig,
  getRuntimeRecordingStorage,
} from "@/lib/recordings/runtime";
import {
  recordingStorageKey,
  type PrivateRecordingStorage,
} from "@/lib/recordings/storage";
import { checkRecordingUrl } from "@/lib/recordings/url";
import type { TelephonyProviderAdapter } from "@/lib/telephony/provider";

/**
 * Recording ingestion.
 *
 * Exotel sends a temporary recording URL in its status callback and Call
 * Details. We keep only the file-name reference at callback time, then the
 * worker fetches the audio from the provider, validates the URL host, uploads
 * it to private storage, and only then marks the row AVAILABLE.
 *
 * Nothing here invents a provider endpoint or trusts a callback URL. The URL
 * used for the download is read from the documented Call Details API.
 */

export const MAX_RETRIEVAL_ATTEMPTS = 5;
const FETCH_TIMEOUT_MS = 30_000;
const BACKOFF_MS = [0, 60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000];

export type RecordingProcessOutcome =
  | "AVAILABLE"
  | "RETRY"
  | "FAILED"
  | "NOT_AVAILABLE"
  | "SKIPPED"
  | "MISSING";

export interface RecordingProcessResult {
  outcome: RecordingProcessOutcome;
  message: string;
}

export interface RecordingIngestDeps {
  provider?: Pick<TelephonyProviderAdapter, "getCallDetails">;
  storage?: PrivateRecordingStorage | null;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

function backoffMs(attempts: number): number {
  return BACKOFF_MS[Math.min(attempts, BACKOFF_MS.length - 1)] ?? 0;
}

async function markFailed(
  recordingId: string,
  reason: string,
  now: Date,
): Promise<void> {
  await db.callRecording.update({
    where: { id: recordingId },
    data: {
      status: "FAILED",
      failureReason: reason.slice(0, 300),
      lastRetrievalAttemptAt: now,
    },
  });
  await recordAudit({
    actorId: null,
    action: "RECORDING_PROCESSING_FAILED",
    entityType: "call_recording",
    entityId: recordingId,
    metadata: { reason: reason.slice(0, 200) },
  });
}

function safeExtension(providerRef: string | null): string | null {
  if (!providerRef) return "mp3";
  const match = providerRef.match(/\.([A-Za-z0-9]{1,8})$/);
  return match ? match[1] : "mp3";
}

export async function processRecording(
  recordingId: string,
  deps: RecordingIngestDeps = {},
): Promise<RecordingProcessResult> {
  const now = deps.now ? deps.now() : new Date();
  const config = await getRuntimeRecordingConfig();
  const storage =
    deps.storage === undefined
      ? await getRuntimeRecordingStorage()
      : deps.storage;

  const recording = await db.callRecording.findUnique({
    where: { id: recordingId },
    include: {
      call: { select: { id: true, providerCallId: true, endedAt: true, startedAt: true } },
    },
  });
  if (!recording) return { outcome: "MISSING", message: "Recording not found." };
  if (recording.status !== "PENDING" && recording.status !== "PROCESSING") {
    return { outcome: "SKIPPED", message: "Recording is not pending." };
  }
  if (recording.lastRetrievalAttemptAt) {
    const elapsed = now.getTime() - recording.lastRetrievalAttemptAt.getTime();
    if (elapsed < backoffMs(recording.retrievalAttempts)) {
      return { outcome: "RETRY", message: "Waiting before the next attempt." };
    }
  }
  if (!config.enabled) {
    await db.callRecording.update({
      where: { id: recording.id },
      data: {
        status: "NOT_AVAILABLE",
        failureReason: "Call recording is disabled on this server.",
        lastRetrievalAttemptAt: now,
      },
    });
    return { outcome: "NOT_AVAILABLE", message: "Recording is disabled." };
  }
  if (!storage) {
    await db.callRecording.update({
      where: { id: recording.id },
      data: {
        status: "NOT_AVAILABLE",
        failureReason: "Private recording storage is not configured.",
        lastRetrievalAttemptAt: now,
      },
    });
    return { outcome: "NOT_AVAILABLE", message: "Storage is not configured." };
  }
  if (!recording.providerRef) {
    await markFailed(recording.id, "The provider did not supply a recording reference.", now);
    return { outcome: "FAILED", message: "No provider recording reference." };
  }
  if (!recording.call.providerCallId) {
    await markFailed(recording.id, "The call has no provider reference.", now);
    return { outcome: "FAILED", message: "Call has no provider reference." };
  }

  const attempts = recording.retrievalAttempts + 1;
  await db.callRecording.update({
    where: { id: recording.id },
    data: {
      status: "PROCESSING",
      retrievalAttempts: attempts,
      processingStartedAt: recording.processingStartedAt ?? now,
      lastRetrievalAttemptAt: now,
    },
  });

  const provider =
    deps.provider ??
    (await import("@/lib/telephony/provider")).getTelephonyProvider();

  let recordingUrl: string | null = null;
  try {
    const details = await provider.getCallDetails(recording.call.providerCallId);
    recordingUrl = details.recordingUrl;
  } catch (error) {
    log("warn", "recording_details_failed", {
      recordingId: recording.id,
      errorName: errorName(error),
    });
    if (attempts >= MAX_RETRIEVAL_ATTEMPTS) {
      await markFailed(
        recording.id,
        "The provider call details could not be read after retries.",
        now,
      );
      return { outcome: "FAILED", message: "Provider details failed." };
    }
    await db.callRecording.update({
      where: { id: recording.id },
      data: { failureReason: "The provider details could not be read. Retrying." },
    });
    return { outcome: "RETRY", message: "Provider details failed; will retry." };
  }

  if (!recordingUrl) {
    if (attempts >= MAX_RETRIEVAL_ATTEMPTS) {
      await markFailed(
        recording.id,
        "The provider did not make the recording available after retries.",
        now,
      );
      return { outcome: "FAILED", message: "Recording never became available." };
    }
    await db.callRecording.update({
      where: { id: recording.id },
      data: { failureReason: "The provider has not delivered the recording yet." },
    });
    return { outcome: "RETRY", message: "Recording is not available yet." };
  }

  const urlCheck = checkRecordingUrl(recordingUrl, config.allowedHosts);
  if (!urlCheck.ok) {
    await markFailed(recording.id, urlCheck.reason, now);
    return { outcome: "FAILED", message: "Provider recording URL was rejected." };
  }

  const fetchImpl = deps.fetchImpl ?? fetch;
  let bytes: Uint8Array;
  let contentType = "audio/mpeg";
  try {
    const response = await fetchImpl(recordingUrl, {
      method: "GET",
      redirect: "error",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!response.ok) {
      if (attempts >= MAX_RETRIEVAL_ATTEMPTS) {
        await markFailed(recording.id, "The provider recording could not be downloaded.", now);
        return { outcome: "FAILED", message: "Provider download failed." };
      }
      await db.callRecording.update({
        where: { id: recording.id },
        data: { failureReason: "The provider recording could not be downloaded. Retrying." },
      });
      return { outcome: "RETRY", message: "Provider download failed; will retry." };
    }
    const declared = Number.parseInt(response.headers.get("content-length") ?? "", 10);
    if (Number.isFinite(declared) && declared > config.maxFileBytes) {
      await markFailed(recording.id, "The recording file is larger than the configured limit.", now);
      return { outcome: "FAILED", message: "Recording file too large." };
    }
    const buffer = new Uint8Array(await response.arrayBuffer());
    if (buffer.byteLength === 0 || buffer.byteLength > config.maxFileBytes) {
      await markFailed(recording.id, "The recording file size is not acceptable.", now);
      return { outcome: "FAILED", message: "Recording file size is not acceptable." };
    }
    bytes = buffer;
    const headerType = response.headers.get("content-type")?.split(";")[0]?.trim();
    if (headerType && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(headerType)) {
      contentType = headerType;
    }
  } catch (error) {
    log("warn", "recording_download_failed", {
      recordingId: recording.id,
      errorName: errorName(error),
    });
    if (attempts >= MAX_RETRIEVAL_ATTEMPTS) {
      await markFailed(recording.id, "The provider recording could not be downloaded.", now);
      return { outcome: "FAILED", message: "Provider download failed." };
    }
    await db.callRecording.update({
      where: { id: recording.id },
      data: { failureReason: "The provider recording could not be downloaded. Retrying." },
    });
    return { outcome: "RETRY", message: "Provider download failed; will retry." };
  }

  const key = recordingStorageKey({
    callId: recording.callId,
    recordingId: recording.id,
    extension: safeExtension(recording.providerRef),
  });

  try {
    await storage.putObject({ key, bytes, contentType });
    // Verify the stored object with HEAD before marking it AVAILABLE.
    const head = await storage.headObject(key);
    if (!head.exists || (head.size !== null && head.size !== bytes.byteLength)) {
      throw new Error("Stored object verification failed.");
    }
  } catch (error) {
    log("warn", "recording_upload_failed", {
      recordingId: recording.id,
      errorName: errorName(error),
    });
    if (attempts >= MAX_RETRIEVAL_ATTEMPTS) {
      await markFailed(recording.id, "The recording could not be stored securely.", now);
      return { outcome: "FAILED", message: "Storage upload failed." };
    }
    await db.callRecording.update({
      where: { id: recording.id },
      data: { failureReason: "The recording could not be stored securely. Retrying." },
    });
    return { outcome: "RETRY", message: "Storage upload failed; will retry." };
  }

  const availableAt = now;
  await db.callRecording.update({
    where: { id: recording.id },
    data: {
      status: "AVAILABLE",
      storageProvider: storage.provider,
      storageKey: key,
      mimeType: contentType,
      fileSizeBytes: bytes.byteLength,
      availableAt,
      recordedAt: recording.recordedAt ?? recording.call.endedAt ?? recording.call.startedAt ?? now,
      retentionExpiresAt: retentionExpiresAt(availableAt, config.retentionDays),
      failureReason: null,
    },
  });

  await recordAudit({
    actorId: null,
    action: "RECORDING_STORED",
    entityType: "call_recording",
    entityId: recording.id,
    metadata: {
      callId: recording.callId,
      bytes: bytes.byteLength,
      storageProvider: storage.provider,
    },
  });

  return { outcome: "AVAILABLE", message: "Recording stored privately." };
}

/**
 * Claim a small batch of pending recordings for the maintenance sweep.
 * Idempotent: an already-processed row is skipped.
 */
export async function processPendingRecordings(
  limit = 10,
  deps: RecordingIngestDeps = {},
): Promise<{ processed: number; stored: number; failed: number }> {
  const now = deps.now ? deps.now() : new Date();
  const rows = await db.callRecording.findMany({
    where: { status: { in: ["PENDING", "PROCESSING"] } },
    orderBy: [{ lastRetrievalAttemptAt: "asc" }, { createdAt: "asc" }],
    take: Math.max(1, Math.min(50, limit)),
    select: { id: true },
  });

  let stored = 0;
  let failed = 0;
  let processed = 0;
  for (const row of rows) {
    try {
      const result = await processRecording(row.id, { ...deps, now: () => now });
      if (result.outcome === "SKIPPED" || result.outcome === "MISSING") continue;
      processed += 1;
      if (result.outcome === "AVAILABLE") stored += 1;
      if (result.outcome === "FAILED" || result.outcome === "NOT_AVAILABLE") failed += 1;
    } catch (error) {
      failed += 1;
      log("error", "recording_processing_failed", {
        recordingId: row.id,
        errorName: errorName(error),
      });
    }
  }
  return { processed, stored, failed };
}
