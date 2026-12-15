import { z } from "zod";

import {
  noStoreJson,
  readJsonBody,
  withSettingsActor,
} from "@/lib/api/settings-http";
import {
  getTelephonySettingsView,
  setRecordingActivation,
} from "@/lib/services/settings/telephony-settings-service";
import { AppError } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z
  .object({
    enabled: z.boolean(),
    confirmation: z.string().max(80).optional(),
  })
  .strict();

/** Enable or disable recording with server-side prerequisites. */
export async function POST(request: Request) {
  return withSettingsActor(request, async (actor, ipAddress) => {
    const parsed = schema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      throw new AppError("INVALID", "The activation request is not valid.");
    }
    const result = await setRecordingActivation(actor, parsed.data, ipAddress);
    const view = await getTelephonySettingsView(actor);
    return noStoreJson({ ok: true, ...result, view });
  });
}
