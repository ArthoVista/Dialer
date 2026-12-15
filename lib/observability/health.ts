/**
 * Public-safe health payload. Coarse booleans only — no versions, hosts,
 * counts, or credential states beyond "configured / ready".
 *
 * Caller injects check results so the builder is unit-testable and the DB
 * timeout lives in the route. `worker` reflects configuration intent
 * (WORKER_ENABLED), NOT a live ping of the worker process — see the
 * deployment doc for how operators verify the worker separately.
 */
export interface HealthChecks {
  dbUp: boolean;
  telephonyConfigured: boolean;
  telephonyRealCallingReady: boolean;
  workerConfigured: boolean;
}

export interface HealthPayload {
  status: "ok" | "degraded";
  db: "up" | "down";
  telephony: {
    configured: boolean;
    realCallingReady: boolean;
    /** Honest label: app may be healthy while telephony is not verified. */
    note: string;
  };
  worker: "configured" | "not_configured";
}

export function healthPayload(checks: HealthChecks): HealthPayload {
  return {
    status: checks.dbUp ? "ok" : "degraded",
    db: checks.dbUp ? "up" : "down",
    telephony: {
      configured: checks.telephonyConfigured,
      realCallingReady: checks.telephonyRealCallingReady,
      note: checks.telephonyRealCallingReady
        ? "Real calling gates pass."
        : "Real calling is not ready (preview/unconfigured).",
    },
    worker: checks.workerConfigured ? "configured" : "not_configured",
  };
}
