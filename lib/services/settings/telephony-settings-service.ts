import type { TelephonySettingGroup } from "@/lib/generated/prisma/enums";

import { requirePermission, type Actor } from "@/lib/auth/authorization";
import { recordAudit } from "@/lib/auth/audit";
import { can } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { errorName, log } from "@/lib/observability/logger";
import { getRecordingConfigStatus } from "@/lib/recordings/config";
import {
  getEffectiveEnv,
  getStoredSettingValues,
  invalidateSettingsCache,
  resolveFieldValue,
  type StoredSettingValues,
} from "@/lib/settings/effective-env";
import {
  encryptSecret,
  isSettingsEncryptionConfigured,
} from "@/lib/settings/crypto";
import {
  GROUP_LABELS,
  SETTING_FIELDS,
  SETTING_FIELDS_BY_KEY,
  getSettingField,
  isEnvLocked,
  type SettingField,
} from "@/lib/settings/registry";
import { validateSettingChanges } from "@/lib/settings/validation";
import {
  isWithinCallingWindow,
  kolkataHour,
  getExotelConfigStatus,
} from "@/lib/telephony/exotel/config";
import { exotelHealthCheck } from "@/lib/telephony/exotel/client";
import { getRecordingStorage } from "@/lib/recordings/storage/storage-factory";
import {
  STORAGE_PROVIDER_LABELS,
  isValidStorageProvider,
} from "@/lib/recordings/storage/types";
import { getOrCreateExotelProvider } from "@/lib/services/telephony/telephony-service";

/**
 * Editable telephony configuration.
 *
 * - Secrets are encrypted with AES-256-GCM before storage and never leave
 *   the server. View models expose only whether a secret is saved.
 * - Environment values lock their field and always win over database values.
 * - Enabling calling or recording is a separate, confirmed action with
 *   server-side prerequisites. Saving credentials never claims a connection.
 */

export type SettingSource = "ENV" | "DATABASE" | "DEFAULT" | "NONE";
export type SettingDisplayValue = string | boolean | number | null;

export interface SettingFieldView {
  key: string;
  group: TelephonySettingGroup;
  label: string;
  description: string;
  type: SettingField["type"];
  secret: boolean;
  options?: readonly string[];
  /** Secrets always report null. Other fields report their effective value. */
  value: SettingDisplayValue;
  hasValue: boolean;
  envLocked: boolean;
  envName: string | null;
  editable: boolean;
  source: SettingSource;
}

export interface ActivationBlockerView {
  code: string;
  message: string;
}

export interface TelephonySettingsView {
  fields: SettingFieldView[];
  capabilities: {
    canEditCredentials: boolean;
    canEditOperations: boolean;
    canEditRecording: boolean;
  };
  exotel: {
    configured: boolean;
    missingVariables: string[];
    connectionStatus: string;
    lastHealthCheckAt: string | null;
    lastHealthCheckOk: boolean | null;
    lastHealthCheckNote: string | null;
    webhookUrlConfigured: boolean;
    webhookSecretConfigured: boolean;
  };
  calling: {
    manualEnabled: boolean;
    progressiveEnabled: boolean;
    callingWindowStartHour: number | null;
    callingWindowEndHour: number | null;
    timezone: string;
    withinCallingWindow: boolean;
    maxConcurrentCalls: number;
    requireAgentPresence: boolean;
    requireTelephonyReady: boolean;
    accountCallVerified: boolean;
    enableBlockers: ActivationBlockerView[];
  };
  recording: {
    enabled: boolean;
    ready: boolean;
    storageProvider: string | null;
    storageProviderLabel: string | null;
    storageConfigured: boolean;
    retentionDays: number;
    signedUrlTtlSeconds: number;
    maxFileBytes: number;
    storageVerifiedAt: string | null;
    storageLastTestAt: string | null;
    storageLastTestOk: boolean | null;
    storageLastTestMessage: string | null;
    encryptionConfigured: boolean;
    enableBlockers: ActivationBlockerView[];
  };
  health: IntegrationHealthView;
}

export interface IntegrationHealthView {
  exotel: {
    configured: boolean;
    missingVariables: string[];
    connectionStatus: string;
    lastHealthCheckAt: string | null;
    lastHealthCheckOk: boolean | null;
    lastHealthCheckNote: string | null;
    webhookUrlConfigured: boolean;
    webhookSecretConfigured: boolean;
    lastWebhookReceivedAt: string | null;
    webhookEvents24h: number;
    failedWebhooks24h: number;
  };
  recording: {
    enabled: boolean;
    ready: boolean;
    storageProvider: string | null;
    storageProviderLabel: string | null;
    storageConfigured: boolean;
    storageVerifiedAt: string | null;
    storageLastTestAt: string | null;
    storageLastTestOk: boolean | null;
    storageLastTestMessage: string | null;
    lastSuccessfulIngestionAt: string | null;
    lastFailedIngestionAt: string | null;
  };
  worker: {
    status: "UNKNOWN";
    note: string;
  };
}

const ACTIVATION_KEYS = new Set([
  "recordingEnabled",
  "manualCallingEnabled",
  "progressiveCallingEnabled",
]);

function boolValue(value: string | null): boolean {
  return value === "true";
}

function providerLabel(provider: string | null): string | null {
  if (!provider) return null;
  return isValidStorageProvider(provider)
    ? STORAGE_PROVIDER_LABELS[provider]
    : provider;
}

function optionalBoolValue(value: string | null): boolean | null {
  if (value === "true") return true;
  if (value === "false") return false;
  return null;
}

function intValue(value: string | null): number | null {
  if (value === null) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function effectiveString(
  field: SettingField,
  stored: StoredSettingValues,
  env: NodeJS.ProcessEnv,
): string | null {
  return resolveFieldValue(field, stored, env).value;
}

/** Candidate values after unsaved changes, for validation before writing. */
function mergedStored(
  stored: StoredSettingValues,
  changes: Record<string, string | null>,
): StoredSettingValues {
  const merged = new Map(stored);
  for (const [key, value] of Object.entries(changes)) merged.set(key, value);
  return merged;
}

function candidateValue(
  key: string,
  stored: StoredSettingValues,
  env: NodeJS.ProcessEnv,
): string | null {
  const field = getSettingField(key);
  return field ? effectiveString(field, stored, env) : null;
}

/* ------------------------------------------------------------------ */
/* Activation prerequisites                                            */
/* ------------------------------------------------------------------ */

export function computeRecordingBlockers(input: {
  exotelConfigured: boolean;
  exotelRecordingConfirmed: boolean;
  storageConfigured: boolean;
  storageVerifiedAt: string | null;
  complianceApproved: boolean;
  realTestVerified: boolean;
  encryptionConfigured: boolean;
}): ActivationBlockerView[] {
  const blockers: ActivationBlockerView[] = [];
  if (!input.encryptionConfigured) {
    blockers.push({
      code: "ENCRYPTION_KEY_MISSING",
      message: "SETTINGS_ENCRYPTION_KEY is not set, so secrets cannot be stored safely.",
    });
  }
  if (!input.exotelConfigured) {
    blockers.push({
      code: "EXOTEL_NOT_CONFIGURED",
      message: "Exotel account credentials are not fully configured.",
    });
  }
  if (!input.exotelRecordingConfirmed) {
    blockers.push({
      code: "EXOTEL_RECORDING_UNCONFIRMED",
      message: "Confirm that Exotel records calls on this account.",
    });
  }
  if (!input.storageConfigured) {
    blockers.push({
      code: "STORAGE_NOT_CONFIGURED",
      message: "Private recording storage is not fully configured.",
    });
  } else if (!input.storageVerifiedAt) {
    blockers.push({
      code: "STORAGE_NOT_VERIFIED",
      message: "Run a successful storage connection test.",
    });
  }
  if (!input.complianceApproved) {
    blockers.push({
      code: "COMPLIANCE_NOT_APPROVED",
      message: "Record the organizational compliance approval for recording.",
    });
  }
  if (!input.realTestVerified) {
    blockers.push({
      code: "REAL_TEST_NOT_VERIFIED",
      message: "Verify one real recorded call end to end. Mock tests do not count.",
    });
  }
  return blockers;
}

export function computeCallingBlockers(input: {
  manual: boolean;
  exotelConfigured: boolean;
  callerIdConfigured: boolean;
  agentFromConfigured: boolean;
  webhookConfigured: boolean;
  windowStartHour: number | null;
  windowEndHour: number | null;
  healthCheckOk: boolean;
}): ActivationBlockerView[] {
  const blockers: ActivationBlockerView[] = [];
  if (!input.exotelConfigured) {
    blockers.push({
      code: "EXOTEL_NOT_CONFIGURED",
      message: "Exotel account credentials are not fully configured.",
    });
  }
  if (!input.callerIdConfigured) {
    blockers.push({
      code: "CALLER_ID_MISSING",
      message: "A caller ID (ExoPhone) is required.",
    });
  }
  if (!input.agentFromConfigured) {
    blockers.push({
      code: "AGENT_FROM_MISSING",
      message: "An agent from number or SIP URI is required.",
    });
  }
  if (!input.webhookConfigured) {
    blockers.push({
      code: "WEBHOOK_MISSING",
      message: "A public HTTPS webhook URL is required.",
    });
  }
  if (input.windowStartHour === null || input.windowEndHour === null) {
    blockers.push({
      code: "CALLING_HOURS_MISSING",
      message: "Set both calling window hours. Missing hours block live calling.",
    });
  }
  if (!input.healthCheckOk) {
    blockers.push({
      code: "HEALTH_CHECK_REQUIRED",
      message: "Run a successful Exotel connection test first.",
    });
  }
  if (!input.manual) {
    blockers.push({
      code: "MANUAL_DISABLED",
      message: "Progressive calling needs manual calling enabled.",
    });
  }
  return blockers;
}

/* ------------------------------------------------------------------ */
/* View                                                                */
/* ------------------------------------------------------------------ */

function toDisplayValue(
  field: SettingField,
  raw: string | null,
): SettingDisplayValue {
  if (field.secret) return null;
  if (raw === null) return null;
  if (field.type === "boolean") return raw === "true";
  if (field.type === "int") return intValue(raw);
  return raw;
}

function fieldView(
  actor: Actor,
  stored: StoredSettingValues,
  field: SettingField,
): SettingFieldView {
  const resolved = resolveFieldValue(field, stored);
  const locked = isEnvLocked(field);
  const allowed = can(actor.role, field.editPermission);
  return {
    key: field.key,
    group: field.group,
    label: field.label,
    description: field.description,
    type: field.type,
    secret: field.secret,
    options: field.options,
    value: toDisplayValue(field, resolved.value),
    hasValue: resolved.value !== null && resolved.value !== "",
    envLocked: locked,
    envName: field.envName,
    editable: allowed && !locked && !field.fixed,
    source: resolved.source,
  };
}

async function loadEffectiveState(): Promise<{
  stored: StoredSettingValues;
  env: NodeJS.ProcessEnv;
  provider: Awaited<ReturnType<typeof getOrCreateExotelProvider>>;
}> {
  const [stored, env, provider] = await Promise.all([
    getStoredSettingValues(),
    getEffectiveEnv(),
    getOrCreateExotelProvider(),
  ]);
  return { stored, env, provider };
}

async function buildHealth(
  stored: StoredSettingValues,
  env: NodeJS.ProcessEnv,
  provider: Awaited<ReturnType<typeof getOrCreateExotelProvider>>,
): Promise<IntegrationHealthView> {
  const exotelConfig = getExotelConfigStatus(env);
  const recordingConfig = getRecordingConfigStatus(env);
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const [
    lastWebhook,
    webhookEvents24h,
    failedWebhooks24h,
    lastSuccess,
    lastFailure,
  ] = await Promise.all([
    db.telephonyWebhookEvent.findFirst({
      where: { providerId: provider.id },
      orderBy: { receivedAt: "desc" },
      select: { receivedAt: true },
    }),
    db.telephonyWebhookEvent.count({
      where: { providerId: provider.id, receivedAt: { gte: since } },
    }),
    db.telephonyWebhookEvent.count({
      where: {
        providerId: provider.id,
        receivedAt: { gte: since },
        status: "FAILED",
      },
    }),
    db.callRecording.findFirst({
      where: { status: "AVAILABLE" },
      orderBy: { availableAt: "desc" },
      select: { availableAt: true },
    }),
    db.callRecording.findFirst({
      where: { status: "FAILED" },
      orderBy: { updatedAt: "desc" },
      select: { updatedAt: true },
    }),
  ]);

  const storageVerifiedAt = effectiveString(
    SETTING_FIELDS_BY_KEY.get("storageVerifiedAt")!,
    stored,
    env,
  );
  const storageLastTestAt = effectiveString(
    SETTING_FIELDS_BY_KEY.get("storageLastTestAt")!,
    stored,
    env,
  );
  const storageLastTestOk = optionalBoolValue(
    effectiveString(SETTING_FIELDS_BY_KEY.get("storageLastTestOk")!, stored, env),
  );
  const storageLastTestMessage = effectiveString(
    SETTING_FIELDS_BY_KEY.get("storageLastTestMessage")!,
    stored,
    env,
  );

  return {
    exotel: {
      configured: exotelConfig.configured,
      missingVariables: exotelConfig.missing,
      connectionStatus: provider.connectionStatus,
      lastHealthCheckAt: provider.lastHealthCheckAt?.toISOString() ?? null,
      lastHealthCheckOk: provider.lastHealthCheckOk,
      lastHealthCheckNote: provider.lastHealthCheckNote,
      webhookUrlConfigured: exotelConfig.webhookUrlConfigured,
      webhookSecretConfigured: exotelConfig.webhookSecretConfigured,
      lastWebhookReceivedAt: lastWebhook?.receivedAt.toISOString() ?? null,
      webhookEvents24h,
      failedWebhooks24h,
    },
    recording: {
      enabled: recordingConfig.enabled,
      ready: recordingConfig.ready,
      storageProvider: recordingConfig.storageProvider,
      storageProviderLabel: providerLabel(recordingConfig.storageProvider),
      storageConfigured: recordingConfig.storageConfigured,
      storageVerifiedAt,
      storageLastTestAt,
      storageLastTestOk,
      storageLastTestMessage,
      lastSuccessfulIngestionAt:
        lastSuccess?.availableAt?.toISOString() ?? null,
      lastFailedIngestionAt: lastFailure?.updatedAt.toISOString() ?? null,
    },
    worker: {
      status: "UNKNOWN",
      note: "No worker heartbeat is stored. Check the worker process logs.",
    },
  };
}

export async function getTelephonySettingsView(
  actor: Actor,
): Promise<TelephonySettingsView> {
  requirePermission(actor, "telephony.view");
  const { stored, env, provider } = await loadEffectiveState();
  const exotelConfig = getExotelConfigStatus(env);
  const recordingConfig = getRecordingConfigStatus(env);

  const windowStart = intValue(
    candidateValue("callingWindowStartHour", stored, env),
  );
  const windowEnd = intValue(candidateValue("callingWindowEndHour", stored, env));
  const manual = boolValue(candidateValue("manualCallingEnabled", stored, env));
  const progressive = boolValue(
    candidateValue("progressiveCallingEnabled", stored, env),
  );

  const exotelConfigured = exotelConfig.configured;
  const callerIdConfigured = Boolean(
    candidateValue("callerId", stored, env),
  );
  const agentFromConfigured = Boolean(
    candidateValue("agentFromNumber", stored, env),
  );
  const webhookConfigured = Boolean(candidateValue("webhookUrl", stored, env));

  const callingBlockers = computeCallingBlockers({
    manual,
    exotelConfigured,
    callerIdConfigured,
    agentFromConfigured,
    webhookConfigured,
    windowStartHour: windowStart,
    windowEndHour: windowEnd,
    healthCheckOk: provider.lastHealthCheckOk === true,
  });
  if (!progressive) {
    callingBlockers.push({
      code: "PROGRESSIVE_DISABLED",
      message: "Progressive calling is currently off.",
    });
  }
  if (!exotelConfig.accountCallVerified) {
    callingBlockers.push({
      code: "ACCOUNT_NOT_VERIFIED",
      message:
        "A real Exotel call has not been confirmed on this account (EXOTEL_ACCOUNT_CALL_VERIFIED).",
    });
  }

  const recordingBlockers = computeRecordingBlockers({
    exotelConfigured,
    exotelRecordingConfirmed: boolValue(
      candidateValue("exotelRecordingConfirmed", stored, env),
    ),
    storageConfigured: recordingConfig.storageConfigured,
    storageVerifiedAt: candidateValue("storageVerifiedAt", stored, env),
    complianceApproved: boolValue(
      candidateValue("complianceApproved", stored, env),
    ),
    realTestVerified: boolValue(
      candidateValue("realTestVerified", stored, env),
    ),
    encryptionConfigured: isSettingsEncryptionConfigured(),
  });

  return {
    fields: SETTING_FIELDS.map((field) => fieldView(actor, stored, field)),
    capabilities: {
      canEditCredentials: can(actor.role, "telephony.credentials"),
      canEditOperations: can(actor.role, "telephony.manage"),
      canEditRecording: can(actor.role, "telephony.recording"),
    },
    exotel: {
      configured: exotelConfigured,
      missingVariables: exotelConfig.missing,
      connectionStatus: provider.connectionStatus,
      lastHealthCheckAt: provider.lastHealthCheckAt?.toISOString() ?? null,
      lastHealthCheckOk: provider.lastHealthCheckOk,
      lastHealthCheckNote: provider.lastHealthCheckNote,
      webhookUrlConfigured: exotelConfig.webhookUrlConfigured,
      webhookSecretConfigured: exotelConfig.webhookSecretConfigured,
    },
    calling: {
      manualEnabled: manual,
      progressiveEnabled: progressive,
      callingWindowStartHour: windowStart,
      callingWindowEndHour: windowEnd,
      timezone: "Asia/Kolkata",
      withinCallingWindow: isWithinCallingWindow(
        windowStart,
        windowEnd,
        kolkataHour(),
      ),
      maxConcurrentCalls:
        intValue(candidateValue("maxConcurrentCalls", stored, env)) ?? 20,
      requireAgentPresence: boolValue(
        candidateValue("requireAgentPresence", stored, env),
      ),
      requireTelephonyReady: boolValue(
        candidateValue("requireTelephonyReady", stored, env),
      ),
      accountCallVerified: exotelConfig.accountCallVerified,
      enableBlockers: callingBlockers,
    },
    recording: {
      enabled: recordingConfig.enabled,
      ready: recordingConfig.ready,
      storageProvider: recordingConfig.storageProvider,
      storageProviderLabel: providerLabel(recordingConfig.storageProvider),
      storageConfigured: recordingConfig.storageConfigured,
      retentionDays: recordingConfig.retentionDays,
      signedUrlTtlSeconds: recordingConfig.signedUrlTtlSeconds,
      maxFileBytes: recordingConfig.maxFileBytes,
      storageVerifiedAt: candidateValue("storageVerifiedAt", stored, env),
      storageLastTestAt: candidateValue("storageLastTestAt", stored, env),
      storageLastTestOk: optionalBoolValue(
        candidateValue("storageLastTestOk", stored, env),
      ),
      storageLastTestMessage: candidateValue(
        "storageLastTestMessage",
        stored,
        env,
      ),
      encryptionConfigured: isSettingsEncryptionConfigured(),
      enableBlockers: recordingBlockers,
    },
    health: await buildHealth(stored, env, provider),
  };
}

export async function getIntegrationHealth(
  actor: Actor,
): Promise<IntegrationHealthView> {
  requirePermission(actor, "telephony.view");
  const { stored, env, provider } = await loadEffectiveState();
  return buildHealth(stored, env, provider);
}

/* ------------------------------------------------------------------ */
/* Updates                                                             */
/* ------------------------------------------------------------------ */

function assertFieldEditable(field: SettingField, actor: Actor): void {
  requirePermission(actor, field.editPermission);
  if (field.fixed) {
    throw new AppError("INVALID", `${field.label} is read-only.`);
  }
  if (isEnvLocked(field)) {
    throw new AppError(
      "INVALID",
      `${field.label} is managed by ${field.envName} and is read-only here.`,
    );
  }
}

export async function updateTelephonySettings(
  actor: Actor,
  rawBody: unknown,
  ipAddress?: string | null,
): Promise<{ updatedFields: string[] }> {
  requirePermission(actor, "telephony.view");

  const validated = validateSettingChanges(rawBody);
  if (!validated.ok || !validated.changes) {
    throw new AppError("INVALID", validated.message ?? "Invalid configuration.");
  }
  const changes = validated.changes;

  for (const key of Object.keys(changes)) {
    if (ACTIVATION_KEYS.has(key)) {
      throw new AppError(
        "INVALID",
        "Calling and recording activation use a separate confirmed action.",
      );
    }
  }

  const env = await getEffectiveEnv();
  const stored = await getStoredSettingValues();
  const provider = await getOrCreateExotelProvider();

  for (const key of Object.keys(changes)) {
    const field = getSettingField(key);
    if (!field) throw new AppError("INVALID", "Unknown setting.");
    assertFieldEditable(field, actor);
  }

  const secretChanges = Object.keys(changes).filter(
    (key) => getSettingField(key)?.secret,
  );
  if (secretChanges.length > 0 && !isSettingsEncryptionConfigured()) {
    throw new AppError(
      "INVALID",
      "SETTINGS_ENCRYPTION_KEY is not set. Add a 32-byte base64 key before saving credentials.",
    );
  }

  const merged = mergedStored(stored, changes);
  const start = intValue(candidateValue("callingWindowStartHour", merged, env));
  const end = intValue(candidateValue("callingWindowEndHour", merged, env));
  if ((start === null) !== (end === null)) {
    throw new AppError(
      "INVALID",
      "Set both calling window hours or clear both. One missing hour is not valid.",
    );
  }
  if (start !== null && end !== null && start === end) {
    throw new AppError(
      "INVALID",
      "Calling window start and end must differ.",
    );
  }

  const touchesExotel = SETTING_FIELDS.some(
    (field) => field.group === "EXOTEL" && field.key in changes,
  );
  const touchesStorage = SETTING_FIELDS.some(
    (field) => field.group === "STORAGE" && field.key in changes,
  );

  // Storage verification and the real-recording attestation belong to the
  // exact provider, bucket and keys that were tested. Any storage change
  // (including the provider) voids the verification and the test result.
  if (touchesStorage) {
    changes.storageVerifiedAt = null;
    changes.realTestVerified = "false";
    changes.storageLastTestAt = null;
    changes.storageLastTestOk = null;
    changes.storageLastTestMessage = null;
  }

  const records = Object.entries(changes).map(([key, value]) => {
    const field = getSettingField(key)!;
    const encryptedValue =
      field.secret && value !== null ? encryptSecret(value) : null;
    const plainValue = field.secret ? null : value;
    return db.telephonySetting.upsert({
      where: { group_key: { group: field.group, key } },
      update: {
        value: plainValue,
        encryptedValue,
        isSecret: field.secret,
        updatedById: actor.id,
      },
      create: {
        group: field.group,
        key,
        value: plainValue,
        encryptedValue,
        isSecret: field.secret,
        updatedById: actor.id,
      },
    });
  });

  await db.$transaction(records);

  if (touchesExotel) {
    await db.telephonyProvider.update({
      where: { id: provider.id },
      data: {
        connectionStatus: "CONNECTING",
        lastHealthCheckOk: null,
        lastHealthCheckNote: "Credentials changed. Run a connection test again.",
      },
    });
  }

  invalidateSettingsCache();

  const groups = [
    ...new Set(
      Object.keys(changes)
        .map((key) => getSettingField(key)?.group)
        .filter((group): group is TelephonySettingGroup => Boolean(group)),
    ),
  ];

  await recordAudit({
    actorId: actor.id,
    action: "TELEPHONY_SETTINGS_UPDATED",
    entityType: "telephony_settings",
    entityId: provider.id,
    metadata: {
      groups: groups.sort().join(","),
      fields: Object.keys(changes).sort().join(","),
      secretFieldsChanged: Object.keys(changes).filter(
        (key) => getSettingField(key)?.secret,
      ).length,
    },
    ipAddress: ipAddress ?? null,
  });

  return { updatedFields: Object.keys(changes).sort() };
}

/* ------------------------------------------------------------------ */
/* Activation                                                          */
/* ------------------------------------------------------------------ */

const RECORDING_CONFIRMATION = "ENABLE RECORDING";
const MANUAL_CONFIRMATION = "ENABLE MANUAL CALLING";
const PROGRESSIVE_CONFIRMATION = "ENABLE PROGRESSIVE CALLING";

async function setBooleanSetting(
  actor: Actor,
  key: string,
  value: boolean,
  ipAddress?: string | null,
): Promise<void> {
  const field = getSettingField(key);
  if (!field) throw new AppError("INVALID", "Unknown setting.");
  assertFieldEditable(field, actor);
  await db.telephonySetting.upsert({
    where: { group_key: { group: field.group, key: field.key } },
    update: { value: value ? "true" : "false", updatedById: actor.id },
    create: {
      group: field.group,
      key: field.key,
      value: value ? "true" : "false",
      isSecret: false,
      updatedById: actor.id,
    },
  });
  invalidateSettingsCache();
  await recordAudit({
    actorId: actor.id,
    action:
      key === "recordingEnabled"
        ? "RECORDING_ACTIVATION_CHANGED"
        : "CALLING_ACTIVATION_CHANGED",
    entityType: "telephony_settings",
    entityId: key,
    metadata: { enabled: value },
    ipAddress: ipAddress ?? null,
  });
}

export async function setRecordingActivation(
  actor: Actor,
  input: { enabled: boolean; confirmation?: string | null },
  ipAddress?: string | null,
): Promise<{ enabled: boolean; blockers: ActivationBlockerView[] }> {
  requirePermission(actor, "telephony.recording");
  const field = getSettingField("recordingEnabled")!;
  assertFieldEditable(field, actor);

  if (!input.enabled) {
    await setBooleanSetting(actor, "recordingEnabled", false, ipAddress);
    return { enabled: false, blockers: [] };
  }

  if ((input.confirmation ?? "").trim() !== RECORDING_CONFIRMATION) {
    throw new AppError(
      "INVALID",
      `Type ${RECORDING_CONFIRMATION} to confirm recording activation.`,
    );
  }

  const { stored, env } = await loadEffectiveState();
  const recordingConfig = getRecordingConfigStatus(env);
  const exotelConfig = getExotelConfigStatus(env);
  const blockers = computeRecordingBlockers({
    exotelConfigured: exotelConfig.configured,
    exotelRecordingConfirmed: boolValue(
      candidateValue("exotelRecordingConfirmed", stored, env),
    ),
    storageConfigured: recordingConfig.storageConfigured,
    storageVerifiedAt: candidateValue("storageVerifiedAt", stored, env),
    complianceApproved: boolValue(
      candidateValue("complianceApproved", stored, env),
    ),
    realTestVerified: boolValue(
      candidateValue("realTestVerified", stored, env),
    ),
    encryptionConfigured: isSettingsEncryptionConfigured(),
  });

  if (blockers.length > 0) {
    await recordAudit({
      actorId: actor.id,
      action: "RECORDING_ACTIVATION_CHANGED",
      entityType: "telephony_settings",
      entityId: "recordingEnabled",
      metadata: {
        enabled: false,
        blocked: true,
        reasons: blockers.map((blocker) => blocker.code).join(","),
      },
      ipAddress: ipAddress ?? null,
    });
    throw new AppError(
      "INVALID",
      `Recording cannot be enabled yet. ${blockers.map((blocker) => blocker.message).join(" ")}`,
    );
  }

  await setBooleanSetting(actor, "recordingEnabled", true, ipAddress);
  return { enabled: true, blockers: [] };
}

export async function setCallingActivation(
  actor: Actor,
  input: {
    mode: "MANUAL" | "PROGRESSIVE";
    enabled: boolean;
    confirmation?: string | null;
  },
  ipAddress?: string | null,
): Promise<{ enabled: boolean; blockers: ActivationBlockerView[] }> {
  requirePermission(actor, "telephony.manage");
  const progressive = input.mode === "PROGRESSIVE";
  const key = progressive
    ? "progressiveCallingEnabled"
    : "manualCallingEnabled";
  const field = getSettingField(key)!;
  assertFieldEditable(field, actor);

  if (!input.enabled) {
    await setBooleanSetting(actor, key, false, ipAddress);
    return { enabled: false, blockers: [] };
  }

  const expected = progressive ? PROGRESSIVE_CONFIRMATION : MANUAL_CONFIRMATION;
  if ((input.confirmation ?? "").trim() !== expected) {
    throw new AppError("INVALID", `Type ${expected} to confirm activation.`);
  }

  const { stored, env, provider } = await loadEffectiveState();
  const exotelConfig = getExotelConfigStatus(env);
  const manualEnabled = boolValue(
    candidateValue("manualCallingEnabled", stored, env),
  );

  const blockers = computeCallingBlockers({
    manual: progressive ? manualEnabled : true,
    exotelConfigured: exotelConfig.configured,
    callerIdConfigured: Boolean(candidateValue("callerId", stored, env)),
    agentFromConfigured: Boolean(
      candidateValue("agentFromNumber", stored, env),
    ),
    webhookConfigured: Boolean(candidateValue("webhookUrl", stored, env)),
    windowStartHour: intValue(
      candidateValue("callingWindowStartHour", stored, env),
    ),
    windowEndHour: intValue(candidateValue("callingWindowEndHour", stored, env)),
    healthCheckOk: provider.lastHealthCheckOk === true,
  });
  if (progressive && !exotelConfig.accountCallVerified) {
    blockers.push({
      code: "ACCOUNT_NOT_VERIFIED",
      message:
        "Confirm a real Exotel call on this account before enabling progressive calling.",
    });
  }

  if (blockers.length > 0) {
    await recordAudit({
      actorId: actor.id,
      action: "CALLING_ACTIVATION_CHANGED",
      entityType: "telephony_settings",
      entityId: key,
      metadata: {
        enabled: false,
        mode: input.mode,
        blocked: true,
        reasons: blockers.map((blocker) => blocker.code).join(","),
      },
      ipAddress: ipAddress ?? null,
    });
    throw new AppError(
      "INVALID",
      `Calling cannot be enabled yet. ${blockers.map((blocker) => blocker.message).join(" ")}`,
    );
  }

  await setBooleanSetting(actor, key, true, ipAddress);
  return { enabled: true, blockers: [] };
}

/* ------------------------------------------------------------------ */
/* Connection tests                                                    */
/* ------------------------------------------------------------------ */

export interface ConnectionTestResult {
  ok: boolean;
  message: string;
  checkedAt: string;
  provider?: string;
  bucketAccessible?: boolean;
  upload?: boolean;
  head?: boolean;
  delete?: boolean;
  signedUrl?: boolean;
  failureReason?: string | null;
}

export async function testExotelConnection(
  actor: Actor,
  ipAddress?: string | null,
): Promise<ConnectionTestResult> {
  requirePermission(actor, "telephony.manage");
  const env = await getEffectiveEnv();
  const provider = await getOrCreateExotelProvider();
  const configured = getExotelConfigStatus(env).configured;

  const result = configured
    ? await exotelHealthCheck()
    : {
        ok: false,
        message: "Exotel credentials are not configured on this server.",
      };
  const checkedAt = new Date();

  await db.telephonyProvider.update({
    where: { id: provider.id },
    data: {
      connectionStatus: result.ok ? "DISCONNECTED" : configured ? "ERROR" : "NOT_CONFIGURED",
      isEnabled: result.ok,
      lastHealthCheckAt: checkedAt,
      lastHealthCheckOk: result.ok,
      lastHealthCheckNote: result.message.slice(0, 300),
    },
  });

  await recordAudit({
    actorId: actor.id,
    action: "TELEPHONY_CONNECTION_TESTED",
    entityType: "telephony_provider",
    entityId: provider.id,
    metadata: { provider: "EXOTEL", ok: result.ok },
    ipAddress: ipAddress ?? null,
  });

  return {
    ok: result.ok,
    message: result.ok
      ? "Exotel accepted the credentials."
      : result.message,
    checkedAt: checkedAt.toISOString(),
  };
}

async function persistStorageTestState(input: {
  checkedAt: Date;
  ok: boolean;
  message: string;
}): Promise<void> {
  const updates: Array<{ key: string; value: string }> = [
    { key: "storageLastTestAt", value: input.checkedAt.toISOString() },
    { key: "storageLastTestOk", value: input.ok ? "true" : "false" },
    { key: "storageLastTestMessage", value: input.message.slice(0, 300) },
  ];
  if (input.ok) {
    updates.push({
      key: "storageVerifiedAt",
      value: input.checkedAt.toISOString(),
    });
  }

  const field = getSettingField("storageVerifiedAt")!;
  await db.$transaction(
    updates.map((item) =>
      db.telephonySetting.upsert({
        where: { group_key: { group: field.group, key: item.key } },
        update: { value: item.value, isSecret: false },
        create: {
          group: field.group,
          key: item.key,
          value: item.value,
          isSecret: false,
        },
      }),
    ),
  );
  invalidateSettingsCache();
}

export async function testStorageConnection(
  actor: Actor,
  ipAddress?: string | null,
): Promise<ConnectionTestResult> {
  requirePermission(actor, "telephony.recording");
  const env = await getEffectiveEnv();
  const status = getRecordingConfigStatus(env);
  const checkedAt = new Date();
  const selectedProvider = status.storageProvider;

  const storage = status.storageConfigured ? getRecordingStorage(env) : null;
  if (!status.storageConfigured || !storage) {
    const message =
      "Recording storage is not fully configured. Save the provider, bucket, region, endpoint and keys first.";
    await persistStorageTestState({ checkedAt, ok: false, message });
    await recordAudit({
      actorId: actor.id,
      action: "TELEPHONY_CONNECTION_TESTED",
      entityType: "recording_storage",
      entityId: null,
      metadata: {
        provider: selectedProvider ?? "none",
        ok: false,
        reason: "NOT_CONFIGURED",
      },
      ipAddress: ipAddress ?? null,
    });
    return {
      ok: false,
      message,
      checkedAt: checkedAt.toISOString(),
      provider: selectedProvider ?? undefined,
      bucketAccessible: false,
      upload: false,
      head: false,
      delete: false,
      signedUrl: false,
      failureReason: "NOT_CONFIGURED",
    };
  }

  let probe;
  try {
    probe = await storage.testConnection();
  } catch (error) {
    log("warn", "recording_storage_test_failed", {
      errorName: errorName(error),
    });
    probe = {
      provider: storage.provider,
      connection: false,
      bucketAccessible: false,
      upload: false,
      head: false,
      signedUrl: false,
      delete: false,
      failureReason: "The storage connection test failed.",
    };
  }

  const ok = probe.connection;
  const label = STORAGE_PROVIDER_LABELS[probe.provider];
  const message = ok
    ? `${label} accepted a write, HEAD, signed URL and delete probe.`
    : (probe.failureReason ?? "The storage connection test failed.");

  await persistStorageTestState({ checkedAt, ok, message });

  await recordAudit({
    actorId: actor.id,
    action: "TELEPHONY_CONNECTION_TESTED",
    entityType: "recording_storage",
    entityId: null,
    metadata: {
      provider: probe.provider,
      ok,
      bucketAccessible: probe.bucketAccessible,
      upload: probe.upload,
      head: probe.head,
      signedUrl: probe.signedUrl,
      delete: probe.delete,
    },
    ipAddress: ipAddress ?? null,
  });

  return {
    ok,
    message,
    checkedAt: checkedAt.toISOString(),
    provider: probe.provider,
    bucketAccessible: probe.bucketAccessible,
    upload: probe.upload,
    head: probe.head,
    delete: probe.delete,
    signedUrl: probe.signedUrl,
    failureReason: probe.failureReason,
  };
}

/* Re-exported for the UI copy. */
export const RECORDING_ACTIVATION_PHRASE = RECORDING_CONFIRMATION;
export const CALLING_ACTIVATION_PHRASES = {
  MANUAL: MANUAL_CONFIRMATION,
  PROGRESSIVE: PROGRESSIVE_CONFIRMATION,
} as const;

export const TELEPHONY_GROUP_LABELS = GROUP_LABELS;
