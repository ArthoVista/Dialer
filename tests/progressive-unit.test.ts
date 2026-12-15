import { describe, expect, it } from "vitest";

import {
  campaignLeadStatusAfterDisposition,
  computeNextEligibleAt,
  isLeadEligibleForAttempt,
  validateProgressiveConfig,
  type EligibilityInput,
  type ProgressiveRuleView,
} from "@/lib/services/progressive/progressive-rules-service";
import { strategyOrderBy } from "@/lib/services/progressive/lead-selection-service";

const now = new Date("2026-12-14T10:00:00Z");

const baseRule: ProgressiveRuleView = {
  maxAttempts: 3,
  retryIntervalMinutes: 60,
  dialingMode: "PROGRESSIVE",
  selectionStrategy: "FIFO",
  delayAfterCallSeconds: 0,
  maxConsecutiveAttempts: 20,
  dailyAttemptLimitPerLead: null,
  allowAgentPause: true,
  requireTelephonyReady: true,
  respectDoNotCall: true,
};

function baseInput(overrides: Partial<EligibilityInput> = {}): EligibilityInput {
  return {
    campaignLeadStatus: "QUEUED",
    isActive: true,
    leadDeleted: false,
    leadStatus: "NEW",
    phone: "9811111111",
    attemptsCount: 0,
    lastAttemptAt: null,
    nextFollowUpAt: null,
    attemptsToday: 0,
    ...overrides,
  };
}

describe("lead eligibility (Stage 7)", () => {
  it("eligible fresh Indian lead passes", () => {
    expect(isLeadEligibleForAttempt(baseInput(), baseRule, now)).toBe(true);
  });
  it("DND never eligible", () => {
    expect(isLeadEligibleForAttempt(baseInput({ leadStatus: "DND" }), baseRule, now)).toBe(false);
  });
  it("invalid phone excluded", () => {
    expect(isLeadEligibleForAttempt(baseInput({ phone: "123" }), baseRule, now)).toBe(false);
    expect(isLeadEligibleForAttempt(baseInput({ phone: "+12025550123" }), baseRule, now)).toBe(false);
  });
  it("attempt limit excludes", () => {
    expect(isLeadEligibleForAttempt(baseInput({ attemptsCount: 3 }), baseRule, now)).toBe(false);
  });
  it("retry interval not elapsed excludes", () => {
    const recent = new Date(now.getTime() - 30 * 60_000);
    expect(isLeadEligibleForAttempt(baseInput({ attemptsCount: 1, lastAttemptAt: recent }), baseRule, now)).toBe(false);
    const old = new Date(now.getTime() - 61 * 60_000);
    expect(isLeadEligibleForAttempt(baseInput({ attemptsCount: 1, lastAttemptAt: old }), baseRule, now)).toBe(true);
  });
  it("future callback (nextFollowUpAt) excludes until due", () => {
    const future = new Date(now.getTime() + 3600_000);
    expect(isLeadEligibleForAttempt(baseInput({ nextFollowUpAt: future }), baseRule, now)).toBe(false);
    const past = new Date(now.getTime() - 3600_000);
    expect(isLeadEligibleForAttempt(baseInput({ nextFollowUpAt: past }), baseRule, now)).toBe(true);
  });
  it("deleted/inactive/wrong campaign status excluded", () => {
    expect(isLeadEligibleForAttempt(baseInput({ leadDeleted: true }), baseRule, now)).toBe(false);
    expect(isLeadEligibleForAttempt(baseInput({ isActive: false }), baseRule, now)).toBe(false);
    expect(isLeadEligibleForAttempt(baseInput({ campaignLeadStatus: "COMPLETED" }), baseRule, now)).toBe(false);
    expect(isLeadEligibleForAttempt(baseInput({ campaignLeadStatus: "EXCLUDED" }), baseRule, now)).toBe(false);
  });
  it("daily per-lead limit excludes", () => {
    const rule = { ...baseRule, dailyAttemptLimitPerLead: 2 };
    expect(isLeadEligibleForAttempt(baseInput({ attemptsToday: 2 }), rule, now)).toBe(false);
    expect(isLeadEligibleForAttempt(baseInput({ attemptsToday: 1 }), rule, now)).toBe(true);
  });
});

describe("retry outcomes", () => {
  it("WRONG_NUMBER / NOT_INTERESTED / CONVERTED never retry", () => {
    expect(computeNextEligibleAt("WRONG_NUMBER", baseRule, now, null)).toBeNull();
    expect(computeNextEligibleAt("NOT_INTERESTED", baseRule, now, null)).toBeNull();
    expect(computeNextEligibleAt("CONVERTED", baseRule, now, null)).toBeNull();
  });
  it("NO_ANSWER / BUSY retry after interval", () => {
    const t = computeNextEligibleAt("NO_ANSWER", baseRule, now, null);
    expect(t?.getTime()).toBe(now.getTime() + 60 * 60_000);
    const b = computeNextEligibleAt("BUSY", baseRule, now, null);
    expect(b?.getTime()).toBe(now.getTime() + 60 * 60_000);
  });
  it("CALLBACK_REQUESTED defers to callback time", () => {
    const cb = new Date(now.getTime() + 24 * 3600_000);
    expect(computeNextEligibleAt("CALLBACK_REQUESTED", baseRule, now, cb)?.getTime()).toBe(cb.getTime());
  });
  it("campaign lead status mapping", () => {
    expect(campaignLeadStatusAfterDisposition("CONVERTED")).toBe("COMPLETED");
    expect(campaignLeadStatusAfterDisposition("NOT_INTERESTED")).toBe("COMPLETED");
    expect(campaignLeadStatusAfterDisposition("WRONG_NUMBER")).toBe("EXCLUDED");
    expect(campaignLeadStatusAfterDisposition("NO_ANSWER")).toBe("QUEUED");
    expect(campaignLeadStatusAfterDisposition("INTERESTED")).toBe("QUEUED");
  });
});

describe("selection strategies + config validation", () => {
  it("order fragments differ per strategy", () => {
    expect(strategyOrderBy("NEWEST_FIRST")).toContain("DESC");
    expect(strategyOrderBy("PRIORITY_FIRST")).toContain("CASE");
    expect(strategyOrderBy("FIFO")).toContain("ASC");
    expect(strategyOrderBy("OLDEST_FIRST")).toContain("ASC");
  });
  it("invalid mode/strategy fall back to safe defaults, numbers clamped", () => {
    const c = validateProgressiveConfig({
      dialingMode: "PREDICTIVE",
      selectionStrategy: "ROUND_ROBIN",
      maxAttempts: 999,
      retryIntervalMinutes: 0,
      delayAfterCallSeconds: -5,
      maxConsecutiveAttempts: 0,
      dailyAttemptLimitPerLead: 999,
      allowAgentPause: true,
      requireTelephonyReady: true,
    });
    expect(c.dialingMode).toBe("MANUAL");
    expect(c.selectionStrategy).toBe("FIFO");
    expect(c.maxAttempts).toBe(20);
    expect(c.retryIntervalMinutes).toBe(1);
    expect(c.delayAfterCallSeconds).toBe(0);
    expect(c.maxConsecutiveAttempts).toBe(1);
    expect(c.dailyAttemptLimitPerLead).toBe(50);
  });
});
