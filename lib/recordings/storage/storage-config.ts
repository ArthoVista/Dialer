import {
  isValidStorageProvider,
  type RecordingS3Config,
  type StorageProviderId,
} from "./types";

/**
 * Provider-specific configuration resolution and endpoint validation.
 *
 * All four providers use the same S3-compatible driver. This module maps
 * each provider's settings to one normalized config: endpoint, region,
 * bucket, credentials and addressing style.
 *
 * Endpoint rules (SSRF protection):
 * - HTTPS only.
 * - No credentials in the URL and no non-default port.
 * - Reject localhost, loopback, link-local and private IP literals.
 * - Host must match the provider's documented domain, unless the operator
 *   explicitly allows a custom endpoint with
 *   RECORDING_ALLOW_CUSTOM_STORAGE_ENDPOINT=true (still public HTTPS).
 */

const REGION = /^[a-z0-9-]{2,32}$/;
const R2_ACCOUNT_ID = /^[a-f0-9]{32}$/i;

/** Documented Wasabi regions. Other regions are rejected. */
export const WASABI_REGIONS = [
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
] as const;

const PROVIDER_HOST_SUFFIX: Record<StorageProviderId, string> = {
  s3: ".amazonaws.com",
  r2: ".r2.cloudflarestorage.com",
  backblaze: ".backblazeb2.com",
  wasabi: ".wasabisys.com",
};

function isPrivateIpv4(host: string): boolean {
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;
  const parts = match.slice(1).map(Number);
  if (parts.some((part) => part < 0 || part > 255)) return false;
  const [a, b] = [parts[0]!, parts[1]!];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

function isBlockedHostname(host: string): boolean {
  const value = host.toLowerCase().replace(/\.$/, "");
  if (!value) return true;
  if (
    value === "localhost" ||
    value.endsWith(".localhost") ||
    value === "::1" ||
    value === "[::1]" ||
    value === "0.0.0.0" ||
    value === "::"
  ) {
    return true;
  }
  if (value.startsWith("[")) return true; // IPv6 literals are not allowed.
  return isPrivateIpv4(value);
}

export interface EndpointValidation {
  ok: boolean;
  endpoint: string | null;
  reason: string;
}

/** Validate an S3-compatible endpoint URL for a provider. */
export function validateStorageEndpoint(
  raw: string,
  provider: StorageProviderId,
  options: { allowCustom?: boolean } = {},
): EndpointValidation {
  const value = raw.trim();
  if (!value) return { ok: false, endpoint: null, reason: "Endpoint is missing." };

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, endpoint: null, reason: "Endpoint is not a valid URL." };
  }
  if (url.protocol !== "https:") {
    return {
      ok: false,
      endpoint: null,
      reason: "Endpoint must use HTTPS.",
    };
  }
  if (url.username || url.password) {
    return {
      ok: false,
      endpoint: null,
      reason: "Endpoint must not contain credentials.",
    };
  }
  if (url.port && url.port !== "443") {
    return {
      ok: false,
      endpoint: null,
      reason: "Endpoint must use the default HTTPS port.",
    };
  }
  if (url.search || url.hash) {
    return {
      ok: false,
      endpoint: null,
      reason: "Endpoint must not contain a query string or fragment.",
    };
  }
  const host = url.hostname.toLowerCase();
  if (isBlockedHostname(host)) {
    return {
      ok: false,
      endpoint: null,
      reason: "Endpoint host is not allowed.",
    };
  }
  const suffix = PROVIDER_HOST_SUFFIX[provider];
  const matchesProvider =
    host === suffix.slice(1) || host.endsWith(suffix);
  if (!matchesProvider && !options.allowCustom) {
    return {
      ok: false,
      endpoint: null,
      reason: `Endpoint host must be on ${suffix.slice(1)}.`,
    };
  }
  const normalized = `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, "")}`;
  return { ok: true, endpoint: normalized, reason: "OK" };
}

function readTrimmed(env: NodeJS.ProcessEnv, name: string): string | null {
  return env[name]?.trim() || null;
}

function allowCustomEndpoint(env: NodeJS.ProcessEnv): boolean {
  return readTrimmed(env, "RECORDING_ALLOW_CUSTOM_STORAGE_ENDPOINT") === "true";
}

function buildConfig(
  provider: StorageProviderId,
  input: {
    bucket: string | null;
    region: string | null;
    accessKeyId: string | null;
    secretAccessKey: string | null;
    endpoint: string | null;
    defaultEndpoint: string | null;
    forcePathStyle: boolean;
  },
  env: NodeJS.ProcessEnv,
): RecordingS3Config | null {
  if (
    !input.bucket ||
    !input.region ||
    !input.accessKeyId ||
    !input.secretAccessKey
  ) {
    return null;
  }
  const rawEndpoint = input.endpoint ?? input.defaultEndpoint;
  if (!rawEndpoint) return null;
  const validation = validateStorageEndpoint(rawEndpoint, provider, {
    allowCustom: allowCustomEndpoint(env),
  });
  if (!validation.ok || !validation.endpoint) return null;

  return {
    provider,
    bucket: input.bucket,
    region: input.region,
    endpoint: validation.endpoint,
    accessKeyId: input.accessKeyId,
    secretAccessKey: input.secretAccessKey,
    forcePathStyle: input.forcePathStyle,
  };
}

/** Resolve a normalized config for one specific provider. */
export function getStorageConfigForProvider(
  provider: StorageProviderId,
  env: NodeJS.ProcessEnv = process.env,
): RecordingS3Config | null {
  const read = (name: string) => readTrimmed(env, name);

  switch (provider) {
    case "s3": {
      const region = read("RECORDING_S3_REGION");
      const regionOk = region === null || REGION.test(region);
      if (!regionOk) return null;
      return buildConfig(
        "s3",
        {
          bucket: read("RECORDING_S3_BUCKET"),
          region,
          accessKeyId: read("RECORDING_S3_ACCESS_KEY_ID"),
          secretAccessKey: read("RECORDING_S3_SECRET_ACCESS_KEY"),
          endpoint: read("RECORDING_S3_ENDPOINT"),
          defaultEndpoint: region
            ? `https://s3.${region}.amazonaws.com`
            : null,
          forcePathStyle: read("RECORDING_S3_FORCE_PATH_STYLE") === "true",
        },
        env,
      );
    }
    case "r2": {
      const accountId = read("RECORDING_R2_ACCOUNT_ID");
      if (accountId && !R2_ACCOUNT_ID.test(accountId)) return null;
      return buildConfig(
        "r2",
        {
          bucket: read("RECORDING_R2_BUCKET"),
          region: "auto",
          accessKeyId: read("RECORDING_R2_ACCESS_KEY_ID"),
          secretAccessKey: read("RECORDING_R2_SECRET_ACCESS_KEY"),
          endpoint: read("RECORDING_R2_ENDPOINT"),
          defaultEndpoint: accountId
            ? `https://${accountId}.r2.cloudflarestorage.com`
            : null,
          forcePathStyle: true,
        },
        env,
      );
    }
    case "backblaze": {
      const region = read("RECORDING_B2_REGION");
      const validRegion = region !== null && REGION.test(region);
      return buildConfig(
        "backblaze",
        {
          bucket: read("RECORDING_B2_BUCKET"),
          region: validRegion ? region : null,
          accessKeyId: read("RECORDING_B2_KEY_ID"),
          secretAccessKey: read("RECORDING_B2_APPLICATION_KEY"),
          endpoint: read("RECORDING_B2_ENDPOINT"),
          defaultEndpoint: validRegion
            ? `https://s3.${region}.backblazeb2.com`
            : null,
          forcePathStyle: true,
        },
        env,
      );
    }
    case "wasabi": {
      const region = read("RECORDING_WASABI_REGION");
      const validRegion =
        region !== null &&
        (WASABI_REGIONS as readonly string[]).includes(region);
      if (!validRegion) return null;
      return buildConfig(
        "wasabi",
        {
          bucket: read("RECORDING_WASABI_BUCKET"),
          region,
          accessKeyId: read("RECORDING_WASABI_ACCESS_KEY_ID"),
          secretAccessKey: read("RECORDING_WASABI_SECRET_ACCESS_KEY"),
          endpoint: read("RECORDING_WASABI_ENDPOINT"),
          defaultEndpoint: `https://s3.${region}.wasabisys.com`,
          forcePathStyle: true,
        },
        env,
      );
    }
    default:
      return null;
  }
}

/** Provider selected by RECORDING_STORAGE_PROVIDER, or null when unset/invalid. */
export function getSelectedStorageProvider(
  env: NodeJS.ProcessEnv = process.env,
): StorageProviderId | null {
  const raw = readTrimmed(env, "RECORDING_STORAGE_PROVIDER");
  return isValidStorageProvider(raw) ? raw : null;
}

/** Config for the currently selected provider. Null when not fully configured. */
export function resolveActiveStorageConfig(
  env: NodeJS.ProcessEnv = process.env,
): RecordingS3Config | null {
  const provider = getSelectedStorageProvider(env);
  if (!provider) return null;
  return getStorageConfigForProvider(provider, env);
}
