import { noStoreJson, withSettingsActor } from "@/lib/api/settings-http";
import { testStorageConnection } from "@/lib/services/settings/telephony-settings-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Private storage probe: write, read and delete one small health object.
 * Uses the saved configuration only. Returns no bucket, key or credential.
 */
export async function POST(request: Request) {
  return withSettingsActor(
    request,
    async (actor, ipAddress) => {
      const result = await testStorageConnection(actor, ipAddress);
      return noStoreJson(result);
    },
    { rateLimitScope: "connectionTest" },
  );
}
