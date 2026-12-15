import { describe, expect, it } from "vitest";

import {
  isWithinCallingWindow,
  parseCallingWindowHour,
} from "@/lib/telephony/exotel/config";
import {
  ACTIVE_CALL_STATUSES,
  CALL_STATUS_LABELS,
  DISPOSITION_LABELS,
  TERMINAL_CALL_STATUSES,
} from "@/lib/services/telephony/manual-call-service";

// Pure helpers only. No provider or database is touched here.

describe("calling window (Asia/Kolkata hours)", () => {
  it("allows everything when unset", () => {
    expect(isWithinCallingWindow(null, null, 3)).toBe(true);
    expect(isWithinCallingWindow(9, null, 3)).toBe(true);
  });

  it("enforces a normal same-day window [start, end)", () => {
    expect(isWithinCallingWindow(9, 18, 8)).toBe(false);
    expect(isWithinCallingWindow(9, 18, 9)).toBe(true);
    expect(isWithinCallingWindow(9, 18, 17)).toBe(true);
    expect(isWithinCallingWindow(9, 18, 18)).toBe(false);
  });

  it("supports an overnight window", () => {
    expect(isWithinCallingWindow(20, 6, 21)).toBe(true);
    expect(isWithinCallingWindow(20, 6, 2)).toBe(true);
    expect(isWithinCallingWindow(20, 6, 12)).toBe(false);
  });

  it("parses hours strictly (0-23) and ignores junk", () => {
    const env = { A: "9", B: "24", C: "-1", D: "abc" } as unknown as NodeJS.ProcessEnv;
    expect(parseCallingWindowHour(env, "A")).toBe(9);
    expect(parseCallingWindowHour(env, "B")).toBeNull();
    expect(parseCallingWindowHour(env, "C")).toBeNull();
    expect(parseCallingWindowHour(env, "D")).toBeNull();
  });
});

describe("call state sets", () => {
  it("active and terminal sets never overlap", () => {
    for (const s of TERMINAL_CALL_STATUSES) {
      expect(ACTIVE_CALL_STATUSES).not.toContain(s);
    }
    expect(ACTIVE_CALL_STATUSES).toContain("INITIATED");
    expect(TERMINAL_CALL_STATUSES).toContain("COMPLETED");
  });

  it("every internal status and disposition has a label", () => {
    expect(Object.keys(CALL_STATUS_LABELS)).toHaveLength(11);
    expect(DISPOSITION_LABELS.INTERESTED).toBe("Interested");
    expect(DISPOSITION_LABELS.CALLBACK_REQUESTED).toBe("Callback requested");
  });
});
