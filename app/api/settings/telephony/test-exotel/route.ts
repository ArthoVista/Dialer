import { noStoreJson, withSettingsActor } from "@/lib/api/settings-http";
import { testExotelConnection } from "@/lib/services/settings/telephony-settings-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Authenticated read against Exotel. Never places a call. */
export async function POST(request: Request) {
  return withSettingsActor(
    request,
    async (actor, ipAddress) => {
      const result = await testExotelConnection(actor, ipAddress);
      return noStoreJson(result);
    },
    { rateLimitScope: "connectionTest" },
  );
}
