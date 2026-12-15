"use server";

import { revalidatePath } from "next/cache";

import type { ActionState } from "@/lib/actions/types";
import { isAppError } from "@/lib/errors";
import { getRequestMeta } from "@/lib/auth/request-meta";
import { requireUser } from "@/lib/auth/session";
import {
  createLeadSource,
  createLeadTag,
  updateLeadSource,
  updateLeadTag,
} from "@/lib/services/leads";
import { sourceInputSchema, tagInputSchema } from "@/lib/validation/leads";
import { fieldErrorsFromZod } from "@/lib/validation/shared";

function safeMessage(error: unknown, fallback: string): string {
  return isAppError(error) ? error.message : fallback;
}

function refresh() {
  revalidatePath("/leads");
  revalidatePath("/leads/sources");
  revalidatePath("/leads/tags");
}

export async function createSourceAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireUser();
  const parsed = sourceInputSchema.safeParse({
    name: formData.get("name"),
    code: formData.get("code"),
    description: formData.get("description"),
    isActive: formData.get("isActive") === "on",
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
    await createLeadSource(actor, parsed.data, meta.ipAddress);
  } catch (error) {
    return {
      status: "error",
      message: safeMessage(error, "The source could not be created."),
    };
  }

  refresh();
  return { status: "success", message: "Lead source created." };
}

export async function updateSourceAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireUser();
  const sourceId = String(formData.get("sourceId") ?? "");
  const parsed = sourceInputSchema.safeParse({
    name: formData.get("name"),
    code: formData.get("code"),
    description: formData.get("description"),
    isActive: formData.get("isActive") === "on",
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the form and try again.",
      fieldErrors: fieldErrorsFromZod(parsed.error),
    };
  }

  if (!sourceId) return { status: "error", message: "Source not found." };

  try {
    const meta = await getRequestMeta();
    await updateLeadSource(actor, sourceId, parsed.data, meta.ipAddress);
  } catch (error) {
    return {
      status: "error",
      message: safeMessage(error, "The source could not be saved."),
    };
  }

  refresh();
  return { status: "success", message: "Lead source updated." };
}

export async function createTagAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireUser();
  const parsed = tagInputSchema.safeParse({ name: formData.get("name") });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the form and try again.",
      fieldErrors: fieldErrorsFromZod(parsed.error),
    };
  }

  try {
    const meta = await getRequestMeta();
    await createLeadTag(actor, parsed.data.name, meta.ipAddress);
  } catch (error) {
    return {
      status: "error",
      message: safeMessage(error, "The tag could not be created."),
    };
  }

  refresh();
  return { status: "success", message: "Tag created." };
}

export async function updateTagAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireUser();
  const tagId = String(formData.get("tagId") ?? "");
  const parsed = tagInputSchema.safeParse({
    name: formData.get("name"),
    isActive: formData.get("isActive") === "on",
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the form and try again.",
      fieldErrors: fieldErrorsFromZod(parsed.error),
    };
  }

  if (!tagId) return { status: "error", message: "Tag not found." };

  try {
    const meta = await getRequestMeta();
    await updateLeadTag(
      actor,
      tagId,
      { name: parsed.data.name, isActive: parsed.data.isActive },
      meta.ipAddress,
    );
  } catch (error) {
    return {
      status: "error",
      message: safeMessage(error, "The tag could not be saved."),
    };
  }

  refresh();
  return { status: "success", message: "Tag updated." };
}
