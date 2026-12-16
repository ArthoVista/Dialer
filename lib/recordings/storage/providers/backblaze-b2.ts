import type { RecordingS3Config } from "../types";
import { createS3CompatibleStorage } from "./s3-compatible";

/**
 * Backblaze B2 adapter using the B2 S3-compatible API. Application Key ID
 * maps to the S3 access key ID and the Application Key maps to the secret.
 */
export function createBackblazeB2Storage(
  config: RecordingS3Config,
): ReturnType<typeof createS3CompatibleStorage> {
  return createS3CompatibleStorage({
    ...config,
    provider: "backblaze",
    forcePathStyle: true,
  });
}
