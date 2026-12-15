"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import type { ActionState, ActionResult } from "@/lib/actions/types";
import { isAppError } from "@/lib/errors";
import { getRequestMeta } from "@/lib/auth/request-meta";
import { requireUser } from "@/lib/auth/session";
import {
  createUser,
  resetUserPassword,
  setUserActive,
  updateUser,
} from "@/lib/services/users";
import {
  createUserSchema,
  resetUserPasswordSchema,
  updateUserSchema,
} from "@/lib/validation/users";
import { fieldErrorsFromZod } from "@/lib/validation/shared";

export async function createUserAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireUser();
  const parsed = createUserSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    phone: formData.get("phone"),
    role: formData.get("role"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the form and try again.",
      fieldErrors: fieldErrorsFromZod(parsed.error),
    };
  }

  let userId: string;

  try {
    const meta = await getRequestMeta();
    const result = await createUser(actor, parsed.data, meta.ipAddress);
    userId = result.id;
  } catch (error) {
    return {
      status: "error",
      message: isAppError(error)
        ? error.message
        : "The user could not be created.",
    };
  }

  revalidatePath("/team/users");
  redirect(`/team/users/${userId}?created=1`);
}

export async function updateUserAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireUser();
  const userId = String(formData.get("userId") ?? "");
  const parsed = updateUserSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    phone: formData.get("phone"),
    role: formData.get("role"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the form and try again.",
      fieldErrors: fieldErrorsFromZod(parsed.error),
    };
  }

  if (!userId) {
    return { status: "error", message: "User not found." };
  }

  try {
    const meta = await getRequestMeta();
    await updateUser(actor, userId, parsed.data, meta.ipAddress);
  } catch (error) {
    return {
      status: "error",
      message: isAppError(error)
        ? error.message
        : "The user could not be saved.",
    };
  }

  revalidatePath("/team/users");
  revalidatePath(`/team/users/${userId}`);
  redirect(`/team/users/${userId}?updated=1`);
}

export async function toggleUserActiveAction(
  userId: string,
  isActive: boolean,
): Promise<ActionResult> {
  const actor = await requireUser();

  try {
    const meta = await getRequestMeta();
    await setUserActive(actor, userId, isActive, meta.ipAddress);
  } catch (error) {
    return {
      ok: false,
      message: isAppError(error)
        ? error.message
        : "The account could not be updated.",
    };
  }

  revalidatePath("/team/users");
  revalidatePath(`/team/users/${userId}`);
  return { ok: true };
}

export async function resetUserPasswordAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireUser();
  const userId = String(formData.get("userId") ?? "");
  const parsed = resetUserPasswordSchema.safeParse({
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

  if (!userId) {
    return { status: "error", message: "User not found." };
  }

  try {
    const meta = await getRequestMeta();
    await resetUserPassword(
      actor,
      userId,
      parsed.data.newPassword,
      meta.ipAddress,
    );
  } catch (error) {
    return {
      status: "error",
      message: isAppError(error)
        ? error.message
        : "The password could not be reset.",
    };
  }

  return {
    status: "success",
    message: "Password reset. The user must sign in again.",
  };
}
