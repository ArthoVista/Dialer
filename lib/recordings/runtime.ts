import { getEffectiveEnv } from "@/lib/settings/effective-env";
import {
  getRecordingConfigStatus,
  type RecordingConfigStatus,
} from "./config";
import { getRecordingStorage } from "./s3-storage";
import type { PrivateRecordingStorage } from "./storage";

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

export async function getRuntimeRecordingStorage(): Promise<PrivateRecordingStorage | null> {
  return getRecordingStorage(await getEffectiveEnv());
}
