"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import type { ActionState, ActionResult } from "@/lib/actions/types";
import { isAppError } from "@/lib/errors";
import { getRequestMeta } from "@/lib/auth/request-meta";
import { requireUser } from "@/lib/auth/session";
import {
  addTeamMember,
  createTeam,
  removeTeamMember,
  setTeamActive,
  updateTeam,
} from "@/lib/services/teams";
import {
  addTeamMemberSchema,
  createTeamSchema,
  updateTeamSchema,
} from "@/lib/validation/teams";
import { fieldErrorsFromZod } from "@/lib/validation/shared";

export async function createTeamAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireUser();
  const parsed = createTeamSchema.safeParse({
    name: formData.get("name"),
    description: formData.get("description"),
    managerId: formData.get("managerId"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the form and try again.",
      fieldErrors: fieldErrorsFromZod(parsed.error),
    };
  }

  let teamId: string;

  try {
    const meta = await getRequestMeta();
    const result = await createTeam(actor, parsed.data, meta.ipAddress);
    teamId = result.id;
  } catch (error) {
    return {
      status: "error",
      message: isAppError(error)
        ? error.message
        : "The team could not be created.",
    };
  }

  revalidatePath("/team");
  redirect(`/team/${teamId}?created=1`);
}

export async function updateTeamAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireUser();
  const teamId = String(formData.get("teamId") ?? "");
  const parsed = updateTeamSchema.safeParse({
    name: formData.get("name"),
    description: formData.get("description"),
    managerId: formData.get("managerId"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the form and try again.",
      fieldErrors: fieldErrorsFromZod(parsed.error),
    };
  }

  if (!teamId) {
    return { status: "error", message: "Team not found." };
  }

  try {
    const meta = await getRequestMeta();
    await updateTeam(
      actor,
      teamId,
      {
        name: parsed.data.name,
        description: parsed.data.description,
        managerId: parsed.data.managerId,
      },
      meta.ipAddress,
    );
  } catch (error) {
    return {
      status: "error",
      message: isAppError(error)
        ? error.message
        : "The team could not be saved.",
    };
  }

  revalidatePath("/team");
  revalidatePath(`/team/${teamId}`);
  return { status: "success", message: "Team updated." };
}

export async function toggleTeamActiveAction(
  teamId: string,
  isActive: boolean,
): Promise<ActionResult> {
  const actor = await requireUser();

  try {
    const meta = await getRequestMeta();
    await setTeamActive(actor, teamId, isActive, meta.ipAddress);
  } catch (error) {
    return {
      ok: false,
      message: isAppError(error)
        ? error.message
        : "The team could not be updated.",
    };
  }

  revalidatePath("/team");
  revalidatePath(`/team/${teamId}`);
  return { ok: true };
}

export async function addTeamMemberAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireUser();
  const teamId = String(formData.get("teamId") ?? "");
  const parsed = addTeamMemberSchema.safeParse({
    userId: formData.get("userId"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Choose an agent to add.",
      fieldErrors: fieldErrorsFromZod(parsed.error),
    };
  }

  if (!teamId) {
    return { status: "error", message: "Team not found." };
  }

  try {
    const meta = await getRequestMeta();
    await addTeamMember(actor, teamId, parsed.data.userId, meta.ipAddress);
  } catch (error) {
    return {
      status: "error",
      message: isAppError(error)
        ? error.message
        : "The agent could not be added.",
    };
  }

  revalidatePath("/team");
  revalidatePath(`/team/${teamId}`);
  return { status: "success", message: "Agent added to the team." };
}

export async function removeTeamMemberAction(
  teamId: string,
  userId: string,
): Promise<ActionResult> {
  const actor = await requireUser();

  try {
    const meta = await getRequestMeta();
    await removeTeamMember(actor, teamId, userId, meta.ipAddress);
  } catch (error) {
    return {
      ok: false,
      message: isAppError(error)
        ? error.message
        : "The agent could not be removed.",
    };
  }

  revalidatePath("/team");
  revalidatePath(`/team/${teamId}`);
  return { ok: true };
}
