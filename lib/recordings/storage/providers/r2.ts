import type { RecordingS3Config } from "../types";
import { createS3CompatibleStorage } from "./s3-compatible";

/**
 * Cloudflare R2 adapter. Region is always "auto"; the endpoint is the
 * account's r2.cloudflarestorage.com host unless a validated custom endpoint
 * was explicitly configured.
 */
export function createR2Storage(
  config: RecordingS3Config,
): ReturnType<typeof createS3CompatibleStorage> {
  return createS3CompatibleStorage({
    ...config,
    provider: "r2",
    region: "auto",
    forcePathStyle: true,
  });
}
