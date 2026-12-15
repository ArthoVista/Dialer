"use server";

import { revalidatePath } from "next/cache";

import type { ActionResult } from "@/lib/actions/types";
import { getRequestMeta } from "@/lib/auth/request-meta";
import { requireUser } from "@/lib/auth/session";
import { isAppError } from "@/lib/errors";
import { requestTestCall, runHealthCheck } from "@/lib/services/telephony";

function safeMessage(error: unknown, fallback: string): string {
  return isAppError(error) ? error.message : fallback;
}

export async function runTelephonyHealthCheckAction(): Promise<ActionResult> {
  try {
    const actor = await requireUser();
    const meta = await getRequestMeta();
    const result = await runHealthCheck(
      { id: actor.id, role: actor.role },
      meta.ipAddress,
    );
    revalidatePath("/settings/telephony");
    return {
      ok: result.ok,
      message: result.ok
        ? "Exotel accepted the credentials."
        : result.message,
    };
  } catch (error) {
    return {
      ok: false,
      message: safeMessage(
        error,
        "The health check could not run. Check telephony permissions.",
      ),
    };
  }
}

export async function requestTestCallAction(
  destination: string,
): Promise<ActionResult> {
  try {
    const actor = await requireUser();
    const meta = await getRequestMeta();
    const result = await requestTestCall(
      { id: actor.id, role: actor.role },
      destination,
      meta.ipAddress,
    );
    revalidatePath("/settings/telephony");
    return { ok: true, message: result.message };
  } catch (error) {
    return {
      ok: false,
      message: safeMessage(
        error,
        "The test call could not be placed. Check the Exotel configuration.",
      ),
    };
  }
}
