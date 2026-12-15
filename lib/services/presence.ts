import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import {
  STATUS_LABELS,
  isValidTransition,
  manualStatusTargets,
  type AgentStatusValue,
} from "@/lib/presence/transitions";

export interface PresenceRecord {
  status: AgentStatusValue;
  statusChangedAt: Date;
  lastHeartbeatAt: Date;
}

function mapPresence(presence: {
  status: AgentStatusValue;
  statusChangedAt: Date;
  lastHeartbeatAt: Date;
}): PresenceRecord {
  return {
    status: presence.status,
    statusChangedAt: presence.statusChangedAt,
    lastHeartbeatAt: presence.lastHeartbeatAt,
  };
}

export async function getOrCreatePresence(
  userId: string,
): Promise<PresenceRecord> {
  const presence = await db.agentPresence.upsert({
    where: { userId },
    update: {},
    create: { userId },
  });

  return mapPresence(presence);
}

export async function changePresence(
  userId: string,
  nextStatus: AgentStatusValue,
  reason?: string | null,
): Promise<PresenceRecord> {
  return db.$transaction(async (tx) => {
    const current = await tx.agentPresence.upsert({
      where: { userId },
      update: {},
      create: { userId },
    });

    if (!isValidTransition(current.status, nextStatus)) {
      throw new AppError(
        "INVALID",
        `You cannot move from ${STATUS_LABELS[current.status]} to ${STATUS_LABELS[nextStatus]}.`,
      );
    }

    const now = new Date();

    await tx.agentStatusEvent.updateMany({
      where: { userId, endedAt: null },
      data: { endedAt: now },
    });

    await tx.agentStatusEvent.create({
      data: {
        userId,
        previousStatus: current.status,
        newStatus: nextStatus,
        reason: reason ?? null,
        startedAt: now,
      },
    });

    const updated = await tx.agentPresence.update({
      where: { userId },
      data: {
        status: nextStatus,
        statusChangedAt: now,
        lastHeartbeatAt: now,
      },
    });

    return mapPresence(updated);
  });
}

/** Used on logout or deactivation, where normal transitions no longer apply. */
export async function forcePresenceOffline(
  userId: string,
  reason = "Session ended",
): Promise<void> {
  const current = await db.agentPresence.findUnique({
    where: { userId },
    select: { status: true },
  });

  if (!current || current.status === "OFFLINE") {
    return;
  }

  const now = new Date();

  await db.$transaction([
    db.agentStatusEvent.updateMany({
      where: { userId, endedAt: null },
      data: { endedAt: now },
    }),
    db.agentStatusEvent.create({
      data: {
        userId,
        previousStatus: current.status,
        newStatus: "OFFLINE",
        reason,
        startedAt: now,
      },
    }),
    db.agentPresence.update({
      where: { userId },
      data: {
        status: "OFFLINE",
        statusChangedAt: now,
        lastHeartbeatAt: now,
      },
    }),
  ]);
}

export async function recordHeartbeat(userId: string): Promise<PresenceRecord> {
  const now = new Date();

  const presence = await db.agentPresence.upsert({
    where: { userId },
    update: { lastHeartbeatAt: now },
    create: { userId, lastHeartbeatAt: now },
  });

  return mapPresence(presence);
}

export function availableManualStatuses(
  current: AgentStatusValue,
): AgentStatusValue[] {
  return manualStatusTargets(current);
}
