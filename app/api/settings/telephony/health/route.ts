import { noStoreJson, withSettingsActor } from "@/lib/api/settings-http";
import { getIntegrationHealth } from "@/lib/services/settings/telephony-settings-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Integration health. Unperformed checks report Unknown / Not Verified. */
export async function GET(request: Request) {
  return withSettingsActor(request, async (actor) => {
    const health = await getIntegrationHealth(actor);
    return noStoreJson(health);
  });
}
