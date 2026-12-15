import { getDialerGate } from "@/lib/services/telephony/manual-call-service";
import { getOrCreateExotelProvider } from "@/lib/services/telephony/telephony-service";
import { getExotelConfigStatus } from "@/lib/telephony/exotel/config";
import { getEffectiveEnv } from "@/lib/settings/effective-env";

export type ProgressiveMode = "PREVIEW" | "REAL_CALLING";

export interface ProgressiveGateView {
  mode: ProgressiveMode;
  /** True only when every real-calling requirement passes. */
  realCallingReady: boolean;
  progressiveEnabled: boolean;
  accountVerified: boolean;
  configured: boolean;
  missingVariables: string[];
  manualCallingEnabled: boolean;
  callerIdConfigured: boolean;
  agentFromConfigured: boolean;
  callbackConfigured: boolean;
  withinCallingWindow: boolean;
  healthCheckOk: boolean;
  /** Plain-language reasons real calling is off. */
  blockers: string[];
}

/**
 * Real automatic calling needs every gate. Anything missing means PREVIEW:
 * leads may be reserved and shown, but the provider is never called.
 * A successful health check and a confirmed real call are separate facts;
 * credentials alone never imply either.
 */
export async function getProgressiveGate(): Promise<ProgressiveGateView> {
  const status = getExotelConfigStatus(await getEffectiveEnv());
  const manual = await getDialerGate();
  const provider = await getOrCreateExotelProvider();
  const healthCheckOk = provider.lastHealthCheckOk === true;

  const blockers: string[] = [];
  if (!status.configured) {
    blockers.push(`Exotel is not configured. Missing: ${status.missing.join(", ")}.`);
  }
  if (!status.manualCallingEnabled) {
    blockers.push("Manual calling is disabled (EXOTEL_MANUAL_CALLING_ENABLED=false).");
  }
  if (!status.progressiveCallingEnabled) {
    blockers.push("Progressive calling is disabled (EXOTEL_PROGRESSIVE_CALLING_ENABLED=false).");
  }
  if (!status.accountCallVerified) {
    blockers.push(
      "The Exotel account has not completed a verified real call (EXOTEL_ACCOUNT_CALL_VERIFIED=false).",
    );
  }
  if (!status.callerIdConfigured) blockers.push("EXOTEL_CALLER_ID is not set.");
  if (!status.agentFromConfigured) blockers.push("EXOTEL_AGENT_FROM_NUMBER is not set.");
  if (status.configured && !healthCheckOk) {
    blockers.push("No successful Exotel health check is recorded.");
  }
  if (!manual.withinCallingWindow) {
    blockers.push("Outside the configured calling window (Asia/Kolkata).");
  }

  const ready = blockers.length === 0;
  return {
    mode: ready ? "REAL_CALLING" : "PREVIEW",
    realCallingReady: ready,
    progressiveEnabled: status.progressiveCallingEnabled,
    accountVerified: status.accountCallVerified,
    configured: status.configured,
    missingVariables: status.missing,
    manualCallingEnabled: status.manualCallingEnabled,
    callerIdConfigured: status.callerIdConfigured,
    agentFromConfigured: status.agentFromConfigured,
    callbackConfigured: manual.callbackConfigured,
    withinCallingWindow: manual.withinCallingWindow,
    healthCheckOk,
    blockers,
  };
}
