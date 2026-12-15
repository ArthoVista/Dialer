"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import type { ActionResult } from "@/lib/actions/types";
import { getRequestMeta } from "@/lib/auth/request-meta";
import { requireUser } from "@/lib/auth/session";
import { isAppError } from "@/lib/errors";
import {
  addFollowUpNote,
  cancelFollowUp,
  completeFollowUp,
  createFollowUp,
  rescheduleFollowUp,
} from "@/lib/services/followups/followups";

function safeMessage(error: unknown, fallback: string): string {
  return isAppError(error) ? error.message : fallback;
}

const uuid = z.string().uuid();

const createSchema = z.object({
  leadId: uuid,
  scheduledAt: z.string().min(1),
  type: z
    .enum([
      "SCHEDULED_CALLBACK",
      "SALES_FOLLOW_UP",
      "INTERESTED_LEAD",
      "DOCUMENT_COLLECTION",
      "MEETING_FOLLOW_UP",
      "OTHER",
    ])
    .optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  campaignId: uuid.nullable().optional(),
});

const rescheduleSchema = z.object({
  followUpId: uuid,
  scheduledAt: z.string().min(1),
  reason: z.string().trim().min(3).max(500),
});

const completeSchema = z.object({
  followUpId: uuid,
  note: z.string().trim().max(1000).nullable().optional(),
});

const cancelSchema = z.object({
  followUpId: uuid,
  reason: z.string().trim().min(3).max(500),
});

const noteSchema = z.object({
  followUpId: uuid,
  note: z.string().trim().min(1).max(1000),
});

function revalidate() {
  revalidatePath("/follow-ups");
  revalidatePath("/dialer");
  revalidatePath("/dashboard");
}

export async function createFollowUpAction(
  input: z.input<typeof createSchema>,
): Promise<ActionResult> {
  try {
    const actor = await requireUser();
    const parsed = createSchema.parse(input);
    const { ipAddress } = await getRequestMeta();
    await createFollowUp(actor, parsed, ipAddress);
    revalidate();
    return { ok: true };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "") };
  }
}

export async function rescheduleFollowUpAction(
  input: z.input<typeof rescheduleSchema>,
): Promise<ActionResult> {
  try {
    const actor = await requireUser();
    const parsed = rescheduleSchema.parse(input);
    const { ipAddress } = await getRequestMeta();
    await rescheduleFollowUp(
      actor,
      parsed.followUpId,
      parsed.scheduledAt,
      parsed.reason,
      ipAddress,
    );
    revalidate();
    return { ok: true };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "") };
  }
}

export async function completeFollowUpAction(
  input: z.input<typeof completeSchema>,
): Promise<ActionResult> {
  try {
    const actor = await requireUser();
    const parsed = completeSchema.parse(input);
    const { ipAddress } = await getRequestMeta();
    await completeFollowUp(actor, parsed.followUpId, parsed.note, ipAddress);
    revalidate();
    return { ok: true };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "") };
  }
}

export async function cancelFollowUpAction(
  input: z.input<typeof cancelSchema>,
): Promise<ActionResult> {
  try {
    const actor = await requireUser();
    const parsed = cancelSchema.parse(input);
    const { ipAddress } = await getRequestMeta();
    await cancelFollowUp(actor, parsed.followUpId, parsed.reason, ipAddress);
    revalidate();
    return { ok: true };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "") };
  }
}

export async function addFollowUpNoteAction(
  input: z.input<typeof noteSchema>,
): Promise<ActionResult> {
  try {
    const actor = await requireUser();
    const parsed = noteSchema.parse(input);
    const { ipAddress } = await getRequestMeta();
    await addFollowUpNote(actor, parsed.followUpId, parsed.note, ipAddress);
    revalidate();
    return { ok: true };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "") };
  }
}
