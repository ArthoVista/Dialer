import { db } from "@/lib/db";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES_PER_EMAIL = 5;
const MAX_FAILURES_PER_IP = 25;
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export interface LoginAttemptInput {
  email: string;
  ipAddress: string;
  success: boolean;
}

export async function isLoginRateLimited(
  email: string,
  ipAddress: string,
): Promise<boolean> {
  const since = new Date(Date.now() - WINDOW_MS);

  const [emailFailures, ipFailures] = await Promise.all([
    db.loginAttempt.count({
      where: { email, success: false, createdAt: { gte: since } },
    }),
    db.loginAttempt.count({
      where: { ipAddress, success: false, createdAt: { gte: since } },
    }),
  ]);

  return (
    emailFailures >= MAX_FAILURES_PER_EMAIL ||
    ipFailures >= MAX_FAILURES_PER_IP
  );
}

export async function recordLoginAttempt(
  input: LoginAttemptInput,
): Promise<void> {
  await db.loginAttempt.create({
    data: {
      email: input.email,
      ipAddress: input.ipAddress,
      success: input.success,
    },
  });

  if (input.success) {
    await db.loginAttempt.deleteMany({
      where: { createdAt: { lt: new Date(Date.now() - RETENTION_MS) } },
    });
  }
}

/**
 * Fixed-window limits for non-login endpoints (Stage 9).
 *
 * In-process counters are correct for the documented deployment: one
 * persistent Node process (plus the optional worker, which does not serve
 * HTTP). Login above stays database-backed. A multi-replica deployment
 * must replace this with a shared store — see docs/PRODUCTION_DEPLOYMENT.md.
 */
export const RATE_LIMITS = {
  import: { limit: 10, windowMs: 60 * 60 * 1000 },
  export: { limit: 20, windowMs: 60 * 60 * 1000 },
  heartbeat: { limit: 120, windowMs: 60 * 1000 },
  webhook: { limit: 300, windowMs: 60 * 1000 },
  dial: { limit: 60, windowMs: 60 * 60 * 1000 },
  playback: { limit: 120, windowMs: 60 * 1000 },
  connectionTest: { limit: 10, windowMs: 60 * 1000 },
} as const;

export type RateLimitScope = keyof typeof RATE_LIMITS;

export interface RateLimitResult {
  blocked: boolean;
  retryAfterSeconds: number;
}

const hits = new Map<string, { count: number; windowStart: number }>();

export function resetRateLimits(): void {
  hits.clear();
}

export function recordRateHit(
  scope: RateLimitScope,
  key: string,
  now: Date = new Date(),
): void {
  const rule = RATE_LIMITS[scope];
  const mapKey = `${scope}:${key}`;
  const entry = hits.get(mapKey);
  const t = now.getTime();
  if (!entry || t - entry.windowStart >= rule.windowMs) {
    hits.set(mapKey, { count: 1, windowStart: t });
  } else {
    entry.count += 1;
  }
}

export function checkRateLimit(
  scope: RateLimitScope,
  key: string,
  now: Date = new Date(),
): RateLimitResult {
  const rule = RATE_LIMITS[scope];
  const entry = hits.get(`${scope}:${key}`);
  if (!entry) return { blocked: false, retryAfterSeconds: 0 };
  const elapsed = now.getTime() - entry.windowStart;
  if (elapsed >= rule.windowMs) return { blocked: false, retryAfterSeconds: 0 };
  const blocked = entry.count >= rule.limit;
  return {
    blocked,
    retryAfterSeconds: blocked ? Math.ceil((rule.windowMs - elapsed) / 1000) : 0,
  };
}
