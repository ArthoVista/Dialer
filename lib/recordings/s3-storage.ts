import {
  getRecordingStorage,
  getStorageForProvider,
  resetRecordingStorageCache,
} from "./storage/storage-factory";
import { StorageError } from "./storage/providers/s3-compatible";
import { createS3Storage } from "./storage/providers/s3";

/**
 * Backward-compatible entry point for recording storage.
 *
 * Stage 12 moved the implementation to `lib/recordings/storage/` with a
 * provider factory. Existing imports keep working:
 * - `createS3Storage` builds an AWS S3 driver from a normalized config.
 * - `getRecordingStorage` resolves the active provider (s3/r2/backblaze/wasabi).
 * - `getStorageForProvider` resolves a specific provider for stored rows.
 */
export { createS3Storage, resetRecordingStorageCache, StorageError };
export { getRecordingStorage, getStorageForProvider };
