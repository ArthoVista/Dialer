import type { Actor } from "@/lib/auth/authorization";
import { can } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { getExotelConfigStatus } from "@/lib/telephony/exotel/config";
import { managedTeamIds } from "@/lib/services/leads/access";

import { getOrCreateExotelProvider } from "./telephony-service";

export interface AgentTelephonyView {
  userId: string;
  /** Honest derived status. Never CONNECTED without a verified browser session. */
  telephonyStatus: string;
  applicationPresence: string | null;
  providerConfigured: boolean;
  sessionUpdatedAt: Date | null;
}

/**
 * Telephony readiness is separate from application presence.
 * Without verified WebRTC/CCM device registration this always reports
 * NOT_CONFIGURED (no credentials) or DISCONNECTED (credentials present,
 * no browser session). It never fabricates CONNECTED.
 */
export async function getAgentTelephonyStatus(
  actor: Actor,
  userId: string,
): Promise<AgentTelephonyView> {
  const allowed =
    actor.id === userId ||
    can(actor.role, "telephony.view") ||
    (can(actor.role, "leads.viewTeam") &&
      (await managedTeamIds(actor)).length > 0);

  if (!allowed) {
    throw new AppError("NOT_FOUND", "Telephony status not found.");
  }

  if (actor.id !== userId && !can(actor.role, "telephony.view")) {
    // Manager path: the target must belong to a team the manager manages.
    const member = await db.teamMember.findFirst({
      where: {
        userId,
        team: { managerId: actor.id, isActive: true },
      },
      select: { id: true },
    });
    if (!member) {
      throw new AppError("NOT_FOUND", "Telephony status not found.");
    }
  }

  const config = getExotelConfigStatus();
  const provider = await getOrCreateExotelProvider();

  const [session, presence] = await Promise.all([
    db.agentTelephonySession.findUnique({
      where: { userId_providerId: { userId, providerId: provider.id } },
      select: { connectionStatus: true, updatedAt: true },
    }),
    db.agentPresence.findUnique({
      where: { userId },
      select: { status: true },
    }),
  ]);

  const telephonyStatus = !config.configured
    ? "NOT_CONFIGURED"
          : "DISCONNECTED";

  return {
    userId,
    telephonyStatus,
    applicationPresence: presence?.status ?? null,
    providerConfigured: config.configured,
    sessionUpdatedAt: session?.updatedAt ?? null,
  };
}

/** Best-effort cleanup. Called on logout; never throws to the caller. */
export async function markTelephonyDisconnectedOnLogout(
  userId: string,
): Promise<void> {
  try {
    const config = getExotelConfigStatus();
    if (!config.configured) return;
    const provider = await getOrCreateExotelProvider();
    await db.agentTelephonySession.updateMany({
      where: { userId, providerId: provider.id },
      data: {
        connectionStatus: "DISCONNECTED",
        disconnectedAt: new Date(),
      },
    });
  } catch {
    // Cleanup must never block sign-out.
  }
}
