import type { PrivateRecordingStorage } from "../storage";

/**
 * Recording storage provider identifiers persisted on
 * `CallRecording.storageProvider`. Existing rows use "s3".
 */
export const STORAGE_PROVIDERS = ["s3", "r2", "backblaze", "wasabi"] as const;
export type StorageProviderId = (typeof STORAGE_PROVIDERS)[number];

export const STORAGE_PROVIDER_LABELS: Record<StorageProviderId, string> = {
  s3: "AWS S3",
  r2: "Cloudflare R2",
  backblaze: "Backblaze B2",
  wasabi: "Wasabi",
};

export function isValidStorageProvider(
  value: string | null | undefined,
): value is StorageProviderId {
  return (
    typeof value === "string" &&
    (STORAGE_PROVIDERS as readonly string[]).includes(value)
  );
}

/**
 * Normalized, provider-independent S3-compatible storage configuration.
 * `provider` identifies the adapter; credentials never leave the server.
 */
export interface RecordingS3Config {
  provider?: StorageProviderId;
  bucket: string;
  region: string;
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
}

export interface StorageConnectionTestResult {
  provider: StorageProviderId;
  /** True only when every probe step passed. */
  connection: boolean;
  bucketAccessible: boolean;
  upload: boolean;
  head: boolean;
  signedUrl: boolean;
  delete: boolean;
  failureReason: string | null;
}

/**
 * Full storage driver interface. Upload/head/delete/signed-URL operations
 * keep the Stage 10 method names; the playback/download aliases and
 * connection test are additive.
 */
export interface RecordingStorageDriver extends PrivateRecordingStorage {
  readonly provider: StorageProviderId;
  createSignedPlaybackUrl(input: {
    key: string;
    expiresInSeconds: number;
  }): Promise<string>;
  createSignedDownloadUrl(input: {
    key: string;
    expiresInSeconds: number;
    downloadFileName?: string;
  }): Promise<string>;
  testConnection(): Promise<StorageConnectionTestResult>;
}
