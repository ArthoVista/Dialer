import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { healthPayload } from "@/lib/observability/health";
import { getExotelConfigStatus } from "@/lib/telephony/exotel/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Liveness/readiness probe for uptime checks and load balancers.
 * Public on purpose, but returns coarse booleans only — no secrets,
 * versions, hosts, or row counts. DB is checked with a 2 s timeout;
 * telephony reports configuration + gate readiness by name only.
 */
async function dbIsUp(): Promise<boolean> {
  try {
    await Promise.race([
      db.$queryRaw`SELECT 1`,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("db timeout")), 2000),
      ),
    ]);
    return true;
  } catch {
    return false;
  }
}

export async function GET() {
  const [up, telephony] = await Promise.all([
    dbIsUp(),
    Promise.resolve(getExotelConfigStatus()),
  ]);
  const payload = healthPayload({
    dbUp: up,
    telephonyConfigured: telephony.configured,
    // Real calling needs every gate; config presence alone is not readiness.
    telephonyRealCallingReady:
      telephony.configured &&
      telephony.manualCallingEnabled &&
      telephony.progressiveCallingEnabled &&
      telephony.accountCallVerified &&
      telephony.callerIdConfigured &&
      telephony.agentFromConfigured,
    workerConfigured: process.env.WORKER_ENABLED === "true",
  });
  return NextResponse.json(payload, {
    status: up ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
