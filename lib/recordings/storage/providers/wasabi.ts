import type { RecordingS3Config } from "../types";
import { createS3CompatibleStorage } from "./s3-compatible";

/**
 * Wasabi adapter. The endpoint must match the selected Wasabi region
 * (validated in storage-config.ts).
 */
export function createWasabiStorage(
  config: RecordingS3Config,
): ReturnType<typeof createS3CompatibleStorage> {
  return createS3CompatibleStorage({
    ...config,
    provider: "wasabi",
    forcePathStyle: true,
  });
}
