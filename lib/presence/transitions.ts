export const AGENT_STATUSES = [
  "OFFLINE",
  "AVAILABLE",
  "ON_CALL",
  "WRAP_UP",
  "BREAK",
  "PAUSED",
] as const;

export type AgentStatusValue = (typeof AGENT_STATUSES)[number];

export const STATUS_LABELS: Record<AgentStatusValue, string> = {
  OFFLINE: "Offline",
  AVAILABLE: "Available",
  ON_CALL: "On call",
  WRAP_UP: "Wrap-up",
  BREAK: "On break",
  PAUSED: "Paused",
};

/**
 * Server-validated state machine. Call states (ON_CALL, WRAP_UP) are reserved
 * for the future calling engine; this stage exposes only safe manual targets.
 */
export const VALID_TRANSITIONS: Record<
  AgentStatusValue,
  readonly AgentStatusValue[]
> = {
  OFFLINE: ["AVAILABLE"],
  AVAILABLE: ["ON_CALL", "BREAK", "PAUSED", "OFFLINE"],
  ON_CALL: ["WRAP_UP"],
  WRAP_UP: ["AVAILABLE"],
  BREAK: ["AVAILABLE"],
  PAUSED: ["AVAILABLE", "OFFLINE"],
};

export function isValidTransition(
  from: AgentStatusValue,
  to: AgentStatusValue,
): boolean {
  return VALID_TRANSITIONS[from].includes(to);
}

/** Targets a person can choose from the availability menu. */
export function manualStatusTargets(
  from: AgentStatusValue,
): AgentStatusValue[] {
  return VALID_TRANSITIONS[from].filter(
    (status) => status !== "ON_CALL" && status !== "WRAP_UP",
  );
}

export const HEARTBEAT_STALE_AFTER_MS = 5 * 60 * 1000;

export function isPresenceStale(
  lastHeartbeatAt: Date,
  now = new Date(),
): boolean {
  return now.getTime() - lastHeartbeatAt.getTime() > HEARTBEAT_STALE_AFTER_MS;
}
