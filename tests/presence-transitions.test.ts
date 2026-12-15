import { describe, expect, it } from "vitest";

import {
  AGENT_STATUSES,
  HEARTBEAT_STALE_AFTER_MS,
  VALID_TRANSITIONS,
  isPresenceStale,
  isValidTransition,
  manualStatusTargets,
} from "@/lib/presence/transitions";

describe("agent status transitions", () => {
  it("allows the documented transition chain", () => {
    expect(isValidTransition("OFFLINE", "AVAILABLE")).toBe(true);
    expect(isValidTransition("AVAILABLE", "ON_CALL")).toBe(true);
    expect(isValidTransition("ON_CALL", "WRAP_UP")).toBe(true);
    expect(isValidTransition("WRAP_UP", "AVAILABLE")).toBe(true);
    expect(isValidTransition("AVAILABLE", "BREAK")).toBe(true);
    expect(isValidTransition("BREAK", "AVAILABLE")).toBe(true);
    expect(isValidTransition("AVAILABLE", "PAUSED")).toBe(true);
    expect(isValidTransition("PAUSED", "AVAILABLE")).toBe(true);
  });

  it("rejects arbitrary jumps", () => {
    expect(isValidTransition("OFFLINE", "ON_CALL")).toBe(false);
    expect(isValidTransition("OFFLINE", "BREAK")).toBe(false);
    expect(isValidTransition("ON_CALL", "AVAILABLE")).toBe(false);
    expect(isValidTransition("BREAK", "ON_CALL")).toBe(false);
    expect(isValidTransition("WRAP_UP", "BREAK")).toBe(false);
    expect(isValidTransition("PAUSED", "ON_CALL")).toBe(false);
  });

  it("does not expose call states in the manual menu", () => {
    for (const status of AGENT_STATUSES) {
      const targets = manualStatusTargets(status);
      expect(targets).not.toContain("ON_CALL");
      expect(targets).not.toContain("WRAP_UP");
    }
  });

  it("can return to offline from available and paused", () => {
    expect(manualStatusTargets("AVAILABLE")).toContain("OFFLINE");
    expect(manualStatusTargets("PAUSED")).toContain("OFFLINE");
    expect(manualStatusTargets("OFFLINE")).toEqual(["AVAILABLE"]);
  });

  it("has an explicit target list for every status", () => {
    for (const status of AGENT_STATUSES) {
      expect(Array.isArray(VALID_TRANSITIONS[status])).toBe(true);
    }
  });
});

describe("presence staleness", () => {
  const now = new Date("2026-12-13T10:00:00.000Z");

  it("treats a recent heartbeat as fresh", () => {
    expect(isPresenceStale(new Date(now.getTime() - 60_000), now)).toBe(false);
  });

  it("treats a heartbeat older than five minutes as stale", () => {
    expect(
      isPresenceStale(
        new Date(now.getTime() - HEARTBEAT_STALE_AFTER_MS - 1),
        now,
      ),
    ).toBe(true);
  });
});
