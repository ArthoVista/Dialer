import type { RecordingS3Config } from "../types";
import { createS3CompatibleStorage } from "./s3-compatible";

/**
 * AWS S3 adapter. Uses the shared S3-compatible driver; the config already
 * carries the regional AWS endpoint.
 */
export function createS3Storage(
  config: RecordingS3Config,
): ReturnType<typeof createS3CompatibleStorage> {
  return createS3CompatibleStorage({ ...config, provider: "s3" });
}
