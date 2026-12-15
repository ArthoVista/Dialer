"use server";

import { revalidatePath } from "next/cache";

import type { ActionResult } from "@/lib/actions/types";
import { isAppError } from "@/lib/errors";
import { requirePermission } from "@/lib/auth/authorization";
import { requireUser } from "@/lib/auth/session";
import { changePresence } from "@/lib/services/presence";
import { presenceStatusSchema } from "@/lib/validation/presence";

export async function updatePresenceAction(
  status: string,
): Promise<ActionResult> {
  const user = await requireUser();
  requirePermission(user, "presence.manage");

  const parsed = presenceStatusSchema.safeParse(status);

  if (!parsed.success) {
    return { ok: false, message: "Choose a valid status." };
  }

  try {
    await changePresence(user.id, parsed.data);
  } catch (error) {
    return {
      ok: false,
      message: isAppError(error)
        ? error.message
        : "Your status could not be updated.",
    };
  }

  revalidatePath("/", "layout");
  return { ok: true };
}
