import type { Permission } from "@/lib/auth/permissions";
import type { TelephonySettingGroup } from "@/lib/generated/prisma/enums";

/**
 * Registry of editable telephony settings.
 *
 * Precedence rule (documented in docs/TELEPHONY_SETTINGS.md and the UI):
 * - If the mapped environment variable is set and not empty, the environment
 *   value wins and the field is read-only in the UI.
 * - Otherwise the database value is used.
 * - If neither is set, the field default applies.
 *
 * Safety flags (manual calling, progressive calling, recording) follow the
 * same rule, so a deployment can lock them with environment variables. The
 * database can never silently override a locked deployment flag.
 */

export type SettingType = "string" | "boolean" | "int" | "enum";

export interface SettingField {
  key: string;
  group: TelephonySettingGroup;
  label: string;
  description: string;
  type: SettingType;
  /** Environment variable that locks and seeds this field. */
  envName: string | null;
  /** Secret values are encrypted at rest and never returned by any API. */
  secret: boolean;
  /** Extra allowed values for enum fields. */
  options?: readonly string[];
  /** Default when neither environment nor database supplies a value. */
  defaultValue?: string | boolean | number | null;
  min?: number;
  max?: number;
  /** Field cannot be changed through the UI/API even when env is unset. */
  fixed?: boolean;
  editPermission: Permission;
}

export const CALLING_TIMEZONE = "Asia/Kolkata";

const CREDENTIALS: Permission = "telephony.credentials";
const RECORDING_MANAGE: Permission = "telephony.recording";
const OPERATIONS: Permission = "telephony.manage";

export const SETTING_FIELDS: readonly SettingField[] = [
  {
    key: "accountSid",
    group: "EXOTEL",
    label: "Account SID",
    description: "Exotel Account SID from Settings → API Settings.",
    type: "string",
    envName: "EXOTEL_ACCOUNT_SID",
    secret: false,
    editPermission: CREDENTIALS,
  },
  {
    key: "apiKey",
    group: "EXOTEL",
    label: "API key",
    description: "Exotel API key. Stored encrypted.",
    type: "string",
    envName: "EXOTEL_API_KEY",
    secret: true,
    editPermission: CREDENTIALS,
  },
  {
    key: "apiToken",
    group: "EXOTEL",
    label: "API token",
    description: "Exotel API token. Stored encrypted.",
    type: "string",
    envName: "EXOTEL_API_TOKEN",
    secret: true,
    editPermission: CREDENTIALS,
  },
  {
    key: "subdomain",
    group: "EXOTEL",
    label: "API subdomain",
    description: "Regional Exotel API host.",
    type: "enum",
    envName: "EXOTEL_SUBDOMAIN",
    secret: false,
    options: ["api.exotel.com", "api.in.exotel.com"],
    defaultValue: "api.exotel.com",
    editPermission: CREDENTIALS,
  },
  {
    key: "callerId",
    group: "EXOTEL",
    label: "Caller ID (ExoPhone)",
    description: "Owned ExoPhone number shown to the customer, E.164.",
    type: "string",
    envName: "EXOTEL_CALLER_ID",
    secret: false,
    editPermission: CREDENTIALS,
  },
  {
    key: "agentFromNumber",
    group: "EXOTEL",
    label: "Agent from number",
    description: "Agent phone (E.164) or provisioned SIP URI dialed first.",
    type: "string",
    envName: "EXOTEL_AGENT_FROM_NUMBER",
    secret: false,
    editPermission: CREDENTIALS,
  },
  {
    key: "webhookUrl",
    group: "EXOTEL",
    label: "Webhook URL",
    description: "Public HTTPS base URL. Status callbacks go to this base.",
    type: "string",
    envName: "EXOTEL_WEBHOOK_URL",
    secret: false,
    editPermission: CREDENTIALS,
  },
  {
    key: "webhookSecret",
    group: "EXOTEL",
    label: "Webhook secret",
    description: "Optional shared secret checked on callback requests.",
    type: "string",
    envName: "EXOTEL_WEBHOOK_SECRET",
    secret: true,
    editPermission: CREDENTIALS,
  },
  {
    key: "manualCallingEnabled",
    group: "CALLING",
    label: "Manual calling",
    description: "Allows agents to place click-to-call calls.",
    type: "boolean",
    envName: "EXOTEL_MANUAL_CALLING_ENABLED",
    secret: false,
    defaultValue: false,
    editPermission: OPERATIONS,
  },
  {
    key: "progressiveCallingEnabled",
    group: "CALLING",
    label: "Progressive calling",
    description: "Allows automatic progressive calling after every gate passes.",
    type: "boolean",
    envName: "EXOTEL_PROGRESSIVE_CALLING_ENABLED",
    secret: false,
    defaultValue: false,
    editPermission: OPERATIONS,
  },
  {
    key: "callingWindowStartHour",
    group: "CALLING",
    label: "Calling window start",
    description: "Start hour in Asia/Kolkata (0-23). Leaving both hours empty blocks live calling.",
    type: "int",
    envName: "EXOTEL_CALLING_WINDOW_START_HOUR",
    secret: false,
    min: 0,
    max: 23,
    defaultValue: null,
    editPermission: OPERATIONS,
  },
  {
    key: "callingWindowEndHour",
    group: "CALLING",
    label: "Calling window end",
    description: "End hour in Asia/Kolkata (0-23), exclusive.",
    type: "int",
    envName: "EXOTEL_CALLING_WINDOW_END_HOUR",
    secret: false,
    min: 0,
    max: 23,
    defaultValue: null,
    editPermission: OPERATIONS,
  },
  {
    key: "maxConcurrentCalls",
    group: "CALLING",
    label: "Maximum concurrent calls",
    description: "Workspace-wide cap on active outbound calls.",
    type: "int",
    envName: "TELEPHONY_MAX_CONCURRENT_CALLS",
    secret: false,
    min: 1,
    max: 50,
    defaultValue: 20,
    editPermission: OPERATIONS,
  },
  {
    key: "requireAgentPresence",
    group: "CALLING",
    label: "Agent calling requirement",
    description: "Agent presence must be Available before a call starts.",
    type: "boolean",
    envName: "TELEPHONY_REQUIRE_AGENT_PRESENCE",
    secret: false,
    defaultValue: true,
    editPermission: OPERATIONS,
  },
  {
    key: "requireTelephonyReady",
    group: "CALLING",
    label: "Require telephony readiness",
    description: "Agent telephony session must be connected before a call starts.",
    type: "boolean",
    envName: "TELEPHONY_REQUIRE_TELEPHONY_READY",
    secret: false,
    defaultValue: false,
    editPermission: OPERATIONS,
  },
  {
    key: "recordingEnabled",
    group: "RECORDING",
    label: "Call recording",
    description:
      "Requests recording on new calls. Blocked until every activation prerequisite passes.",
    type: "boolean",
    envName: "EXOTEL_RECORDING_ENABLED",
    secret: false,
    defaultValue: false,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "retentionDays",
    group: "RECORDING",
    label: "Retention days",
    description:
      "Storage retention. 90 is only a default, not an approved legal policy.",
    type: "int",
    envName: "RECORDING_RETENTION_DAYS",
    secret: false,
    min: 1,
    max: 3650,
    defaultValue: 90,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "signedUrlTtlSeconds",
    group: "RECORDING",
    label: "Signed URL lifetime (seconds)",
    description: "Playback and download link lifetime.",
    type: "int",
    envName: "RECORDING_SIGNED_URL_TTL_SECONDS",
    secret: false,
    min: 30,
    max: 3600,
    defaultValue: 300,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "maxFileBytes",
    group: "RECORDING",
    label: "Maximum recording size (bytes)",
    description: "Larger downloads are rejected. 50 MB is the default.",
    type: "int",
    envName: "RECORDING_MAX_FILE_BYTES",
    secret: false,
    min: 1024,
    max: 500 * 1024 * 1024,
    defaultValue: 50 * 1024 * 1024,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "exotelRecordingConfirmed",
    group: "RECORDING",
    label: "Exotel recording confirmed",
    description: "An administrator confirmed that Exotel records calls on this account.",
    type: "boolean",
    envName: null,
    secret: false,
    defaultValue: false,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "complianceApproved",
    group: "RECORDING",
    label: "Compliance approval recorded",
    description:
      "The organization approved recording for its jurisdiction and consent process.",
    type: "boolean",
    envName: null,
    secret: false,
    defaultValue: false,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "realTestVerified",
    group: "RECORDING",
    label: "Real test recording verified",
    description:
      "An authorized person verified one real recorded call end to end. Mock tests do not count.",
    type: "boolean",
    envName: null,
    secret: false,
    defaultValue: false,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "storageVerifiedAt",
    group: "RECORDING",
    label: "Storage verified at",
    description: "Set automatically after a successful storage connection test.",
    type: "string",
    envName: null,
    secret: false,
    fixed: true,
    defaultValue: null,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "storageLastTestAt",
    group: "RECORDING",
    label: "Last storage test at",
    description: "Set automatically after each storage connection test.",
    type: "string",
    envName: null,
    secret: false,
    fixed: true,
    defaultValue: null,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "storageLastTestOk",
    group: "RECORDING",
    label: "Last storage test result",
    description: "Set automatically after each storage connection test.",
    type: "string",
    envName: null,
    secret: false,
    fixed: true,
    defaultValue: null,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "storageLastTestMessage",
    group: "RECORDING",
    label: "Last storage test reason",
    description: "Safe failure or success reason from the last storage test.",
    type: "string",
    envName: null,
    secret: false,
    fixed: true,
    defaultValue: null,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "storageProvider",
    group: "STORAGE",
    label: "Storage provider",
    description:
      "Private storage provider for new recordings. Existing recordings stay on their stored provider. Leave empty to report NOT_CONFIGURED.",
    type: "enum",
    envName: "RECORDING_STORAGE_PROVIDER",
    secret: false,
    options: ["", "s3", "r2", "backblaze", "wasabi"],
    defaultValue: "",
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "s3Bucket",
    group: "STORAGE",
    label: "S3 bucket",
    description: "Private bucket name. The bucket must not allow public access.",
    type: "string",
    envName: "RECORDING_S3_BUCKET",
    secret: false,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "s3Region",
    group: "STORAGE",
    label: "S3 region",
    description: "Bucket region, for example ap-south-1.",
    type: "string",
    envName: "RECORDING_S3_REGION",
    secret: false,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "s3AccessKeyId",
    group: "STORAGE",
    label: "S3 access key ID",
    description: "Access key for the recording bucket. Stored encrypted.",
    type: "string",
    envName: "RECORDING_S3_ACCESS_KEY_ID",
    secret: true,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "s3SecretAccessKey",
    group: "STORAGE",
    label: "S3 secret access key",
    description: "Secret key for the recording bucket. Stored encrypted.",
    type: "string",
    envName: "RECORDING_S3_SECRET_ACCESS_KEY",
    secret: true,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "s3Endpoint",
    group: "STORAGE",
    label: "S3 endpoint",
    description: "Optional S3-compatible endpoint. Empty uses AWS.",
    type: "string",
    envName: "RECORDING_S3_ENDPOINT",
    secret: false,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "s3ForcePathStyle",
    group: "STORAGE",
    label: "Force path style",
    description: "Use path-style URLs for MinIO and similar providers.",
    type: "boolean",
    envName: "RECORDING_S3_FORCE_PATH_STYLE",
    secret: false,
    defaultValue: false,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "r2AccountId",
    group: "STORAGE",
    label: "R2 account ID",
    description: "Cloudflare account ID. Used to build the default R2 endpoint.",
    type: "string",
    envName: "RECORDING_R2_ACCOUNT_ID",
    secret: false,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "r2Bucket",
    group: "STORAGE",
    label: "R2 bucket",
    description: "Private R2 bucket name. The bucket must not allow public access.",
    type: "string",
    envName: "RECORDING_R2_BUCKET",
    secret: false,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "r2AccessKeyId",
    group: "STORAGE",
    label: "R2 access key ID",
    description: "R2 API token access key ID. Stored encrypted.",
    type: "string",
    envName: "RECORDING_R2_ACCESS_KEY_ID",
    secret: true,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "r2SecretAccessKey",
    group: "STORAGE",
    label: "R2 secret access key",
    description: "R2 API token secret key. Stored encrypted.",
    type: "string",
    envName: "RECORDING_R2_SECRET_ACCESS_KEY",
    secret: true,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "r2Endpoint",
    group: "STORAGE",
    label: "R2 endpoint",
    description: "Optional custom R2 endpoint (HTTPS). Empty uses the account endpoint.",
    type: "string",
    envName: "RECORDING_R2_ENDPOINT",
    secret: false,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "b2Region",
    group: "STORAGE",
    label: "B2 region",
    description: "Backblaze B2 region, for example us-west-004.",
    type: "string",
    envName: "RECORDING_B2_REGION",
    secret: false,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "b2Bucket",
    group: "STORAGE",
    label: "B2 bucket",
    description: "Private Backblaze B2 bucket name. The bucket must remain private.",
    type: "string",
    envName: "RECORDING_B2_BUCKET",
    secret: false,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "b2KeyId",
    group: "STORAGE",
    label: "B2 application key ID",
    description: "Application Key ID for the B2 S3-compatible API. Stored encrypted.",
    type: "string",
    envName: "RECORDING_B2_KEY_ID",
    secret: true,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "b2ApplicationKey",
    group: "STORAGE",
    label: "B2 application key",
    description: "Application Key for the B2 S3-compatible API. Stored encrypted.",
    type: "string",
    envName: "RECORDING_B2_APPLICATION_KEY",
    secret: true,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "b2Endpoint",
    group: "STORAGE",
    label: "B2 S3 endpoint",
    description: "Optional custom B2 S3-compatible endpoint (HTTPS). Empty uses the regional endpoint.",
    type: "string",
    envName: "RECORDING_B2_ENDPOINT",
    secret: false,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "wasabiRegion",
    group: "STORAGE",
    label: "Wasabi region",
    description: "Wasabi region, for example ap-southeast-1 or us-east-1.",
    type: "string",
    envName: "RECORDING_WASABI_REGION",
    secret: false,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "wasabiBucket",
    group: "STORAGE",
    label: "Wasabi bucket",
    description: "Private Wasabi bucket name. The bucket must not allow public access.",
    type: "string",
    envName: "RECORDING_WASABI_BUCKET",
    secret: false,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "wasabiAccessKeyId",
    group: "STORAGE",
    label: "Wasabi access key ID",
    description: "Wasabi access key ID. Stored encrypted.",
    type: "string",
    envName: "RECORDING_WASABI_ACCESS_KEY_ID",
    secret: true,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "wasabiSecretAccessKey",
    group: "STORAGE",
    label: "Wasabi secret access key",
    description: "Wasabi secret access key. Stored encrypted.",
    type: "string",
    envName: "RECORDING_WASABI_SECRET_ACCESS_KEY",
    secret: true,
    editPermission: RECORDING_MANAGE,
  },
  {
    key: "wasabiEndpoint",
    group: "STORAGE",
    label: "Wasabi endpoint",
    description: "Optional custom Wasabi endpoint (HTTPS). Empty uses the regional endpoint.",
    type: "string",
    envName: "RECORDING_WASABI_ENDPOINT",
    secret: false,
    editPermission: RECORDING_MANAGE,
  },
] as const;

export const SETTING_FIELDS_BY_KEY: ReadonlyMap<string, SettingField> = new Map(
  SETTING_FIELDS.map((field) => [field.key, field]),
);

export const GROUP_EDIT_PERMISSION: Record<TelephonySettingGroup, Permission> = {
  EXOTEL: CREDENTIALS,
  CALLING: OPERATIONS,
  RECORDING: RECORDING_MANAGE,
  STORAGE: RECORDING_MANAGE,
};

export const GROUP_LABELS: Record<TelephonySettingGroup, string> = {
  EXOTEL: "Exotel account",
  CALLING: "Calling",
  RECORDING: "Recording",
  STORAGE: "Recording storage",
};

export function getSettingField(key: string): SettingField | null {
  return SETTING_FIELDS_BY_KEY.get(key) ?? null;
}

/** Environment value, or null when unset/empty. */
export function readEnvValue(
  env: NodeJS.ProcessEnv,
  name: string | null,
): string | null {
  if (!name) return null;
  const raw = env[name]?.trim();
  return raw ? raw : null;
}

/** True when the deployment locks this field with an environment value. */
export function isEnvLocked(
  field: SettingField,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return readEnvValue(env, field.envName) !== null;
}

export function defaultSettingValue(field: SettingField): string | null {
  if (field.defaultValue === null || field.defaultValue === undefined) return null;
  return String(field.defaultValue);
}
