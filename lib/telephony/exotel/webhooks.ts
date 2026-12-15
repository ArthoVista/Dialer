import { z } from "zod";

import { safeEqual } from "./auth";

/**
 * Exotel publishes no HMAC signature for StatusCallback. The documented
 * controls are HTTPS, source-IP checks, payload validation, and
 * idempotency (references/webhooks, "Webhook Security").
 *
 * Our additional control: an optional shared secret. When
 * EXOTEL_WEBHOOK_SECRET is set, the calling side adds it to the
 * StatusCallback URL as `?token=` (see callbacks.ts), because Exotel
 * cannot send custom headers. The `x-exotel-webhook-secret` header is
 * still accepted for manual tests. When no secret is configured we rely
 * on strict validation + idempotency and report that in Settings.
 */
export function verifyWebhookSecret(
  expectedSecret: string | null,
  headers: Headers,
  url: URL,
): { ok: boolean; message: string } {
  if (!expectedSecret) {
    return { ok: true, message: "No webhook secret configured." };
  }

  const fromHeader = headers.get("x-exotel-webhook-secret");
  const fromQuery = url.searchParams.get("token");
  const provided = fromHeader ?? fromQuery;

  if (!provided || !safeEqual(provided, expectedSecret)) {
    return { ok: false, message: "Webhook verification failed." };
  }
  return { ok: true, message: "Webhook verified." };
}

/** Documented StatusCallback fields. Unknown extra fields are ignored. */
export const statusCallbackFieldsSchema = z.object({
  CallSid: z.string().trim().min(1).max(128).optional(),
  Status: z.string().trim().min(1).max(64).optional(),
  EventType: z.string().trim().max(64).optional(),
  DateUpdated: z.string().trim().max(64).optional(),
  DateCreated: z.string().trim().max(64).optional(),
  StartTime: z.string().trim().max(64).optional(),
  EndTime: z.string().trim().max(64).optional(),
  Duration: z.string().trim().max(32).optional(),
  ConversationDuration: z.string().trim().max(32).optional(),
  RecordingUrl: z.string().trim().max(2048).optional(),
  To: z.string().trim().max(64).optional(),
  From: z.string().trim().max(64).optional(),
  Direction: z.string().trim().max(64).optional(),
  CustomField: z.string().trim().max(128).optional(),
  PhoneNumberSid: z.string().trim().max(128).optional(),
});

/**
 * Convert incoming form/JSON fields to string records for validation.
 * Phone numbers are kept only for normalization inside the request;
 * callers must not persist or log them.
 */
export function toStringRecord(
  source: Record<string, unknown>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(source)) {
    if (typeof value === "string") out[key] = value;
    else if (typeof value === "number" || typeof value === "boolean") {
      out[key] = String(value);
    }
  }
  return out;
}
