import { describe, expect, it } from "vitest";

import {
  computeRate,
  isValidPreset,
  istTodayStart,
  istTomorrowStart,
  istWeekStart,
  resolveDateRange,
} from "@/lib/reports/date-range";
import { csvEscape, toCsv } from "@/lib/reports/csv";
import { deriveFollowUpStatus } from "@/lib/services/followups/followups";

describe("Asia/Kolkata date ranges", () => {
  // 2026-12-14 05:00 UTC = 10:30 IST on 14 Dec.
  const now = new Date("2026-12-14T05:00:00Z");

  it("starts today at IST midnight (previous UTC evening)", () => {
    expect(istTodayStart(now).toISOString()).toBe("2026-12-13T18:30:00.000Z");
    expect(istTomorrowStart(now).toISOString()).toBe("2026-12-14T18:30:00.000Z");
  });

  it("resolves TODAY and YESTERDAY in IST", () => {
    const today = resolveDateRange("TODAY", null, null, now)!;
    expect(today.from.toISOString()).toBe("2026-12-13T18:30:00.000Z");
    expect(today.to.toISOString()).toBe("2026-12-14T18:30:00.000Z");
    const yesterday = resolveDateRange("YESTERDAY", null, null, now)!;
    expect(yesterday.from.toISOString()).toBe("2026-12-12T18:30:00.000Z");
    expect(yesterday.to.toISOString()).toBe("2026-12-13T18:30:00.000Z");
  });

  it("resolves LAST_7 and LAST_30 inclusive of today", () => {
    const last7 = resolveDateRange("LAST_7", null, null, now)!;
    expect(last7.from.toISOString()).toBe("2026-12-07T18:30:00.000Z");
    expect(last7.to.toISOString()).toBe("2026-12-14T18:30:00.000Z");
    const last30 = resolveDateRange("LAST_30", null, null, now)!;
    expect(last30.from.toISOString()).toBe("2026-11-14T18:30:00.000Z");
  });

  it("resolves THIS_MONTH and PREV_MONTH", () => {
    const thisMonth = resolveDateRange("THIS_MONTH", null, null, now)!;
    expect(thisMonth.from.toISOString()).toBe("2026-11-30T18:30:00.000Z");
    expect(thisMonth.to.toISOString()).toBe("2026-12-31T18:30:00.000Z");
    const prev = resolveDateRange("PREV_MONTH", null, null, now)!;
    expect(prev.from.toISOString()).toBe("2026-10-31T18:30:00.000Z");
    expect(prev.to.toISOString()).toBe("2026-11-30T18:30:00.000Z");
  });

  it("handles a January boundary", () => {
    const jan = new Date("2027-01-01T02:00:00Z"); // 07:30 IST 1 Jan 2027
    const prev = resolveDateRange("PREV_MONTH", null, null, jan)!;
    expect(prev.from.toISOString()).toBe("2026-11-30T18:30:00.000Z");
    expect(prev.to.toISOString()).toBe("2026-12-31T18:30:00.000Z");
  });

  it("resolves CUSTOM with inclusive end date and rejects invalid input", () => {
    const custom = resolveDateRange("CUSTOM", "2026-12-01", "2026-12-03", now)!;
    expect(custom.from.toISOString()).toBe("2026-11-30T18:30:00.000Z");
    expect(custom.to.toISOString()).toBe("2026-12-03T18:30:00.000Z");
    expect(resolveDateRange("CUSTOM", "2026-12-03", "2026-12-01", now)).toBeNull();
    expect(resolveDateRange("CUSTOM", "not-a-date", "2026-12-01", now)).toBeNull();
    expect(resolveDateRange("CUSTOM", "2026-02-30", "2026-12-01", now)).toBeNull();
    expect(resolveDateRange("CUSTOM", null, null, now)).toBeNull();
  });

  it("starts the week on Monday (IST)", () => {
    // 2026-12-14 is a Monday.
    expect(istWeekStart(now).toISOString()).toBe("2026-12-13T18:30:00.000Z");
    const wednesday = new Date("2026-12-16T05:00:00Z");
    expect(istWeekStart(wednesday).toISOString()).toBe("2026-12-13T18:30:00.000Z");
    const sunday = new Date("2026-12-20T05:00:00Z");
    expect(istWeekStart(sunday).toISOString()).toBe("2026-12-13T18:30:00.000Z");
  });

  it("validates preset names", () => {
    expect(isValidPreset("TODAY")).toBe(true);
    expect(isValidPreset("LAST_30")).toBe(true);
    expect(isValidPreset("whenever")).toBe(false);
    expect(isValidPreset(null)).toBe(false);
  });
});

describe("computeRate", () => {
  it("returns a one-decimal percentage", () => {
    expect(computeRate(1, 4)).toBe(25);
    expect(computeRate(1, 3)).toBe(33.3);
    expect(computeRate(0, 5)).toBe(0);
  });

  it("returns null for unreliable denominators (answer rate stays —)", () => {
    expect(computeRate(0, 0)).toBeNull();
    expect(computeRate(3, 0)).toBeNull();
    expect(computeRate(5, 4)).toBeNull();
    expect(computeRate(-1, 4)).toBeNull();
    expect(computeRate(Number.NaN, 4)).toBeNull();
  });
});

describe("derived follow-up status", () => {
  const now = new Date("2026-12-14T05:00:00Z");

  it("derives OVERDUE only for pending rows whose time has passed", () => {
    expect(
      deriveFollowUpStatus(
        { status: "PENDING", scheduledAt: new Date("2026-12-14T04:59:00Z") },
        now,
      ),
    ).toBe("OVERDUE");
    expect(
      deriveFollowUpStatus(
        { status: "PENDING", scheduledAt: new Date("2026-12-14T05:00:00Z") },
        now,
      ),
    ).toBe("PENDING");
    expect(
      deriveFollowUpStatus(
        { status: "PENDING", scheduledAt: new Date("2026-12-14T06:00:00Z") },
        now,
      ),
    ).toBe("PENDING");
  });

  it("never derives OVERDUE for completed or cancelled rows", () => {
    expect(
      deriveFollowUpStatus(
        { status: "COMPLETED", scheduledAt: new Date("2026-12-13T00:00:00Z") },
        now,
      ),
    ).toBe("COMPLETED");
    expect(
      deriveFollowUpStatus(
        { status: "CANCELLED", scheduledAt: new Date("2026-12-13T00:00:00Z") },
        now,
      ),
    ).toBe("CANCELLED");
  });
});

describe("CSV escaping and formula-injection guard", () => {
  it("quotes values containing commas, quotes and newlines", () => {
    expect(csvEscape("a,b")).toBe('"a,b"');
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""');
    expect(csvEscape("line1\nline2")).toBe('"line1\nline2"');
  });

  it("prefixes spreadsheet formula starters with an apostrophe", () => {
    expect(csvEscape("=2+5")).toBe("'\"=2+5\"".slice(1, -1) === "'=2+5" ? "'=2+5" : "'=2+5");
    expect(csvEscape("+91 98111")).toBe("'+91 98111");
    expect(csvEscape("-10")).toBe("'-10");
    expect(csvEscape("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvEscape("|cmd")).toBe("'|cmd");
    expect(csvEscape("%1")).toBe("'%1");
  });

  it("leaves ordinary values alone and formats cells", () => {
    expect(csvEscape("Arjun Mehta")).toBe("Arjun Mehta");
    expect(csvEscape(null)).toBe("");
    expect(csvEscape(undefined)).toBe("");
    expect(csvEscape(true)).toBe("Yes");
    expect(csvEscape(42)).toBe("42");
  });

  it("builds a stable CSV document with headers first", () => {
    const csv = toCsv(["Lead", "Phone"], [["Arjun, A", "+91 98111"], ["=bad", "x"]]);
    const lines = csv.replace(/^\uFEFF/, "").trim().split("\r\n");
    expect(lines[0]).toBe("Lead,Phone");
    expect(lines[1]).toBe('"Arjun, A",' + "'" + '+91 98111');
    expect(lines[2]).toBe("'=bad,x");
  });
});
