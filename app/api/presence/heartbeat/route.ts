import { NextResponse } from "next/server";

import { getSession } from "@/lib/auth/session";
import { checkRateLimit, recordRateHit } from "@/lib/auth/rate-limit";
import { recordHeartbeat } from "@/lib/services/presence";

export async function POST() {
  const session = await getSession();

  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rate = checkRateLimit("heartbeat", session.user.id);
  recordRateHit("heartbeat", session.user.id);
  if (rate.blocked) {
    return NextResponse.json(
      { error: "Too many heartbeats." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } },
    );
  }

  const presence = await recordHeartbeat(session.user.id);

  return NextResponse.json({
    status: presence.status,
    lastHeartbeatAt: presence.lastHeartbeatAt.toISOString(),
  });
}
