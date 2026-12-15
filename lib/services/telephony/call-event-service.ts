import { db } from "@/lib/db";
import { getRuntimeRecordingConfig } from "@/lib/recordings/runtime";
import type { NormalizedWebhookEvent } from "@/lib/telephony/types";

import { getOrCreateExotelProvider } from "./telephony-service";

const TERMINAL_STATUSES = new Set([
  "COMPLETED",
  "FAILED",
  "BUSY",
  "NO_ANSWER",
  "CANCELED",
]);

export interface WebhookProcessResult {
  outcome: "PROCESSED" | "DUPLICATE" | "IGNORED" | "FAILED";
  message: string;
}

/**
 * Persist-then-process webhook handling.
 *
 * - The event row is created first; retries with the same provider
 *   event id return DUPLICATE without side effects.
 * - Only calls created by our own test-call path are updated. An
 *   unknown provider call id is recorded on the event row but no
 *   TelephonyCall row is invented for it.
 * - First terminal state wins; later terminal updates do not rewrite
 *   history (out-of-order safe).
 * - Recording URLs are temporary: only the file-name reference and
 *   status are kept. Binaries are never stored here.
 */
export async function processExotelWebhook(
  normalized: NormalizedWebhookEvent,
): Promise<WebhookProcessResult> {
  const provider = await getOrCreateExotelProvider();

  const existing = await db.telephonyWebhookEvent.findUnique({
    where: {
      providerId_providerEventId: {
        providerId: provider.id,
        providerEventId: normalized.providerEventId,
      },
    },
    select: { id: true },
  });
  if (existing) {
    return { outcome: "DUPLICATE", message: "Duplicate event ignored." };
  }

  const event = await db.telephonyWebhookEvent.create({
    data: {
      providerId: provider.id,
      providerEventId: normalized.providerEventId,
      providerCallId: normalized.providerCallId,
      eventType: normalized.eventType,
      status: "RECEIVED",
    },
  });

  try {
    if (!normalized.providerCallId) {
      await db.telephonyWebhookEvent.update({
        where: { id: event.id },
        data: { status: "IGNORED", processedAt: new Date() },
      });
      return { outcome: "IGNORED", message: "Event has no call reference." };
    }

    const call = await db.telephonyCall.findFirst({
      where: {
        providerId: provider.id,
        providerCallId: normalized.providerCallId,
      },
      select: { id: true, status: true },
    });

    if (!call) {
      await db.telephonyWebhookEvent.update({
        where: { id: event.id },
        data: { status: "IGNORED", processedAt: new Date() },
      });
      return {
        outcome: "IGNORED",
        message: "Call was not started by this application.",
      };
    }

    const incomingTerminal =
      normalized.callStatus != null &&
      TERMINAL_STATUSES.has(normalized.callStatus);
    const alreadyTerminal = TERMINAL_STATUSES.has(call.status);

    if (incomingTerminal && alreadyTerminal) {
      await db.telephonyWebhookEvent.update({
        where: { id: event.id },
        data: {
          callId: call.id,
          status: "IGNORED",
          processedAt: new Date(),
          processingError: "Superseded by an earlier terminal state.",
        },
      });
      return { outcome: "IGNORED", message: "Earlier terminal state kept." };
    }

    await db.telephonyCall.update({
      where: { id: call.id },
      data: {
        ...(normalized.callStatus ? { status: normalized.callStatus } : {}),
        ...(normalized.startedAt ? { startedAt: normalized.startedAt } : {}),
        ...(normalized.answeredAt ? { answeredAt: normalized.answeredAt } : {}),
        ...(normalized.endedAt ? { endedAt: normalized.endedAt } : {}),
        ...(normalized.durationSeconds != null
          ? { durationSeconds: normalized.durationSeconds }
          : {}),
        ...(normalized.callStatus === "FAILED"
          ? { failureReason: "Provider reported the call as failed." }
          : {}),
      },
    });

    if (normalized.hasRecording && normalized.recordingRef) {
      // The callback carries a temporary URL. We keep the file-name
      // reference only and let the worker download the audio from the
      // documented Call Details API into private storage. The row is never
      // marked AVAILABLE until that copy is verified.
      const storageReady = (await getRuntimeRecordingConfig()).ready;
      const existingRecording = await db.callRecording.findFirst({
        where: { callId: call.id, providerRef: normalized.recordingRef },
        select: { id: true, status: true },
      });
      if (!existingRecording) {
        await db.callRecording.create({
          data: {
            callId: call.id,
            providerRef: normalized.recordingRef,
            status: storageReady ? "PENDING" : "NOT_AVAILABLE",
            durationSeconds: normalized.durationSeconds,
            recordedAt: normalized.endedAt ?? new Date(),
            failureReason: storageReady
              ? null
              : "Private recording storage is not configured.",
          },
        });
      } else if (
        existingRecording.status !== "AVAILABLE" &&
        existingRecording.status !== "DELETED"
      ) {
        await db.callRecording.update({
          where: { id: existingRecording.id },
          data: {
            status: storageReady ? "PENDING" : "NOT_AVAILABLE",
            durationSeconds: normalized.durationSeconds ?? undefined,
            failureReason: storageReady
              ? null
              : "Private recording storage is not configured.",
          },
        });
      }
    }

    await db.telephonyWebhookEvent.update({
      where: { id: event.id },
      data: { callId: call.id, status: "PROCESSED", processedAt: new Date() },
    });

    return { outcome: "PROCESSED", message: "Event processed." };
  } catch (error) {
    await db.telephonyWebhookEvent.update({
      where: { id: event.id },
      data: {
        status: "FAILED",
        processedAt: new Date(),
        processingError:
          error instanceof Error
            ? error.message.slice(0, 300)
            : "Processing failed.",
      },
    });
    return { outcome: "FAILED", message: "Event processing failed." };
  }
}
