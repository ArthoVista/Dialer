import { describe, expect, it } from "vitest";

import {
  contentSecurityPolicy,
  securityHeaders,
} from "@/lib/security/headers";
import { redact, correlationIdFromRequest } from "@/lib/observability/logger";
import { validateServerEnv } from "@/lib/env";
import {
  checkRateLimit,
  recordRateHit,
  resetRateLimits,
  RATE_LIMITS,
} from "@/lib/auth/rate-limit";

describe("Stage 9 security headers", () => {
  it("always sets nosniff, frame deny, referrer and permissions policies", () => {
    const h = new Map(securityHeaders({ NODE_ENV: "development" } as unknown as NodeJS.ProcessEnv).map((x) => [x.key, x.value]));
    expect(h.get("x-content-type-options")).toBe("nosniff");
    expect(h.get("x-frame-options")).toBe("DENY");
    expect(h.get("referrer-policy")).toContain("strict-origin");
    expect(h.get("permissions-policy")).toContain("microphone=()");
    expect(h.has("strict-transport-security")).toBe(false);
  });

  it("adds HSTS only in production", () => {
    const h = new Map(securityHeaders({ NODE_ENV: "production" } as unknown as NodeJS.ProcessEnv).map((x) => [x.key, x.value]));
    expect(h.get("strict-transport-security")).toContain("max-age=");
  });

  it("CSP forbids framing and has no eval in production", () => {
    const prod = contentSecurityPolicy({ NODE_ENV: "production" } as unknown as NodeJS.ProcessEnv);
    expect(prod).toContain("frame-ancestors 'none'");
    expect(prod).not.toContain("unsafe-eval");
    expect(prod).not.toContain("script-src 'self' *");
    const dev = contentSecurityPolicy({ NODE_ENV: "development" } as unknown as NodeJS.ProcessEnv);
    expect(dev).toContain("unsafe-eval");
  });
});

describe("Stage 9 logger redaction", () => {
  it("masks sensitive keys at any depth", () => {
    const out = redact({ password: "x", nested: { apiToken: "y", phone: "+919999999999", note: "ok" } }) as Record<string, unknown>;
    expect(out.password).toBe("[redacted]");
    const nested = out.nested as Record<string, unknown>;
    expect(nested.apiToken).toBe("[redacted]");
    expect(nested.phone).toBe("[redacted]");
    expect(nested.note).toBe("ok");
  });

  it("truncates long strings", () => {
    const out = redact({ note: "a".repeat(1000) }) as Record<string, unknown>;
    expect(String(out.note).length).toBeLessThanOrEqual(303);
  });

  it("validates inbound correlation ids", () => {
    const good = correlationIdFromRequest(new Request("http://x/", { headers: { "x-correlation-id": "abc-1234-def" } }));
    expect(good).toBe("abc-1234-def");
    const bad = correlationIdFromRequest(new Request("http://x/", { headers: { "x-correlation-id": "bad <script>" } }));
    expect(bad).not.toContain("<");
    expect(bad.length).toBeGreaterThanOrEqual(8);
  });
});

describe("Stage 9 env validation", () => {
  it("errors on missing DATABASE_URL and short AUTH_SECRET, naming variables only", () => {
    const r = validateServerEnv({ AUTH_SECRET: "short" } as unknown as NodeJS.ProcessEnv);
    expect(r.errors.join(" ")).toContain("DATABASE_URL");
    expect(r.errors.join(" ")).toContain("AUTH_SECRET");
    expect(r.errors.join(" ")).not.toContain("short");
  });

  it("missing Exotel keys are warnings, not errors", () => {
    const r = validateServerEnv({
      DATABASE_URL: "postgresql://x",
      AUTH_SECRET: "a".repeat(40),
    } as unknown as NodeJS.ProcessEnv);
    expect(r.errors).toEqual([]);
    expect(r.warnings.join(" ")).toContain("EXOTEL_API_KEY");
  });
});

describe("Stage 9 rate limiting", () => {
  it("blocks after the configured hits and resets after the window", () => {
    resetRateLimits();
    const t0 = new Date("2026-12-14T00:00:00Z");
    const limit = RATE_LIMITS.heartbeat.limit;
    for (let i = 0; i < limit; i += 1) recordRateHit("heartbeat", "user-1", t0);
    expect(checkRateLimit("heartbeat", "user-1", t0).blocked).toBe(true);
    expect(checkRateLimit("heartbeat", "user-2", t0).blocked).toBe(false);
    const later = new Date(t0.getTime() + RATE_LIMITS.heartbeat.windowMs + 1);
    expect(checkRateLimit("heartbeat", "user-1", later).blocked).toBe(false);
  });
});
