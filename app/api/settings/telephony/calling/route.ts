import { z } from "zod";

import {
  noStoreJson,
  readJsonBody,
  withSettingsActor,
} from "@/lib/api/settings-http";
import {
  getTelephonySettingsView,
  setCallingActivation,
} from "@/lib/services/settings/telephony-settings-service";
import { AppError } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z
  .object({
    mode: z.enum(["MANUAL", "PROGRESSIVE"]),
    enabled: z.boolean(),
    confirmation: z.string().max(80).optional(),
  })
  .strict();

/** Enable or disable manual or progressive calling with safety gates. */
export async function POST(request: Request) {
  return withSettingsActor(request, async (actor, ipAddress) => {
    const parsed = schema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      throw new AppError("INVALID", "The activation request is not valid.");
    }
    const result = await setCallingActivation(actor, parsed.data, ipAddress);
    const view = await getTelephonySettingsView(actor);
    return noStoreJson({ ok: true, ...result, view });
  });
}
