import { NextResponse } from "next/server";

import { getTelephonyProvider } from "@/lib/telephony/provider";
import { getEffectiveEnv } from "@/lib/settings/effective-env";
import { checkRateLimit, recordRateHit } from "@/lib/auth/rate-limit";
import { correlationIdFromRequest, log } from "@/lib/observability/logger";
import {
  statusCallbackFieldsSchema,
  toStringRecord,
} from "@/lib/telephony/exotel/webhooks";
import { processExotelWebhook } from "@/lib/services/telephony/call-event-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Exotel Voice StatusCallback endpoint.
 * Accepts the documented form-encoded fields (default) or JSON with the
 * same field names (StatusCallbackContentType=application/json).
 *
 * Exotel retries delivery up to 2 times and expects HTTP 200 within
 * 15 seconds. Processing is idempotent by provider event id.
 */
export async function POST(request: Request) {
  const correlationId = correlationIdFromRequest(request);
  // Body cap before any parsing: reject oversized payloads cheaply.
  const declared = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > 65_536) {
    return NextResponse.json({ error: "Payload too large." }, { status: 413 });
  }
  const ip = (request.headers.get("x-forwarded-for") ?? "unknown").split(",")[0].trim() || "unknown";
  const rate = checkRateLimit("webhook", ip);
  recordRateHit("webhook", ip);
  if (rate.blocked) {
    log("warn", "webhook_rate_limited", {}, correlationId);
    return NextResponse.json(
      { error: "Too many webhook requests." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } },
    );
  }
  const url = new URL(request.url);
  const provider = getTelephonyProvider();
  const env = await getEffectiveEnv();

  const verification = provider.verifyWebhook({
    headers: request.headers,
    url,
    secret: env.EXOTEL_WEBHOOK_SECRET?.trim() || null,
  });
  if (!verification.ok) {
    return NextResponse.json(
      { error: "Webhook verification failed." },
      { status: 401 },
    );
  }

  let raw: Record<string, unknown> = {};
  const contentType = request.headers.get("content-type") ?? "";

  try {
    if (contentType.includes("application/json")) {
      const parsed = (await request.json()) as unknown;
      if (typeof parsed !== "object" || parsed === null) {
        return NextResponse.json(
          { error: "Invalid webhook payload." },
          { status: 400 },
        );
      }
      raw = parsed as Record<string, unknown>;
    } else {
      const form = await request.formData();
      let fieldCount = 0;
      for (const [key, value] of form.entries()) {
        fieldCount += 1;
        if (fieldCount > 64) {
          return NextResponse.json({ error: "Invalid webhook payload." }, { status: 400 });
        }
        if (typeof value === "string") raw[key] = value;
      }
    }
  } catch {
    return NextResponse.json(
      { error: "Invalid webhook payload." },
      { status: 400 },
    );
  }

  const fields = toStringRecord(raw);
  const validated = statusCallbackFieldsSchema.safeParse(fields);

  if (!validated.success || !validated.data.CallSid) {
    return NextResponse.json(
      { error: "Webhook payload is missing required call fields." },
      { status: 400 },
    );
  }

  try {
    const normalized = provider.normalizeWebhook(fields);
    const result = await processExotelWebhook(normalized);

    if (result.outcome === "FAILED") {
      // Acknowledge with 200 anyway: Exotel retries are limited, and the
      // failed event row keeps the error for admin follow-up.
      return NextResponse.json({ received: true });
    }
    return NextResponse.json({ received: true });
  } catch {
    log("error", "webhook_processing_unavailable", {}, correlationId);
    return NextResponse.json(
      { error: "Webhook processing is unavailable." },
      { status: 500 },
    );
  }
}

/** Exotel only sends POST. Anything else is rejected without detail. */
export async function GET() {
  return NextResponse.json({ error: "Method not allowed." }, { status: 405 });
}
