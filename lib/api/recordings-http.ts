import { NextResponse } from "next/server";

import type { Actor } from "@/lib/auth/authorization";
import { checkRateLimit, recordRateHit } from "@/lib/auth/rate-limit";
import { getSession } from "@/lib/auth/session";
import { isAppError } from "@/lib/errors";

/** Shared session, error and rate-limit handling for recording endpoints. */
export async function withRecordingActor(
  request: Request,
  handler: (actor: Actor) => Promise<NextResponse>,
): Promise<NextResponse> {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }
  const actor: Actor = { id: session.user.id, role: session.user.role };

  const ip =
    (request.headers.get("x-forwarded-for") ?? "unknown").split(",")[0]?.trim() ||
    "unknown";
  const key = `${actor.id}:${ip}`;
  const limit = checkRateLimit("playback", key);
  if (limit.blocked) {
    return NextResponse.json(
      { error: "Too many recording requests. Try again shortly." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }
  recordRateHit("playback", key);

  try {
    return await handler(actor);
  } catch (error) {
    if (isAppError(error)) {
      if (error.code === "FORBIDDEN") {
        return NextResponse.json(
          { error: "You do not have permission to access this recording." },
          { status: 403 },
        );
      }
      if (error.code === "NOT_FOUND") {
        return NextResponse.json({ error: "Recording not found." }, { status: 404 });
      }
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json(
      { error: "The recording is unavailable right now." },
      { status: 500 },
    );
  }
}

export function clientIp(request: Request): string {
  return (
    (request.headers.get("x-forwarded-for") ?? "unknown").split(",")[0]?.trim() ||
    "unknown"
  );
}

export function noStoreJson(body: unknown): NextResponse {
  return NextResponse.json(body, {
    headers: {
      "Cache-Control": "no-store, private",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
