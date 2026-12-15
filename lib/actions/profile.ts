"use server";

import { revalidatePath } from "next/cache";

import type { ActionState } from "@/lib/actions/types";
import { isAppError } from "@/lib/errors";
import { getRequestMeta } from "@/lib/auth/request-meta";
import { getSession, requireUser } from "@/lib/auth/session";
import { changeOwnPassword, updateOwnProfile } from "@/lib/services/users";
import { changePasswordSchema } from "@/lib/validation/auth";
import { updateProfileSchema } from "@/lib/validation/users";
import { fieldErrorsFromZod } from "@/lib/validation/shared";

export async function updateProfileAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  const parsed = updateProfileSchema.safeParse({
    name: formData.get("name"),
    phone: formData.get("phone"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the form and try again.",
      fieldErrors: fieldErrorsFromZod(parsed.error),
    };
  }

  try {
    await updateOwnProfile(user, parsed.data);
  } catch (error) {
    return {
      status: "error",
      message: isAppError(error)
        ? error.message
        : "Your profile could not be saved.",
    };
  }

  revalidatePath("/profile");
  revalidatePath("/");

  return { status: "success", message: "Profile updated." };
}

export async function changePasswordAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  const session = await getSession();

  if (!session) {
    return { status: "error", message: "Your session has ended." };
  }

  const parsed = changePasswordSchema.safeParse({
    currentPassword: formData.get("currentPassword"),
    newPassword: formData.get("newPassword"),
    confirmPassword: formData.get("confirmPassword"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the form and try again.",
      fieldErrors: fieldErrorsFromZod(parsed.error),
    };
  }

  try {
    const meta = await getRequestMeta();
    await changeOwnPassword(
      user,
      session.sessionId,
      {
        currentPassword: parsed.data.currentPassword,
        newPassword: parsed.data.newPassword,
      },
      meta.ipAddress,
    );
  } catch (error) {
    return {
      status: "error",
      message: isAppError(error)
        ? error.message
        : "Your password could not be changed.",
    };
  }

  return { status: "success", message: "Password changed. Other sessions ended." };
}
