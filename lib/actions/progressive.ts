"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import type { ActionResult } from "@/lib/actions/types";
import { getRequestMeta } from "@/lib/auth/request-meta";
import { requireUser } from "@/lib/auth/session";
import { isAppError } from "@/lib/errors";
import {
  advanceSession,
  completeProgressiveCall,
  getProgressiveGate,
  getProgressiveSessionView,
  initiateProgressiveCall,
  joinProgressiveSession,
  pauseProgressiveExecution,
  pauseProgressiveSession,
  releaseReservation,
  resumeProgressiveExecution,
  resumeProgressiveSession,
  stopProgressiveSession,
  updateProgressiveConfig,
  type ProgressiveGateView,
  type ProgressiveSessionView,
} from "@/lib/services/progressive";
import type { CallView } from "@/lib/services/telephony/manual-call-service";

function safeMessage(error: unknown, fallback: string): string {
  return isAppError(error) ? error.message : fallback;
}

const uuid = z.string().uuid();

const configSchema = z.object({
  campaignId: uuid,
  dialingMode: z.enum(["MANUAL", "PROGRESSIVE"]),
  selectionStrategy: z.enum(["FIFO", "OLDEST_FIRST", "NEWEST_FIRST", "PRIORITY_FIRST"]),
  maxAttempts: z.number().int().min(1).max(20),
  retryIntervalMinutes: z.number().int().min(1).max(10080),
  delayAfterCallSeconds: z.number().int().min(0).max(3600),
  maxConsecutiveAttempts: z.number().int().min(1).max(100),
  dailyAttemptLimitPerLead: z.number().int().min(1).max(50).nullable().optional(),
  allowAgentPause: z.boolean(),
  requireTelephonyReady: z.boolean(),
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


export async function getProgressiveViewAction(): Promise<{
  ok: boolean;
  session: ProgressiveSessionView | null;
  gate: ProgressiveGateView | null;
  message?: string;
}> {
  try {
    const actor = await requireUser();
    const [session, gate] = await Promise.all([
      getProgressiveSessionView({ id: actor.id, role: actor.role }),
      getProgressiveGate(),
    ]);
    return { ok: true, session, gate };
  } catch (error) {
    return { ok: false, session: null, gate: null, message: safeMessage(error, "Progressive dialer could not be loaded.") };
  }
}

export async function joinProgressiveAction(campaignId: string): Promise<ActionResult> {
  try {
    const actor = await requireUser();
    const parsed = uuid.safeParse(campaignId);
    if (!parsed.success) return { ok: false, message: "Campaign not found." };
    const meta = await getRequestMeta();
    await joinProgressiveSession({ id: actor.id, role: actor.role }, parsed.data, meta.ipAddress);
    revalidatePath("/dialer");
    return { ok: true, message: "Joined the progressive campaign. Your presence was not changed." };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "Could not join this campaign.") };
  }
}

export async function pauseProgressiveAction(sessionId: string): Promise<ActionResult> {
  try {
    const actor = await requireUser();
    const meta = await getRequestMeta();
    await pauseProgressiveSession({ id: actor.id, role: actor.role }, sessionId, meta.ipAddress);
    revalidatePath("/dialer");
    return { ok: true, message: "Progressive dialing paused." };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "Could not pause.") };
  }
}

export async function resumeProgressiveAction(sessionId: string): Promise<ActionResult> {
  try {
    const actor = await requireUser();
    const meta = await getRequestMeta();
    await resumeProgressiveSession({ id: actor.id, role: actor.role }, sessionId, meta.ipAddress);
    revalidatePath("/dialer");
    return { ok: true, message: "Progressive dialing resumed." };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "Could not resume.") };
  }
}

export async function stopProgressiveAction(sessionId: string): Promise<ActionResult> {
  try {
    const actor = await requireUser();
    const meta = await getRequestMeta();
    await stopProgressiveSession({ id: actor.id, role: actor.role }, sessionId, meta.ipAddress);
    revalidatePath("/dialer");
    return { ok: true, message: "Progressive session stopped." };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "Could not stop the session.") };
  }
}

export async function nextLeadAction(sessionId: string): Promise<ActionResult & { status?: string }> {
  try {
    const actor = await requireUser();
    const meta = await getRequestMeta();
    const result = await advanceSession({ id: actor.id, role: actor.role }, sessionId, meta.ipAddress);
    revalidatePath("/dialer");
    return {
      ok: true,
      status: result.status,
      message:
        result.status === "LEAD_RESERVED"
          ? "Next lead reserved for you."
          : result.status === "WAITING"
            ? "No eligible lead is available right now."
            : "Session status updated.",
    };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "The next lead could not be prepared.") };
  }
}

export async function callReservedLeadAction(
  sessionId: string,
): Promise<ActionResult & { call?: CallView | null; mode?: string }> {
  try {
    const actor = await requireUser();
    const meta = await getRequestMeta();
    const result = await initiateProgressiveCall(
      { id: actor.id, role: actor.role },
      sessionId,
      meta.ipAddress,
    );
    revalidatePath("/dialer");
    if (result.mode === "PREVIEW") {
      return {
        ok: true,
        mode: "PREVIEW",
        call: null,
        message:
          "Automatic calling is off. This lead is preview only — no call was placed. " +
          (result.gate.blockers[0] ?? ""),
      };
    }
    return {
      ok: true,
      mode: "REAL_CALLING",
      call: result.call,
      message: "Exotel accepted the request. Your phone should ring first; this does not mean the call is connected yet.",
    };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "The call could not be placed.") };
  }
}

export async function releaseLeadAction(reservationId: string): Promise<ActionResult> {
  try {
    const actor = await requireUser();
    const meta = await getRequestMeta();
    await releaseReservation({ id: actor.id, role: actor.role }, reservationId, "AGENT_RELEASED", meta.ipAddress);
    revalidatePath("/dialer");
    return { ok: true, message: "Lead released back to the campaign." };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "The lead could not be released.") };
  }
}

export async function completeProgressiveCallAction(
  sessionId: string,
  input: unknown,
): Promise<ActionResult & { call?: CallView }> {
  try {
    const actor = await requireUser();
    const parsed = dispositionSchema.safeParse(input);
    if (!parsed.success) return { ok: false, message: "Invalid disposition." };
    const meta = await getRequestMeta();
    const call = await completeProgressiveCall(
      { id: actor.id, role: actor.role },
      sessionId,
      parsed.data,
      meta.ipAddress,
    );
    revalidatePath("/dialer");
    return { ok: true, call, message: "Outcome saved. You can get the next lead when ready." };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "The outcome could not be saved.") };
  }
}

export async function updateProgressiveConfigAction(input: unknown): Promise<ActionResult> {
  try {
    const actor = await requireUser();
    const parsed = configSchema.safeParse(input);
    if (!parsed.success) return { ok: false, message: "Invalid progressive settings." };
    const meta = await getRequestMeta();
    const { campaignId, ...config } = parsed.data;
    await updateProgressiveConfig(
      { id: actor.id, role: actor.role },
      campaignId,
      { ...config, dailyAttemptLimitPerLead: config.dailyAttemptLimitPerLead ?? null },
      meta.ipAddress,
    );
    revalidatePath(`/campaigns/${campaignId}`);
    return { ok: true, message: "Progressive settings saved." };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "Settings could not be saved.") };
  }
}

export async function pauseExecutionAction(campaignId: string): Promise<ActionResult> {
  try {
    const actor = await requireUser();
    const meta = await getRequestMeta();
    await pauseProgressiveExecution({ id: actor.id, role: actor.role }, campaignId, meta.ipAddress);
    revalidatePath(`/campaigns/${campaignId}`);
    revalidatePath("/dialer");
    return { ok: true, message: "Campaign paused. No new leads will be reserved or called." };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "Campaign could not be paused.") };
  }
}

export async function resumeExecutionAction(campaignId: string): Promise<ActionResult> {
  try {
    const actor = await requireUser();
    const meta = await getRequestMeta();
    await resumeProgressiveExecution({ id: actor.id, role: actor.role }, campaignId, meta.ipAddress);
    revalidatePath(`/campaigns/${campaignId}`);
    revalidatePath("/dialer");
    return { ok: true, message: "Campaign resumed." };
  } catch (error) {
    return { ok: false, message: safeMessage(error, "Campaign could not be resumed.") };
  }
}
