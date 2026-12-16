import { requirePermission, type Actor } from "@/lib/auth/authorization";
import { recordAudit } from "@/lib/auth/audit";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { errorName, log } from "@/lib/observability/logger";
import {
  getRuntimeRecordingConfig,
  getRuntimeRecordingStorage,
  getRuntimeStorageForProvider,
} from "@/lib/recordings/runtime";
import type { PrivateRecordingStorage } from "@/lib/recordings/storage";
import {
  STORAGE_PROVIDER_LABELS,
  isValidStorageProvider,
} from "@/lib/recordings/storage/types";
import { isUuid } from "@/lib/services/leads/access";
import { callAccessWhere } from "@/lib/services/telephony/manual-call-service";

/**
 * Authorized recording access.
 *
 * Scope is applied in the database through the existing call scope helper:
 * Super Admin/Admin = all, Manager = managed teams + self, Agent = own calls.
 * Object keys and credentials never leave the server; only a short-lived
 * signed URL is returned, and every grant is audited.
 */

export interface RecordingMetadataView {
  id: string;
  callId: string;
  status: string;
  durationSeconds: number | null;
  mimeType: string | null;
  fileSizeBytes: number | null;
  recordedAt: Date | null;
  availableAt: Date | null;
  retentionExpiresAt: Date | null;
  failureReason: string | null;
  deletedAt: Date | null;
  createdAt: Date;
}

export type RecordingAccessMode = "play" | "download";

export interface RecordingAccessResult {
  url: string;
  expiresAt: Date;
  mimeType: string;
  fileName: string;
}

export interface RecordingServiceDeps {
  storage?: PrivateRecordingStorage | null;
}

function notPlayableMessage(status: string): string {
  switch (status) {
    case "PENDING":
    case "PROCESSING":
      return "This recording is still processing. Try again after the call is fully stored.";
    case "FAILED":
      return "This recording could not be retrieved.";
    case "DELETED":
    case "EXPIRED":
      return "This recording has expired or was deleted.";
    default:
      return "No recording is available for this call.";
  }
}

async function loadRecordingForActor(actor: Actor, recordingId: string) {
  if (!isUuid(recordingId)) {
    throw new AppError("NOT_FOUND", "Recording not found.");
  }
  const scope = await callAccessWhere(actor);
  const recording = await db.callRecording.findFirst({
    where: { id: recordingId, call: { is: scope } },
    include: { call: { select: { id: true, agentId: true } } },
  });
  if (!recording) {
    throw new AppError("NOT_FOUND", "Recording not found.");
  }
  return recording;
}

function toView(row: {
  id: string;
  callId: string;
  status: string;
  durationSeconds: number | null;
  mimeType: string | null;
  fileSizeBytes: number | null;
  recordedAt: Date | null;
  availableAt: Date | null;
  retentionExpiresAt: Date | null;
  failureReason: string | null;
  deletedAt: Date | null;
  createdAt: Date;
}): RecordingMetadataView {
  return {
    id: row.id,
    callId: row.callId,
    status: row.status,
    durationSeconds: row.durationSeconds,
    mimeType: row.mimeType,
    fileSizeBytes: row.fileSizeBytes,
    recordedAt: row.recordedAt,
    availableAt: row.availableAt,
    retentionExpiresAt: row.retentionExpiresAt,
    failureReason: row.failureReason,
    deletedAt: row.deletedAt,
    createdAt: row.createdAt,
  };
}

export async function getRecordingMetadata(
  actor: Actor,
  recordingId: string,
): Promise<RecordingMetadataView> {
  requirePermission(actor, "recordings.view");
  const recording = await loadRecordingForActor(actor, recordingId);
  return toView(recording);
}

function fileExtension(mimeType: string | null): string {
  if (!mimeType) return "mp3";
  if (mimeType.includes("wav")) return "wav";
  if (mimeType.includes("ogg")) return "ogg";
  if (mimeType.includes("mp4") || mimeType.includes("m4a")) return "m4a";
  return "mp3";
}

/**
 * Authorize one playback or download request and return a short-lived URL.
 * Verifies existence in private storage so a missing object never looks
 * playable.
 */
export async function getRecordingAccess(
  actor: Actor,
  recordingId: string,
  mode: RecordingAccessMode,
  ipAddress?: string | null,
  deps: RecordingServiceDeps = {},
): Promise<RecordingAccessResult> {
  requirePermission(actor, mode === "download" ? "recordings.download" : "recordings.play");

  const recording = await loadRecordingForActor(actor, recordingId);

  if (recording.status !== "AVAILABLE") {
    throw new AppError("INVALID", notPlayableMessage(recording.status));
  }
  if (!recording.storageKey) {
    throw new AppError("INVALID", "This recording has no stored audio.");
  }

  // Playback uses the provider stored on the recording, not blindly the
  // currently selected provider. Old-provider credentials must stay valid
  // while old recordings remain stored there.
  let storage: PrivateRecordingStorage | null;
  if (deps.storage !== undefined) {
    storage = deps.storage;
  } else if (recording.storageProvider) {
    if (!isValidStorageProvider(recording.storageProvider)) {
      throw new AppError(
        "INVALID",
        "This recording's storage provider is not supported.",
      );
    }
    storage = await getRuntimeStorageForProvider(recording.storageProvider);
    if (!storage) {
      throw new AppError(
        "INVALID",
        `Recording storage for ${STORAGE_PROVIDER_LABELS[recording.storageProvider]} is not configured on this server. Old-provider storage settings are needed to access this recording.`,
      );
    }
  } else {
    storage = await getRuntimeRecordingStorage();
  }
  if (!storage) {
    throw new AppError(
      "INVALID",
      "Private recording storage is not configured on this server.",
    );
  }

  let exists = false;
  try {
    const head = await storage.headObject(recording.storageKey);
    exists = head.exists;
  } catch (error) {
    log("warn", "recording_storage_check_failed", {
      recordingId: recording.id,
      errorName: errorName(error),
    });
    throw new AppError("INVALID", "Recording storage is unavailable right now.");
  }
  if (!exists) {
    await db.callRecording.update({
      where: { id: recording.id },
      data: {
        status: "FAILED",
        failureReason: "The stored recording object is missing.",
      },
    });
    throw new AppError("INVALID", "This recording is not accessible right now.");
  }

  const config = await getRuntimeRecordingConfig();
  const mimeType = recording.mimeType ?? "audio/mpeg";
  const fileName = `call-recording-${recording.id.slice(0, 8)}.${fileExtension(mimeType)}`;
  const expiresAt = new Date(Date.now() + config.signedUrlTtlSeconds * 1000);

  let url: string;
  try {
    url = await storage.createSignedGetUrl({
      key: recording.storageKey,
      expiresInSeconds: config.signedUrlTtlSeconds,
      downloadFileName: mode === "download" ? fileName : undefined,
    });
  } catch (error) {
    log("warn", "recording_sign_failed", {
      recordingId: recording.id,
      errorName: errorName(error),
    });
    throw new AppError("INVALID", "Playback is unavailable right now.");
  }

  await recordAudit({
    actorId: actor.id,
    action: mode === "download" ? "RECORDING_DOWNLOADED" : "RECORDING_PLAYED",
    entityType: "call_recording",
    entityId: recording.id,
    metadata: {
      callId: recording.callId,
      mode,
      expiresInSeconds: config.signedUrlTtlSeconds,
    },
    ipAddress: ipAddress ?? null,
  });

  return { url, expiresAt, mimeType, fileName };
}
