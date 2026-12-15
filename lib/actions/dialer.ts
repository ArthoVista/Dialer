"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import type { ActionResult } from "@/lib/actions/types";
import { getRequestMeta } from "@/lib/auth/request-meta";
import { checkRateLimit, recordRateHit } from "@/lib/auth/rate-limit";
import { requireUser } from "@/lib/auth/session";
import { isAppError } from "@/lib/errors";
import {
  getDialerLeadDetails,
  initiateManualCall,
  refreshCallStatus,
  searchDialerLeads,
  submitDisposition,
  type CallView,
  type DialerLeadDetails,
  type DialerLeadSummary,
} from "@/lib/services/telephony/manual-call-service";

function safeMessage(error: unknown, fallback: string): string {
  return isAppError(error) ? error.message : fallback;
}

const uuid = z.string().uuid();

const initiateSchema = z.object({
  leadId: uuid.nullable().optional(),
  campaignId: uuid.nullable().optional(),
  destinationNumber: z.string().trim().max(32).nullable().optional(),
  useAlternatePhone: z.boolean().optional(),
});

const dispositionSchema = z.object({
  disposition: z.enum([
    "INTERESTED",
    "NOT_INTERESTED",
    "CALLBACK_REQUESTED",
    "NO_ANSWER",
    "BUSY",
    "WRONG_NUMBER",
    "NOT_REACHABLE",
    "CONVERTED",
    "OTHER",
  ]),
  notes: z.string().trim().max(2000).nullable().optional(),
  callbackAt: z.string().trim().max(64).nullable().optional(),
});

export async function searchDialerLeadsAction(
  query: string,
): Promise<{ ok: boolean; leads: DialerLeadSummary[]; message?: string }> {
  try {
    const actor = await requireUser();
    const leads = await searchDialerLeads(
      { id: actor.id, role: actor.role },
      query,
    );
    return { ok: true, leads };
  } catch (error) {
    return {
      ok: false,
      leads: [],
      message: safeMessage(error, "Lead search failed."),
    };
  }
}

export async function getDialerLeadAction(
  leadId: string,
): Promise<{ ok: boolean; details: DialerLeadDetails | null; message?: string }> {
  try {
    const actor = await requireUser();
    const parsed = uuid.safeParse(leadId);
    if (!parsed.success) {
      return { ok: false, details: null, message: "Lead not found." };
    }
    const details = await getDialerLeadDetails(
      { id: actor.id, role: actor.role },
      parsed.data,
    );
    return { ok: true, details };
  } catch (error) {
    return {
      ok: false,
      details: null,
      message: safeMessage(error, "Lead details could not be loaded."),
    };
  }
}

export async function initiateManualCallAction(
  input: unknown,
): Promise<ActionResult & { call?: CallView }> {
  try {
    const actor = await requireUser();
    const parsed = initiateSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, message: "Invalid call request." };
    }
    const meta = await getRequestMeta();
    const rate = checkRateLimit("dial", actor.id);
    recordRateHit("dial", actor.id);
    if (rate.blocked) {
      return { ok: false, message: "Too many call attempts. Wait a while and try again." };
    }
    const call = await initiateManualCall(
      { id: actor.id, role: actor.role },
      parsed.data,
      meta.ipAddress,
    );
    revalidatePath("/dialer");
    return {
      ok: true,
      call,
      message:
        "Exotel accepted the request. Your phone should ring first; this does not mean the call is connected yet.",
    };
  } catch (error) {
    return {
      ok: false,
      message: safeMessage(error, "The call could not be placed."),
    };
  }
}

export async function refreshDialerCallAction(
  callId: string,
): Promise<ActionResult & { call?: CallView }> {
  try {
    const actor = await requireUser();
    const call = await refreshCallStatus(
      { id: actor.id, role: actor.role },
      callId,
    );
    revalidatePath("/dialer");
    return { ok: true, call };
  } catch (error) {
    return {
      ok: false,
      message: safeMessage(error, "Call status could not be refreshed."),
    };
  }
}

export async function submitDispositionAction(
  callId: string,
  input: unknown,
): Promise<ActionResult & { call?: CallView }> {
  try {
    const actor = await requireUser();
    const parsed = dispositionSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, message: "Choose a valid disposition." };
    }
    const meta = await getRequestMeta();
    const call = await submitDisposition(
      { id: actor.id, role: actor.role },
      callId,
      parsed.data,
      meta.ipAddress,
    );
    revalidatePath("/dialer");
    return { ok: true, call, message: "Disposition saved." };
  } catch (error) {
    return {
      ok: false,
      message: safeMessage(error, "Disposition could not be saved."),
    };
  }
}
