"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import type { ActionState, ActionResult } from "@/lib/actions/types";
import { isAppError } from "@/lib/errors";
import { getRequestMeta } from "@/lib/auth/request-meta";
import { requireUser } from "@/lib/auth/session";
import type { LeadPriority, LeadStatus } from "@/lib/generated/prisma/enums";
import {
  addLeadNote,
  addLeadTag,
  archiveLead,
  assignLead,
  bulkAddTag,
  bulkArchiveLeads,
  bulkAssignLeads,
  bulkChangePriority,
  bulkChangeStatus,
  changeLeadPriority,
  changeLeadStatus,
  checkLeadDuplicates,
  createLead,
  removeLeadTag,
  setNextFollowUp,
  updateLead,
} from "@/lib/services/leads";
import {
  assignLeadSchema,
  createLeadSchema,
  followUpSchema,
  leadNoteSchema,
  leadPrioritySchema,
  leadStatusSchema,
  updateLeadSchema,
} from "@/lib/validation/leads";
import { fieldErrorsFromZod } from "@/lib/validation/shared";

function safeMessage(error: unknown, fallback: string): string {
  return isAppError(error) ? error.message : fallback;
}

function refreshLeadViews(leadId?: string) {
  revalidatePath("/leads");
  revalidatePath("/dashboard");

  if (leadId) {
    revalidatePath(`/leads/${leadId}`);
  }
}

function formLeadInput(formData: FormData) {
  return {
    firstName: formData.get("firstName"),
    lastName: formData.get("lastName"),
    fullName: formData.get("fullName"),
    phone: formData.get("phone"),
    alternatePhone: formData.get("alternatePhone"),
    email: formData.get("email"),
    companyName: formData.get("companyName"),
    businessName: formData.get("businessName"),
    city: formData.get("city"),
    state: formData.get("state"),
    pincode: formData.get("pincode"),
    address: formData.get("address"),
    sourceId: formData.get("sourceId"),
    status: formData.get("status") || undefined,
    priority: formData.get("priority") || undefined,
    assignedToId: formData.get("assignedToId"),
    assignedTeamId: formData.get("assignedTeamId"),
    description: formData.get("description"),
    nextFollowUpAt: formData.get("nextFollowUpAt"),
    tagIds: formData.getAll("tagIds"),
    allowDuplicate: formData.get("allowDuplicate") === "on",
  };
}

export async function createLeadAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireUser();
  const parsed = createLeadSchema.safeParse(formLeadInput(formData));

  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the form and try again.",
      fieldErrors: fieldErrorsFromZod(parsed.error),
    };
  }

  let leadId: string;

  try {
    const meta = await getRequestMeta();
    const result = await createLead(
      actor,
      {
        ...parsed.data,
        status: parsed.data.status as LeadStatus | undefined,
        priority: parsed.data.priority as LeadPriority | undefined,
      },
      meta.ipAddress,
    );
    leadId = result.id;
  } catch (error) {
    return {
      status: "error",
      message: safeMessage(error, "The lead could not be created."),
    };
  }

  refreshLeadViews(leadId);
  redirect(`/leads/${leadId}?created=1`);
}

export async function updateLeadAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireUser();
  const leadId = String(formData.get("leadId") ?? "");
  const parsed = updateLeadSchema.safeParse({
    firstName: formData.get("firstName") ?? undefined,
    lastName: formData.get("lastName") ?? undefined,
    fullName: formData.get("fullName") ?? undefined,
    phone: formData.get("phone") ?? undefined,
    alternatePhone: formData.get("alternatePhone") ?? undefined,
    email: formData.get("email") ?? undefined,
    companyName: formData.get("companyName") ?? undefined,
    businessName: formData.get("businessName") ?? undefined,
    city: formData.get("city") ?? undefined,
    state: formData.get("state") ?? undefined,
    pincode: formData.get("pincode") ?? undefined,
    address: formData.get("address") ?? undefined,
    priority: formData.get("priority") || undefined,
    description: formData.get("description") ?? undefined,
    nextFollowUpAt: formData.get("nextFollowUpAt") ?? undefined,
    allowDuplicate: formData.get("allowDuplicate") === "on",
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the form and try again.",
      fieldErrors: fieldErrorsFromZod(parsed.error),
    };
  }

  if (!leadId) {
    return { status: "error", message: "Lead not found." };
  }

  try {
    const meta = await getRequestMeta();
    await updateLead(
      actor,
      leadId,
      {
        ...parsed.data,
        priority: parsed.data.priority as LeadPriority | undefined,
      },
      meta.ipAddress,
    );
  } catch (error) {
    return {
      status: "error",
      message: safeMessage(error, "The lead could not be saved."),
    };
  }

  refreshLeadViews(leadId);
  redirect(`/leads/${leadId}?updated=1`);
}

export async function checkLeadDuplicatesAction(
  phone: string,
  email: string,
  excludeLeadId?: string,
) {
  try {
    const actor = await requireUser();
    const matches = await checkLeadDuplicates(actor, {
      phone,
      email,
      excludeLeadId,
    });

    return matches.map((match) => ({
      ...match,
      createdAt: match.createdAt.toISOString(),
    }));
  } catch {
    return [];
  }
}

export async function changeStatusAction(
  leadId: string,
  status: string,
  reason?: string,
): Promise<ActionResult> {
  const actor = await requireUser();
  const parsed = leadStatusSchema.safeParse({ status, reason });

  if (!parsed.success) {
    return { ok: false, message: "Choose a valid status." };
  }

  try {
    const meta = await getRequestMeta();
    await changeLeadStatus(
      actor,
      leadId,
      parsed.data.status as LeadStatus,
      parsed.data.reason,
      meta.ipAddress,
    );
  } catch (error) {
    return {
      ok: false,
      message: safeMessage(error, "The status could not be changed."),
    };
  }

  refreshLeadViews(leadId);
  return { ok: true, message: "Status updated." };
}

export async function changePriorityAction(
  leadId: string,
  priority: string,
): Promise<ActionResult> {
  const actor = await requireUser();
  const parsed = leadPrioritySchema.safeParse({ priority });

  if (!parsed.success) {
    return { ok: false, message: "Choose a valid priority." };
  }

  try {
    const meta = await getRequestMeta();
    await changeLeadPriority(
      actor,
      leadId,
      parsed.data.priority as LeadPriority,
      meta.ipAddress,
    );
  } catch (error) {
    return {
      ok: false,
      message: safeMessage(error, "The priority could not be changed."),
    };
  }

  refreshLeadViews(leadId);
  return { ok: true, message: "Priority updated." };
}

export async function assignLeadAction(
  leadId: string,
  input: { assignedToId?: string; assignedTeamId?: string; reason?: string },
): Promise<ActionResult> {
  const actor = await requireUser();
  const parsed = assignLeadSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: "Check the assignment and try again." };
  }

  try {
    const meta = await getRequestMeta();
    await assignLead(actor, leadId, parsed.data, meta.ipAddress);
  } catch (error) {
    return {
      ok: false,
      message: safeMessage(error, "The lead could not be assigned."),
    };
  }

  refreshLeadViews(leadId);
  return { ok: true, message: "Assignment updated." };
}

export async function addNoteAction(
  leadId: string,
  body: string,
): Promise<ActionResult> {
  const actor = await requireUser();
  const parsed = leadNoteSchema.safeParse({ body });

  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Enter a note.",
    };
  }

  try {
    const meta = await getRequestMeta();
    await addLeadNote(actor, leadId, parsed.data.body, meta.ipAddress);
  } catch (error) {
    return {
      ok: false,
      message: safeMessage(error, "The note could not be added."),
    };
  }

  refreshLeadViews(leadId);
  return { ok: true, message: "Note added." };
}

export async function followUpAction(
  leadId: string,
  value: string,
): Promise<ActionResult> {
  const actor = await requireUser();
  const parsed = followUpSchema.safeParse({ nextFollowUpAt: value });

  if (!parsed.success) {
    return { ok: false, message: "Choose a valid follow-up date." };
  }

  try {
    const meta = await getRequestMeta();
    await setNextFollowUp(actor, leadId, parsed.data.nextFollowUpAt, meta.ipAddress);
  } catch (error) {
    return {
      ok: false,
      message: safeMessage(error, "The follow-up could not be scheduled."),
    };
  }

  refreshLeadViews(leadId);
  return { ok: true, message: "Follow-up updated." };
}

export async function archiveLeadAction(leadId: string): Promise<ActionResult> {
  const actor = await requireUser();

  try {
    const meta = await getRequestMeta();
    await archiveLead(actor, leadId, meta.ipAddress);
  } catch (error) {
    return {
      ok: false,
      message: safeMessage(error, "The lead could not be archived."),
    };
  }

  refreshLeadViews(leadId);
  return { ok: true, message: "Lead archived." };
}

export async function tagLeadAction(
  leadId: string,
  tagId: string,
  action: "add" | "remove",
): Promise<ActionResult> {
  const actor = await requireUser();

  try {
    if (action === "add") {
      await addLeadTag(actor, leadId, tagId);
    } else {
      await removeLeadTag(actor, leadId, tagId);
    }
  } catch (error) {
    return {
      ok: false,
      message: safeMessage(error, "The tag could not be updated."),
    };
  }

  refreshLeadViews(leadId);
  return { ok: true };
}

export async function bulkStatusAction(
  leadIds: string[],
  status: string,
): Promise<ActionResult> {
  const actor = await requireUser();
  const parsed = leadStatusSchema.safeParse({ status });

  if (!parsed.success) {
    return { ok: false, message: "Choose a valid status." };
  }

  try {
    const meta = await getRequestMeta();
    const count = await bulkChangeStatus(
      actor,
      leadIds,
      parsed.data.status as LeadStatus,
      meta.ipAddress,
    );
    refreshLeadViews();
    return { ok: true, message: `${count} lead${count === 1 ? "" : "s"} updated.` };
  } catch (error) {
    return {
      ok: false,
      message: safeMessage(error, "The selected leads could not be updated."),
    };
  }
}

export async function bulkPriorityAction(
  leadIds: string[],
  priority: string,
): Promise<ActionResult> {
  const actor = await requireUser();
  const parsed = leadPrioritySchema.safeParse({ priority });

  if (!parsed.success) {
    return { ok: false, message: "Choose a valid priority." };
  }

  try {
    const meta = await getRequestMeta();
    const count = await bulkChangePriority(
      actor,
      leadIds,
      parsed.data.priority as LeadPriority,
      meta.ipAddress,
    );
    refreshLeadViews();
    return { ok: true, message: `${count} lead${count === 1 ? "" : "s"} updated.` };
  } catch (error) {
    return {
      ok: false,
      message: safeMessage(error, "The selected leads could not be updated."),
    };
  }
}

export async function bulkAssignAction(
  leadIds: string[],
  input: { assignedToId?: string; assignedTeamId?: string; reason?: string },
): Promise<ActionResult> {
  const actor = await requireUser();
  const parsed = assignLeadSchema.safeParse(input);

  if (!parsed.success) {
    return { ok: false, message: "Check the assignment and try again." };
  }

  try {
    const meta = await getRequestMeta();
    const count = await bulkAssignLeads(
      actor,
      leadIds,
      parsed.data,
      meta.ipAddress,
    );
    refreshLeadViews();
    return { ok: true, message: `${count} lead${count === 1 ? "" : "s"} assigned.` };
  } catch (error) {
    return {
      ok: false,
      message: safeMessage(error, "The selected leads could not be assigned."),
    };
  }
}

export async function bulkTagAction(
  leadIds: string[],
  tagId: string,
): Promise<ActionResult> {
  const actor = await requireUser();

  try {
    const count = await bulkAddTag(actor, leadIds, tagId);
    refreshLeadViews();
    return { ok: true, message: `Tag added to ${count} lead${count === 1 ? "" : "s"}.` };
  } catch (error) {
    return {
      ok: false,
      message: safeMessage(error, "The tag could not be added."),
    };
  }
}

export async function bulkArchiveAction(
  leadIds: string[],
): Promise<ActionResult> {
  const actor = await requireUser();

  try {
    const meta = await getRequestMeta();
    const count = await bulkArchiveLeads(actor, leadIds, meta.ipAddress);
    refreshLeadViews();
    return { ok: true, message: `${count} lead${count === 1 ? "" : "s"} archived.` };
  } catch (error) {
    return {
      ok: false,
      message: safeMessage(error, "The selected leads could not be archived."),
    };
  }
}
