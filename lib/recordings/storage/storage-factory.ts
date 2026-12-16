import {
  getStorageConfigForProvider,
  resolveActiveStorageConfig,
} from "./storage-config";
import { createBackblazeB2Storage } from "./providers/backblaze-b2";
import { createR2Storage } from "./providers/r2";
import { createS3Storage } from "./providers/s3";
import { createWasabiStorage } from "./providers/wasabi";
import type {
  RecordingS3Config,
  RecordingStorageDriver,
  StorageProviderId,
} from "./types";

/**
 * Storage factory.
 *
 * - The active provider is resolved from RECORDING_STORAGE_PROVIDER (which
 *   already merges environment and saved settings) and used for new uploads.
 * - A specific provider can be resolved separately so existing recordings
 *   keep using the provider and credentials they were stored with.
 * - There is no fallback to a different provider. Missing configuration
 *   returns null and the caller reports a safe error.
 */

function createDriverByProvider(
  provider: StorageProviderId,
  config: RecordingS3Config,
): RecordingStorageDriver {
  switch (provider) {
    case "r2":
      return createR2Storage(config);
    case "backblaze":
      return createBackblazeB2Storage(config);
    case "wasabi":
      return createWasabiStorage(config);
    case "s3":
    default:
      return createS3Storage(config);
  }
}

export function createStorageForConfig(
  config: RecordingS3Config,
): RecordingStorageDriver {
  const provider = config.provider ?? "s3";
  return createDriverByProvider(provider, config);
}

const cache = new Map<string, RecordingStorageDriver>();

function cacheKey(provider: StorageProviderId, config: RecordingS3Config): string {
  return [
    provider,
    config.bucket,
    config.region,
    config.endpoint,
    config.forcePathStyle ? "1" : "0",
    config.accessKeyId,
    config.secretAccessKey,
  ].join("|");
}

/** Storage driver for one explicit provider, or null when not configured. */
export function getStorageForProvider(
  provider: StorageProviderId,
  env: NodeJS.ProcessEnv = process.env,
): RecordingStorageDriver | null {
  const config = getStorageConfigForProvider(provider, env);
  if (!config) return null;
  const key = cacheKey(provider, config);
  const existing = cache.get(key);
  if (existing) return existing;
  if (cache.size >= 16) cache.clear();
  const driver = createDriverByProvider(provider, config);
  cache.set(key, driver);
  return driver;
}

/** Storage driver for the currently selected provider, or null. */
export function getRecordingStorage(
  env: NodeJS.ProcessEnv = process.env,
): RecordingStorageDriver | null {
  const config = resolveActiveStorageConfig(env);
  if (!config || !config.provider) return null;
  return getStorageForProvider(config.provider, env);
}

/** Test hook: clear the cached drivers after changing environment values. */
export function resetRecordingStorageCache(): void {
  cache.clear();
}
