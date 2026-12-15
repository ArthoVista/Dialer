import { errorName, log } from "@/lib/observability/logger";
import { db } from "@/lib/db";
import { decryptSecret } from "./crypto";
import {
  SETTING_FIELDS,
  readEnvValue,
  type SettingField,
} from "./registry";

/**
 * Effective telephony configuration.
 *
 * Builds a process-env-shaped snapshot from:
 *   1. deployment environment variables (highest precedence), then
 *   2. stored database values for fields whose environment variable is unset.
 *
 * The stored values are cached briefly so hot paths stay cheap; the
 * environment is read live so a deployment change or test never reads a
 * stale environment. Saving settings invalidates the cache.
 */

const CACHE_TTL_MS = 10_000;

export type StoredSettingValues = Map<string, string | null>;

interface Snapshot {
  stored: StoredSettingValues;
  loadedAt: number;
}

let snapshot: Snapshot | null = null;
let loading: Promise<Snapshot> | null = null;

export function invalidateSettingsCache(): void {
  snapshot = null;
  loading = null;
}

async function readStoredValues(): Promise<StoredSettingValues> {
  const rows = await db.telephonySetting.findMany({
    select: { key: true, value: true, encryptedValue: true, isSecret: true },
  });

  const values: StoredSettingValues = new Map();
  for (const row of rows) {
    if (row.isSecret) {
      if (!row.encryptedValue) {
        values.set(row.key, null);
        continue;
      }
      try {
        values.set(row.key, decryptSecret(row.encryptedValue));
      } catch (error) {
        // Never log the value. A missing key must surface to operators.
        log("warn", "telephony_setting_decrypt_failed", {
          key: row.key,
          errorName: errorName(error),
        });
        values.set(row.key, null);
      }
      continue;
    }
    values.set(row.key, row.value ?? null);
  }
  return values;
}

/** Effective environment: current process env over non-empty stored values. */
function buildEnv(stored: StoredSettingValues): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };

  for (const field of SETTING_FIELDS) {
    if (!field.envName) continue;
    if (readEnvValue(process.env, field.envName) !== null) continue;
    const storedValue = stored.get(field.key);
    if (storedValue === null || storedValue === undefined) continue;
    env[field.envName] = storedValue;
  }

  return env;
}

async function getSnapshot(force = false): Promise<Snapshot> {
  if (force) invalidateSettingsCache();
  if (snapshot && Date.now() - snapshot.loadedAt < CACHE_TTL_MS) {
    return snapshot;
  }
  if (!loading) {
    loading = readStoredValues()
      .then((stored) => {
        const next = { stored, loadedAt: Date.now() };
        snapshot = next;
        return next;
      })
      .finally(() => {
        loading = null;
      });
  }
  return loading;
}

/** Effective environment for Exotel, calling and recording code. */
export async function getEffectiveEnv(force = false): Promise<NodeJS.ProcessEnv> {
  const current = await getSnapshot(force);
  return buildEnv(current.stored);
}

/** Decrypted stored values for the settings view. Server-side only. */
export async function getStoredSettingValues(
  force = false,
): Promise<StoredSettingValues> {
  const current = await getSnapshot(force);
  return current.stored;
}

/** Resolve one field with the documented precedence. */
export function resolveFieldValue(
  field: SettingField,
  stored: StoredSettingValues,
  env: NodeJS.ProcessEnv = process.env,
): { value: string | null; source: "ENV" | "DATABASE" | "DEFAULT" | "NONE" } {
  const envValue = readEnvValue(env, field.envName);
  if (envValue !== null) return { value: envValue, source: "ENV" };

  const storedValue = stored.get(field.key);
  if (storedValue !== null && storedValue !== undefined) {
    return { value: storedValue, source: "DATABASE" };
  }

  if (field.defaultValue !== null && field.defaultValue !== undefined) {
    return { value: String(field.defaultValue), source: "DEFAULT" };
  }
  return { value: null, source: "NONE" };
}
