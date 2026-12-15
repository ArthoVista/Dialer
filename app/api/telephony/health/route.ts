import { NextResponse } from "next/server";

import { requirePermission } from "@/lib/auth/authorization";
import { getSession } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { getTelephonyStatus } from "@/lib/services/telephony";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Safe telephony status for signed-in admins. Returns variable names and
 * statuses only — never credential values.
 */
export async function GET() {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json(
        { error: "Sign in required." },
        { status: 401 },
      );
    }

    const actor = { id: session.user.id, role: session.user.role };
    requirePermission(actor, "telephony.view");
    const status = await getTelephonyStatus(actor);

    return NextResponse.json({
      provider: status.provider,
      configured: status.configured,
      connectionStatus: status.connectionStatus,
      subdomain: status.subdomain,
      callerIdConfigured: status.callerIdConfigured,
      webhookSecretConfigured: status.webhookSecretConfigured,
      webhookUrlConfigured: status.webhookUrlConfigured,
      testCallEnabled: status.testCallEnabled,
      lastHealthCheckAt: status.lastHealthCheckAt,
      lastHealthCheckOk: status.lastHealthCheckOk,
    });
  } catch (error) {
    if (error instanceof AppError && error.code === "FORBIDDEN") {
      return NextResponse.json(
        { error: "You do not have permission to view telephony status." },
        { status: 403 },
      );
    }
    return NextResponse.json(
      { error: "Telephony status is unavailable right now." },
      { status: 500 },
    );
  }
}
