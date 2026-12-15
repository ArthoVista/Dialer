import {
  noStoreJson,
  readJsonBody,
  withSettingsActor,
} from "@/lib/api/settings-http";
import {
  getTelephonySettingsView,
  updateTelephonySettings,
} from "@/lib/services/settings/telephony-settings-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Masked telephony configuration. Secrets are never returned. */
export async function GET(request: Request) {
  return withSettingsActor(request, async (actor) => {
    const view = await getTelephonySettingsView(actor);
    return noStoreJson(view);
  });
}

export async function PATCH(request: Request) {
  return withSettingsActor(request, async (actor, ipAddress) => {
    const body = await readJsonBody(request);
    const result = await updateTelephonySettings(actor, body, ipAddress);
    const view = await getTelephonySettingsView(actor);
    return noStoreJson({ ok: true, ...result, view });
  });
}
