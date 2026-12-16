import { z } from "zod";

import { getSettingField, type SettingField } from "./registry";

/**
 * Server-side validation for telephony setting changes.
 *
 * Returns normalized strings ready for storage. Secrets submitted as an empty
 * string are treated as "no change": a saved secret is never read back or
 * re-sent, and clearing a secret is not supported from the UI.
 */

export type NormalizedChanges = Record<string, string | null>;

export interface ValidationResult {
  ok: boolean;
  message?: string;
  changes?: NormalizedChanges;
}

const PHONE = /^\+[1-9]\d{7,14}$/;
const SIP = /^sip:[^\s]{3,120}$/;
const HOST = /^(api\.exotel\.com|api\.in\.exotel\.com)$/;
const BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
const REGION = /^[a-z0-9-]{2,32}$/;
const ACCOUNT_SID = /^[A-Za-z0-9_-]{4,64}$/;
const R2_ACCOUNT_ID = /^[a-f0-9]{32}$/i;
const STORAGE_PROVIDERS = ["s3", "r2", "backblaze", "wasabi"] as const;
const WASABI_REGIONS = new Set([
  "us-east-1",
  "us-east-2",
  "us-central-1",
  "us-west-1",
  "us-west-2",
  "ca-central-1",
  "eu-central-1",
  "eu-central-2",
  "eu-west-1",
  "eu-west-2",
  "eu-south-1",
  "eu-north-1",
  "ap-southeast-1",
  "ap-southeast-2",
  "ap-northeast-1",
  "ap-northeast-2",
]);
const HTTPS_URL = /^https:\/\/[^\s]+$/i;

function validHttpUrl(value: string): string | "invalid" {
  if (!HTTPS_URL.test(value)) return "invalid";
  try {
    const url = new URL(value);
    if (url.username || url.password) return "invalid";
    if (url.port && url.port !== "443") return "invalid";
    if (url.search || url.hash) return "invalid";
  } catch {
    return "invalid";
  }
  return value.replace(/\/+$/, "");
}

function fail(message: string): ValidationResult {
  return { ok: false, message };
}

function normalizeBoolean(raw: unknown): string | null {
  if (typeof raw === "boolean") return raw ? "true" : "false";
  if (raw === "true" || raw === "false") return raw;
  return null;
}

function normalizeInt(field: SettingField, raw: unknown): string | null | "invalid" {
  if (raw === "" || raw === null) {
    return field.key === "callingWindowStartHour" ||
      field.key === "callingWindowEndHour"
      ? null
      : "invalid";
  }
  const value =
    typeof raw === "number"
      ? raw
      : typeof raw === "string" && /^\d{1,10}$/.test(raw.trim())
        ? Number.parseInt(raw.trim(), 10)
        : Number.NaN;
  if (!Number.isInteger(value)) return "invalid";
  if (field.min !== undefined && value < field.min) return "invalid";
  if (field.max !== undefined && value > field.max) return "invalid";
  return String(value);
}

function normalizeString(field: SettingField, raw: unknown): string | null | "invalid" {
  if (typeof raw !== "string") return "invalid";
  const value = raw.trim();
  if (value.length > 4096) return "invalid";

  if (!value) {
    // Optional fields can be cleared; required credentials can too, but
    // activation gates then block calling or recording.
    return null;
  }

  switch (field.key) {
    case "subdomain":
      return HOST.test(value) ? value : "invalid";
    case "storageProvider":
      return (STORAGE_PROVIDERS as readonly string[]).includes(value)
        ? value
        : "invalid";
    case "callerId":
      return PHONE.test(value) ? value : "invalid";
    case "agentFromNumber":
      return PHONE.test(value) || SIP.test(value) ? value : "invalid";
    case "webhookUrl":
      return /^https:\/\/[^\s]+$/i.test(value) ? value.replace(/\/+$/, "") : "invalid";
    case "s3Endpoint":
    case "r2Endpoint":
    case "b2Endpoint":
    case "wasabiEndpoint":
      return validHttpUrl(value);
    case "accountSid":
      return ACCOUNT_SID.test(value) ? value : "invalid";
    case "s3Bucket":
    case "r2Bucket":
    case "b2Bucket":
    case "wasabiBucket":
      return BUCKET.test(value) ? value : "invalid";
    case "s3Region":
      return REGION.test(value) ? value : "invalid";
    case "b2Region":
      return REGION.test(value) ? value : "invalid";
    case "wasabiRegion":
      return WASABI_REGIONS.has(value) ? value : "invalid";
    case "r2AccountId":
      return R2_ACCOUNT_ID.test(value) ? value : "invalid";
    default:
      return value;
  }
}

const bodySchema = z
  .object({
    values: z.record(z.string(), z.unknown()),
  })
  .strict();

export function validateSettingChanges(rawBody: unknown): ValidationResult {
  const parsed = bodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return fail("The configuration payload is not valid.");
  }

  const entries = Object.entries(parsed.data.values);
  if (entries.length === 0) {
    return fail("No configuration changes were sent.");
  }
  if (entries.length > 40) {
    return fail("Too many configuration changes were sent.");
  }

  const changes: NormalizedChanges = {};

  for (const [key, raw] of entries) {
    const field = getSettingField(key);
    if (!field) {
      return fail(`Unknown setting: ${key.slice(0, 40)}.`);
    }
    if (field.fixed) {
      return fail(`${field.label} is read-only.`);
    }

    if (field.secret && (raw === "" || raw === null || raw === undefined)) {
      // Keep the saved secret; never require a round trip of its value.
      continue;
    }

    if (field.type === "boolean") {
      const value = normalizeBoolean(raw);
      if (value === null) return fail(`${field.label} must be true or false.`);
      changes[key] = value;
      continue;
    }

    if (field.type === "int") {
      const value = normalizeInt(field, raw);
      if (value === "invalid") {
        return fail(`${field.label} is not a valid number in the allowed range.`);
      }
      changes[key] = value;
      continue;
    }

    if (field.type === "enum") {
      const value = normalizeString(field, raw);
      if (value === "invalid") {
        return fail(`${field.label} has an unsupported value.`);
      }
      changes[key] = value;
      continue;
    }

    const value = normalizeString(field, raw);
    if (value === "invalid") {
      return fail(`${field.label} is not valid.`);
    }
    if (field.secret && value !== null && value.length < 6) {
      return fail(`${field.label} is too short.`);
    }
    changes[key] = value;
  }

  if (Object.keys(changes).length === 0) {
    return fail("No configuration changes were sent.");
  }

  return { ok: true, changes };
}
