/**
 * Exotel configuration from server environment variables.
 * Values are read only on the server. This module never logs values.
 */

export interface ExotelConfigValues {
  apiKey: string;
  apiToken: string;
  accountSid: string;
  subdomain: string;
  callerId: string | null;
  webhookSecret: string | null;
  webhookUrl: string | null;
  testCallEnabled: boolean;
  testNumber: string | null;
  agentFromNumber: string | null;
}

export interface ExotelConfigStatus {
  configured: boolean;
  /** Variable names that are missing. Never values. */
  missing: string[];
  subdomain: string;
  callerIdConfigured: boolean;
  webhookSecretConfigured: boolean;
  webhookUrlConfigured: boolean;
  testCallEnabled: boolean;
  testNumberConfigured: boolean;
  agentFromConfigured: boolean;
  /** Stage 6 gate: production manual calling stays off until verified. */
  manualCallingEnabled: boolean;
  /** Optional Asia/Kolkata calling window, hours 0-23. Unset = no check. */
  callingWindowStartHour: number | null;
  callingWindowEndHour: number | null;
  /** Stage 7 gate: automatic progressive calling. Default false. */
  progressiveCallingEnabled: boolean;
  /** Only true after a real Exotel call succeeded and was confirmed. */
  accountCallVerified: boolean;
}

export function parseCallingWindowHour(
  env: NodeJS.ProcessEnv,
  name: string,
): number | null {
  const raw = env[name]?.trim();
  if (!raw) return null;
  const value = Number.parseInt(raw, 10);
  if (!Number.isInteger(value) || value < 0 || value > 23) return null;
  return value;
}

/**
 * True when `date` is inside the configured Asia/Kolkata calling window.
 * Pure helper: `hour` is the hour of day in Asia/Kolkata. Supports an
 * overnight window (start > end) by treating it as wrapping past midnight.
 */
export function isWithinCallingWindow(
  startHour: number | null,
  endHour: number | null,
  hour: number,
): boolean {
  if (startHour == null || endHour == null) return true;
  if (startHour === endHour) return true;
  if (startHour < endHour) return hour >= startHour && hour < endHour;
  return hour >= startHour || hour < endHour;
}

export function kolkataHour(date: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const hourPart = parts.find((p) => p.type === "hour");
  const hour = hourPart ? Number.parseInt(hourPart.value, 10) : 0;
  return Number.isFinite(hour) ? hour % 24 : 0;
}

export function getExotelConfigStatus( 
  env: NodeJS.ProcessEnv = process.env,
): ExotelConfigStatus {
  const get = (name: string) =>
    env[name]?.trim() ? env[name]!.trim() : null;

  const missing: string[] = [];
  if (!get("EXOTEL_API_KEY")) missing.push("EXOTEL_API_KEY");
  if (!get("EXOTEL_API_TOKEN")) missing.push("EXOTEL_API_TOKEN");
  if (!get("EXOTEL_ACCOUNT_SID")) missing.push("EXOTEL_ACCOUNT_SID");

  return {
    configured: missing.length === 0,
    missing,
    subdomain: get("EXOTEL_SUBDOMAIN") ?? "api.exotel.com",
    callerIdConfigured: Boolean(get("EXOTEL_CALLER_ID")),
    webhookSecretConfigured: Boolean(get("EXOTEL_WEBHOOK_SECRET")),
    webhookUrlConfigured: Boolean(get("EXOTEL_WEBHOOK_URL")),
    testCallEnabled: get("EXOTEL_TEST_CALL_ENABLED") === "true",
    testNumberConfigured: Boolean(get("EXOTEL_TEST_NUMBER")),
    agentFromConfigured: Boolean(get("EXOTEL_AGENT_FROM_NUMBER")),
    manualCallingEnabled: get("EXOTEL_MANUAL_CALLING_ENABLED") === "true",
    callingWindowStartHour: parseCallingWindowHour(env, "EXOTEL_CALLING_WINDOW_START_HOUR"),
    progressiveCallingEnabled: get("EXOTEL_PROGRESSIVE_CALLING_ENABLED") === "true",
    accountCallVerified: get("EXOTEL_ACCOUNT_CALL_VERIFIED") === "true",
    callingWindowEndHour: parseCallingWindowHour(env, "EXOTEL_CALLING_WINDOW_END_HOUR"),
  };
}

export function getExotelConfig(
  env: NodeJS.ProcessEnv = process.env,
): ExotelConfigValues | null {
  const status = getExotelConfigStatus(env);
  if (!status.configured) return null;

  const get = (name: string) => readEnv(env, name);
  return {
    apiKey: get("EXOTEL_API_KEY")!,
    apiToken: get("EXOTEL_API_TOKEN")!,
    accountSid: get("EXOTEL_ACCOUNT_SID")!,
    subdomain: status.subdomain,
    callerId: get("EXOTEL_CALLER_ID"),
    webhookSecret: get("EXOTEL_WEBHOOK_SECRET"),
    webhookUrl: get("EXOTEL_WEBHOOK_URL"),
    testCallEnabled: status.testCallEnabled,
    testNumber: get("EXOTEL_TEST_NUMBER"),
    agentFromNumber: get("EXOTEL_AGENT_FROM_NUMBER"),
  };
}

function readEnv(env: NodeJS.ProcessEnv, name: string): string | null {
  const value = env[name]?.trim();
  return value ? value : null;
}
