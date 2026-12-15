import { describe, expect, it } from "vitest";

import { canTransition } from "@/lib/campaigns/constants";
import {
  buildScriptContent,
  campaignBasicSchema,
  campaignRulesSchema,
  campaignScheduleDaySchema,
  isValidTimezone,
} from "@/lib/validation/campaigns";

describe("campaign lifecycle state machine", () => {
  it("allows the documented transitions", () => {
    expect(canTransition("DRAFT", "SCHEDULED")).toBe(true);
    expect(canTransition("DRAFT", "ACTIVE")).toBe(true);
    expect(canTransition("SCHEDULED", "ACTIVE")).toBe(true);
    expect(canTransition("SCHEDULED", "PAUSED")).toBe(true);
    expect(canTransition("ACTIVE", "PAUSED")).toBe(true);
    expect(canTransition("PAUSED", "ACTIVE")).toBe(true);
    expect(canTransition("ACTIVE", "COMPLETED")).toBe(true);
    expect(canTransition("PAUSED", "COMPLETED")).toBe(true);
    expect(canTransition("COMPLETED", "ARCHIVED")).toBe(true);
  });

  it("rejects invalid transitions including reactivating ARCHIVED", () => {
    expect(canTransition("ARCHIVED", "ACTIVE")).toBe(false);
    expect(canTransition("ARCHIVED", "DRAFT")).toBe(false);
    expect(canTransition("DRAFT", "COMPLETED")).toBe(false);
    expect(canTransition("DRAFT", "PAUSED")).toBe(false);
    expect(canTransition("COMPLETED", "ACTIVE")).toBe(false);
    expect(canTransition("ACTIVE", "SCHEDULED")).toBe(false);
    expect(canTransition("ACTIVE", "ACTIVE")).toBe(false);
  });
});

describe("campaign validation schemas", () => {
  it("validates campaign codes and normalizes to uppercase", () => {
    const ok = campaignBasicSchema.safeParse({
      name: "December Outbound",
      campaignCode: "cmp-dec-01",
      campaignType: "OUTBOUND",
      priority: "HIGH",
    });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.campaignCode).toBe("CMP-DEC-01");

    const bad = campaignBasicSchema.safeParse({
      name: "December Outbound",
      campaignCode: "bad code!",
      campaignType: "OUTBOUND",
      priority: "HIGH",
    });
    expect(bad.success).toBe(false);
  });

  it("rejects endDate before startDate", () => {
    const result = campaignBasicSchema.safeParse({
      name: "December Outbound",
      campaignCode: "CMP-DEC-02",
      campaignType: "OUTBOUND",
      priority: "HIGH",
      startDate: "2026-12-20",
      endDate: "2026-12-10",
    });
    expect(result.success).toBe(false);
  });

  it("enforces rules bounds", () => {
    const base = {
      maxAttempts: 3,
      retryIntervalMinutes: 60,
      leadPriorityMode: "FIFO",
      allowCallbacks: true,
      allowFollowUps: true,
      respectDoNotCall: true,
      timezone: "Asia/Kolkata",
    };
    expect(campaignRulesSchema.safeParse(base).success).toBe(true);
    expect(campaignRulesSchema.safeParse({ ...base, maxAttempts: 0 }).success).toBe(false);
    expect(campaignRulesSchema.safeParse({ ...base, maxAttempts: 21 }).success).toBe(false);
    expect(campaignRulesSchema.safeParse({ ...base, retryIntervalMinutes: 0 }).success).toBe(false);
    expect(campaignRulesSchema.safeParse({ ...base, retryIntervalMinutes: 10081 }).success).toBe(false);
    expect(campaignRulesSchema.safeParse({ ...base, leadPriorityMode: "RANDOM" }).success).toBe(false);
  });

  it("validates timezone values", () => {
    expect(isValidTimezone("Asia/Kolkata")).toBe(true);
    expect(isValidTimezone("Not/AZone")).toBe(false);
  });

  it("validates schedule day times", () => {
    const day = {
      dayOfWeek: 0,
      startTime: "09:00",
      endTime: "18:00",
      isEnabled: true,
      timezone: "Asia/Kolkata",
    };
    expect(campaignScheduleDaySchema.safeParse(day).success).toBe(true);
    expect(
      campaignScheduleDaySchema.safeParse({ ...day, endTime: "08:00" }).success,
    ).toBe(false);
    // Disabled days may keep any ordering.
    expect(
      campaignScheduleDaySchema.safeParse({ ...day, endTime: "08:00", isEnabled: false }).success,
    ).toBe(true);
    expect(campaignScheduleDaySchema.safeParse({ ...day, dayOfWeek: 7 }).success).toBe(false);
  });
});

describe("buildScriptContent", () => {
  it("composes sections into headings", () => {
    const content = buildScriptContent({
      greeting: "Hello, this is ArthoVista.",
      qualification: "What funding do you need?",
      closing: "Thank you.",
    });
    expect(content).toContain("Opening greeting\nHello, this is ArthoVista.");
    expect(content).toContain("Qualification questions\nWhat funding do you need?");
    expect(content).toContain("Closing statement\nThank you.");
    expect(content).not.toContain("Objection handling");
  });

  it("prefers raw content when provided", () => {
    expect(buildScriptContent({ content: "  Raw text  ", greeting: "Hi" })).toBe("Raw text");
  });
});
