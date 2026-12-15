import { createHash } from "node:crypto";

import type { TelephonyCallStatus } from "@/lib/generated/prisma/enums";

import type { NormalizedWebhookEvent } from "../types";

/**
 * Map documented Exotel call statuses to internal statuses.
 * Source: developer.exotel.com/docs/references/error-codes (Voice statuses)
 * and voice-v1 Connect response fields.
 */
export function normalizeCallStatus(
  raw: string | null | undefined,
): TelephonyCallStatus {
  switch ((raw ?? "").trim().toLowerCase()) {
    case "queued":
      return "QUEUED";
    case "ringing":
      return "RINGING";
    case "in-progress":
    case "in_progress":
    case "active":
      return "IN_PROGRESS";
    case "completed":
      return "COMPLETED";
    case "failed":
      return "FAILED";
    case "busy":
      return "BUSY";
    case "no-answer":
    case "no_answer":
      return "NO_ANSWER";
    case "canceled":
    case "cancelled":
      return "CANCELED";
    case "from_leg_unanswered":
    case "to_leg_unanswered":
    case "from_leg_cancelled":
    case "to_leg_no_dial":
    case "from_leg_no_dial":
      return "FAILED";
    default:
      return "UNKNOWN";
  }
}

/**
 * Parse Exotel timestamps. Voice v1 uses `YYYY-MM-DD HH:mm:ss` with no
 * offset; Exotel timestamps are in the account timezone — for Indian
 * accounts this is Asia/Kolkata (+05:30). v3 uses offsets already.
 */
export function parseExotelTimestamp(
  raw: string | null | undefined,
): Date | null {
  if (!raw) return null;
  const value = raw.trim();
  if (!value) return null;

  const naive = value.match(
    /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/,
  );
  if (naive) {
    const [, y, mo, d, h, mi, s] = naive;
    return new Date(
      `${y}-${mo}-${d}T${h}:${mi}:${s}+05:30`,
    );
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function parseIntOrNull(raw: string | undefined): number | null {
  if (raw == null) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Last path segment of a recording URL, without query string or host. */
export function recordingRefFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const parts = parsed.pathname.split("/").filter(Boolean);
    const last = parts[parts.length - 1];
    return last ? last.slice(0, 255) : null;
  } catch {
    return null;
  }
}

/**
 * Normalize a documented Voice v1 StatusCallback payload (form fields or
 * JSON object with the same field names) into an internal event.
 *
 * Default fields: CallSid, DateUpdated, Status, RecordingUrl.
 * Extended fields (StatusCallbackEvents): EventType (terminal|answered),
 * DateCreated, To, From, PhoneNumberSid, StartTime, EndTime,
 * ConversationDuration, Direction, CustomField, Legs.
 */
export function normalizeStatusCallback(
  fields: Record<string, string>,
): NormalizedWebhookEvent {
  const callSid = fields.CallSid?.trim() || null;
  const status = fields.Status?.trim() || null;
  const eventTypeRaw = (fields.EventType?.trim() || "").toLowerCase();

  let eventType = "UNKNOWN";
  if (eventTypeRaw === "terminal" || (status && !eventTypeRaw)) {
    eventType = "CALL_TERMINAL";
  } else if (eventTypeRaw === "answered") {
    eventType = "CALL_ANSWERED";
  }

  const startedAt = parseExotelTimestamp(fields.StartTime ?? fields.DateCreated ?? null);
  const endedAt = parseExotelTimestamp(fields.EndTime ?? null);
  const updatedAt = parseExotelTimestamp(fields.DateUpdated ?? null);
  let terminalEndedAt: Date | null = null;
  if (!endedAt && updatedAt && eventType === "CALL_TERMINAL") {
    // Terminal callbacks carry DateUpdated as the last-update time.
    terminalEndedAt = updatedAt;
  }

  const durationSeconds =
    parseIntOrNull(fields.ConversationDuration) ??
    parseIntOrNull(fields.Duration);

  const recordingUrl = fields.RecordingUrl?.trim() || null;

  // Idempotency: same call + same event kind + same status + same update
  // time is a duplicate delivery, even across retries.
  const keyMaterial = [
    callSid ?? "no-call",
    eventType,
    status ?? "",
    fields.DateUpdated ?? "",
  ].join("|");
  const providerEventId = createHash("sha256")
    .update(keyMaterial)
    .digest("hex")
    .slice(0, 64);

  return {
    providerEventId,
    providerCallId: callSid,
    eventType,
    callStatus: status ? normalizeCallStatus(status) : null,
    startedAt,
    answeredAt: eventType === "CALL_ANSWERED" ? (updatedAt ?? startedAt) : null,
    endedAt: endedAt ?? terminalEndedAt,
    durationSeconds,
    hasRecording: Boolean(recordingUrl),
    recordingRef: recordingRefFromUrl(recordingUrl),
  };
}
