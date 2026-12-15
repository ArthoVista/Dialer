import type {
  TelephonyCallStatus,
  TelephonyConnectionStatus,
} from "@/lib/generated/prisma/enums";

export type { TelephonyCallStatus, TelephonyConnectionStatus };

/** Provider-agnostic call initiation input. Server-side only. */
export interface InitiateCallInput {
  /** Number dialed first: agent phone (E.164) or SIP URI. */
  from: string;
  /** Customer/test number in E.164 format. */
  to: string;
  /** Owned ExoPhone shown as caller ID, E.164. */
  callerId: string;
  record?: boolean;
  /** HTTPS URL that receives status callbacks. */
  statusCallbackUrl?: string;
  /** Internal metadata echoed back in callbacks (max 128 chars). */
  customField?: string;
}

export interface InitiatedCall {
  providerCallId: string;
  status: TelephonyCallStatus;
}

export interface ProviderCallDetails {
  providerCallId: string;
  status: TelephonyCallStatus;
  startedAt: Date | null;
  endedAt: Date | null;
  durationSeconds: number | null;
  /** Temporary provider URL. Callers must not persist it long-term. */
  recordingUrl: string | null;
}

export interface NormalizedWebhookEvent {
  /** Stable idempotency key built by the provider normalizer. */
  providerEventId: string;
  providerCallId: string | null;
  /** Internal event type, e.g. CALL_TERMINAL, CALL_ANSWERED, UNKNOWN. */
  eventType: string;
  callStatus: TelephonyCallStatus | null;
  startedAt: Date | null;
  answeredAt: Date | null;
  endedAt: Date | null;
  durationSeconds: number | null;
  /** Temporary provider URL. Never stored long-term; existence only. */
  hasRecording: boolean;
  recordingRef: string | null;
}

/**
 * Provider abstraction. A second provider can implement this interface
 * without changing services or routes.
 */
export interface TelephonyProviderAdapter {
  readonly name: "EXOTEL";
  isConfigured(): boolean;
  /** Safe status for display. Never contains secret values. */
  healthCheck(): Promise<{
    ok: boolean;
    status: TelephonyConnectionStatus;
    message: string;
  }>;
  initiateCall(input: InitiateCallInput): Promise<InitiatedCall>;
  getCallDetails(providerCallId: string): Promise<ProviderCallDetails>;
  normalizeWebhook(fields: Record<string, string>): NormalizedWebhookEvent;
  verifyWebhook(request: {
    headers: Headers;
    url: URL;
    /** Effective secret from settings; the adapter falls back to env. */
    secret?: string | null;
  }): { ok: boolean; message: string };
}
