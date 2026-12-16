import { getEffectiveEnv } from "@/lib/settings/effective-env";
import {
  getRecordingConfigStatus,
  type RecordingConfigStatus,
} from "./config";
import { getStorageForProvider } from "./storage/storage-factory";
import {
  isValidStorageProvider,
  type RecordingStorageDriver,
} from "./storage/types";

/**
 * Runtime recording configuration.
 *
 * Reads the effective environment so operators can manage storage and
 * retention from the settings page without a restart. Environment variables
 * still win when set.
 */
export async function getRuntimeRecordingConfig(): Promise<RecordingConfigStatus> {
  return getRecordingConfigStatus(await getEffectiveEnv());
}

export async function isRecordingEnabledAtRuntime(): Promise<boolean> {
  return (await getRuntimeRecordingConfig()).ready;
}

/** Storage driver for the currently selected provider (new recordings). */
export async function getRuntimeRecordingStorage(): Promise<RecordingStorageDriver | null> {
  const env = await getEffectiveEnv();
  const { getRecordingStorage } = await import("./storage/storage-factory");
  return getRecordingStorage(env);
}

/**
 * Storage driver for the provider recorded on a CallRecording row.
 * Returns null when that provider is unsupported or not configured. Never
 * falls back to the currently selected provider.
 */
export async function getRuntimeStorageForProvider(
  provider: string | null | undefined,
): Promise<RecordingStorageDriver | null> {
  if (!isValidStorageProvider(provider)) return null;
  const env = await getEffectiveEnv();
  return getStorageForProvider(provider, env);
}
