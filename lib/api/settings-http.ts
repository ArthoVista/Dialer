import { NextResponse } from "next/server";

import type { Actor } from "@/lib/auth/authorization";
import { checkRateLimit, recordRateHit, type RateLimitScope } from "@/lib/auth/rate-limit";
import { getSession } from "@/lib/auth/session";
import { AppError, isAppError } from "@/lib/errors";

/** Shared session, error, rate-limit and no-store handling for settings APIs. */

function clientIp(request: Request): string {
  return (
    (request.headers.get("x-forwarded-for") ?? "unknown").split(",")[0]?.trim() ||
    "unknown"
  );
}

export function noStoreJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store, private",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function withSettingsActor(
  request: Request,
  handler: (actor: Actor, ipAddress: string) => Promise<NextResponse>,
  options: { rateLimitScope?: RateLimitScope } = {},
): Promise<NextResponse> {
  const session = await getSession();
  if (!session) {
    return noStoreJson({ error: "Sign in required." }, 401);
  }
  const actor: Actor = { id: session.user.id, role: session.user.role };
  const ipAddress = clientIp(request);

  if (options.rateLimitScope) {
    const key = `${actor.id}:${ipAddress}`;
    const limit = checkRateLimit(options.rateLimitScope, key);
    if (limit.blocked) {
      return NextResponse.json(
        { error: "Too many connection tests. Try again shortly." },
        {
          status: 429,
          headers: { "Retry-After": String(limit.retryAfterSeconds) },
        },
      );
    }
    recordRateHit(options.rateLimitScope, key);
  }

  try {
    return await handler(actor, ipAddress);
  } catch (error) {
    if (isAppError(error)) {
      if (error.code === "FORBIDDEN") {
        return noStoreJson(
          { error: "You do not have permission to change telephony settings." },
          403,
        );
      }
      if (error.code === "NOT_FOUND") {
        return noStoreJson({ error: "Not found." }, 404);
      }
      if (error.code === "RATE_LIMITED") {
        return noStoreJson({ error: error.message }, 429);
      }
      return noStoreJson({ error: error.message }, 400);
    }
    return noStoreJson(
      { error: "Telephony settings are unavailable right now." },
      500,
    );
  }
}

export async function readJsonBody(request: Request): Promise<unknown> {
  const declared = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > 65_536) {
    throw new AppError("INVALID", "The request payload is too large.");
  }
  try {
    return await request.json();
  } catch {
    throw new AppError("INVALID", "The request payload is not valid JSON.");
  }
}
