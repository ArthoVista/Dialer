import { randomUUID } from "node:crypto";

/**
 * Structured server-side logging (one JSON object per line).
 *
 * Sensitive values are redacted by key name and long strings are truncated,
 * so passwords, tokens, full phone numbers and raw provider payloads must
 * never reach the log stream. Callers pass event names and safe fields only.
 */
const SENSITIVE_KEY = /password|token|secret|authorization|cookie|api[-_]?key|phone|recordingurl/i;
const MAX_STRING = 300;

export type LogLevel = "info" | "warn" | "error";

export function newCorrelationId(): string {
  return randomUUID();
}

export function correlationIdFromRequest(request: Request): string {
  const incoming = request.headers.get("x-correlation-id") ?? "";
  return /^[A-Za-z0-9-]{8,64}$/.test(incoming) ? incoming : newCorrelationId();
}

export function redact(value: unknown, key = ""): unknown {
  if (key && SENSITIVE_KEY.test(key)) return "[redacted]";
  if (typeof value === "string") {
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  }
  if (Array.isArray(value)) return value.map((item) => redact(item));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = redact(v, k);
    }
    return out;
  }
  return value;
}

export function log(
  level: LogLevel,
  event: string,
  fields: Record<string, unknown> = {},
  correlationId?: string,
): void {
  const line = JSON.stringify(
    redact({ level, event, correlationId: correlationId ?? null, ...fields }),
  );
  if (level === "error") console.error(line);
  else console.log(line);
}

/** Safe error name for logs — never the message, which may contain numbers. */
export function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}
