/**
 * Recording configuration. Server-side only. Values are never logged.
 *
 * Recording stays OFF unless the operator explicitly sets
 * EXOTEL_RECORDING_ENABLED=true AND private storage is configured. A real
 * Exotel recording must still be proven on the account before production use;
 * see docs/CALL_RECORDING.md.
 */

export const DEFAULT_RETENTION_DAYS = 90;
export const DEFAULT_SIGNED_URL_TTL_SECONDS = 300;
export const DEFAULT_MAX_FILE_BYTES = 50 * 1024 * 1024;
export const DEFAULT_CALLBACK_PATH = "/api/telephony/webhooks/exotel";

/**
 * Default allowlist for provider recording hosts. Exotel documents temporary
 * pre-signed S3 links on amazonaws.com. Operators can override with
 * EXOTEL_RECORDING_HOST_ALLOWLIST (comma separated, `*.example.com` allowed).
 */
export const DEFAULT_ALLOWED_HOSTS = [
  "*.exotel.com",
  "*.amazonaws.com",
  "*.cloudfront.net",
];

export interface RecordingS3Config {
  bucket: string;
  region: string;
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
}

export interface RecordingConfigStatus {
  /** Operator flag; recording is requested on new calls only when ready. */
  enabled: boolean;
  storageConfigured: boolean;
  storageProvider: string | null;
  retentionDays: number;
  signedUrlTtlSeconds: number;
  maxFileBytes: number;
  callbackUrlConfigured: boolean;
  allowedHosts: string[];
  /** enabled AND storage configured. */
  ready: boolean;
}

function readInt(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isInteger(value) || value < min || value > max) return fallback;
  return value;
}

function readTrimmed(env: NodeJS.ProcessEnv, name: string): string | null {
  return env[name]?.trim() || null;
}

export function getRecordingS3Config(
  env: NodeJS.ProcessEnv = process.env,
): RecordingS3Config | null {
  const bucket = readTrimmed(env, "RECORDING_S3_BUCKET");
  const region = readTrimmed(env, "RECORDING_S3_REGION");
  const accessKeyId = readTrimmed(env, "RECORDING_S3_ACCESS_KEY_ID");
  const secretAccessKey = readTrimmed(env, "RECORDING_S3_SECRET_ACCESS_KEY");
  if (!bucket || !region || !accessKeyId || !secretAccessKey) return null;

  const endpoint =
    readTrimmed(env, "RECORDING_S3_ENDPOINT") ??
    `https://s3.${region}.amazonaws.com`;
  const forcePathStyleRaw = readTrimmed(env, "RECORDING_S3_FORCE_PATH_STYLE");

  return {
    bucket,
    region,
    endpoint,
    accessKeyId,
    secretAccessKey,
    forcePathStyle: forcePathStyleRaw === "true",
  };
}

export function getRecordingAllowedHosts(
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const raw = readTrimmed(env, "EXOTEL_RECORDING_HOST_ALLOWLIST");
  if (!raw) return DEFAULT_ALLOWED_HOSTS;
  const hosts = raw
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
  return hosts.length > 0 ? hosts : DEFAULT_ALLOWED_HOSTS;
}

export function getRecordingConfigStatus(
  env: NodeJS.ProcessEnv = process.env,
): RecordingConfigStatus {
  const enabled = readTrimmed(env, "EXOTEL_RECORDING_ENABLED") === "true";
  const storageProvider = readTrimmed(env, "RECORDING_STORAGE_PROVIDER");
  const storageConfigured =
    storageProvider === "s3" && getRecordingS3Config(env) !== null;

  return {
    enabled,
    storageConfigured,
    storageProvider: storageConfigured ? storageProvider : storageProvider || null,
    retentionDays: readInt(env, "RECORDING_RETENTION_DAYS", DEFAULT_RETENTION_DAYS, 1, 3650),
    signedUrlTtlSeconds: readInt(
      env,
      "RECORDING_SIGNED_URL_TTL_SECONDS",
      DEFAULT_SIGNED_URL_TTL_SECONDS,
      30,
      3600,
    ),
    maxFileBytes: readInt(
      env,
      "RECORDING_MAX_FILE_BYTES",
      DEFAULT_MAX_FILE_BYTES,
      1024,
      500 * 1024 * 1024,
    ),
    callbackUrlConfigured: Boolean(
      readTrimmed(env, "EXOTEL_RECORDING_CALLBACK_URL") ??
        readTrimmed(env, "EXOTEL_WEBHOOK_URL"),
    ),
    allowedHosts: getRecordingAllowedHosts(env),
    ready: enabled && storageConfigured,
  };
}

/** True only when recording is enabled and private storage is configured. */
export function isRecordingEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return getRecordingConfigStatus(env).ready;
}

/** Retention expiry from an availability timestamp. */
export function retentionExpiresAt(
  availableAt: Date,
  retentionDays: number,
): Date {
  return new Date(availableAt.getTime() + retentionDays * 24 * 60 * 60 * 1000);
}
