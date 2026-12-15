import type {
  InitiateCallInput,
  InitiatedCall,
  ProviderCallDetails,
} from "../types";
import { getEffectiveEnv } from "@/lib/settings/effective-env";
import { basicAuthHeader } from "./auth";
import { getExotelConfig, type ExotelConfigValues } from "./config";
import { ProviderError, providerErrorFromResponse } from "./errors";
import {
  normalizeCallStatus,
  parseExotelTimestamp,
  recordingRefFromUrl,
} from "./normalizers";

const REQUEST_TIMEOUT_MS = 15000;

async function exotelFetch(
  config: ExotelConfigValues,
  path: string,
  init: RequestInit,
): Promise<{ status: number; text: string }> {
  let response: Response;
  try {
    response = await fetch(
      `https://${config.subdomain}${path}`,
      {
        ...init,
        headers: {
          Authorization: basicAuthHeader(config.apiKey, config.apiToken),
          ...(init.headers ?? {}),
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    );
  } catch {
    throw new ProviderError(
      "UPSTREAM",
      "Could not reach Exotel. Check the network and try again.",
    );
  }
  return { status: response.status, text: await response.text() };
}

function parseJson(text: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(text) as unknown;
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * Health check: authenticated list read, exactly as Exotel documents for
 * credential testing (GET /v1/Accounts/{sid}/Calls.json). An empty list
 * with HTTP 200 proves the credentials, SID, and region are valid.
 */
export async function exotelHealthCheck(): Promise<{
  ok: boolean;
  message: string;
}> {
  const config = getExotelConfig(await getEffectiveEnv());
  if (!config) {
    return {
      ok: false,
      message: "Exotel credentials are not configured on this server.",
    };
  }

  try {
    const { status, text } = await exotelFetch(
      config,
      `/v1/Accounts/${encodeURIComponent(config.accountSid)}/Calls.json?PageSize=1`,
      { method: "GET" },
    );
    if (status >= 200 && status < 300) {
      return { ok: true, message: "Exotel accepted the credentials." };
    }
    const error = providerErrorFromResponse(status, text);
    return { ok: false, message: error.message };
  } catch (error) {
    if (error instanceof ProviderError) {
      return { ok: false, message: error.message };
    }
    return { ok: false, message: "Exotel health check failed." };
  }
}

/**
 * Voice v1 Connect Two Numbers.
 * POST /v1/Accounts/{account_sid}/Calls/connect (form-encoded).
 */
export async function exotelInitiateCall(
  input: InitiateCallInput,
): Promise<InitiatedCall> {
  const config = getExotelConfig(await getEffectiveEnv());
  if (!config) {
    throw new ProviderError(
      "NOT_CONFIGURED",
      "Exotel credentials are not configured on this server.",
    );
  }

  const form = new URLSearchParams();
  form.set("From", input.from);
  form.set("To", input.to);
  form.set("CallerId", input.callerId);
  if (input.record) form.set("Record", "true");
  if (input.statusCallbackUrl) {
    form.set("StatusCallback", input.statusCallbackUrl);
    form.set("StatusCallbackEvents[0]", "terminal");
    form.set("StatusCallbackEvents[1]", "answered");
    form.set("StatusCallbackContentType", "application/json");
  }
  if (input.customField) form.set("CustomField", input.customField.slice(0, 128));

  const { status, text } = await exotelFetch(
    config,
    `/v1/Accounts/${encodeURIComponent(config.accountSid)}/Calls/connect`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    },
  );

  if (status < 200 || status >= 300) {
    throw providerErrorFromResponse(status, text);
  }

  const parsed = parseJson(text);
  const call = (parsed.Call ?? {}) as Record<string, unknown>;
  const sid = asString(call.Sid);
  if (!sid) {
    throw new ProviderError(
      "UPSTREAM",
      "Exotel accepted the request but returned no call ID.",
      status,
    );
  }

  return {
    providerCallId: sid,
    status: normalizeCallStatus(asString(call.Status)),
  };
}

/**
 * Voice v1 Call Details for one call.
 * GET /v1/Accounts/{account_sid}/Calls/{call_sid}?details=true
 */
export async function exotelGetCallDetails(
  providerCallId: string,
): Promise<ProviderCallDetails> {
  const config = getExotelConfig(await getEffectiveEnv());
  if (!config) {
    throw new ProviderError(
      "NOT_CONFIGURED",
      "Exotel credentials are not configured on this server.",
    );
  }

  const { status, text } = await exotelFetch(
    config,
    `/v1/Accounts/${encodeURIComponent(config.accountSid)}/Calls/${encodeURIComponent(providerCallId)}.json?details=true`,
    { method: "GET" },
  );

  if (status < 200 || status >= 300) {
    throw providerErrorFromResponse(status, text);
  }

  const parsed = parseJson(text);
  const call = (parsed.Call ?? {}) as Record<string, unknown>;
  const durationRaw = call.Duration;
  const durationSeconds =
    typeof durationRaw === "string" || typeof durationRaw === "number"
      ? Number.parseInt(String(durationRaw), 10)
      : null;

  return {
    providerCallId,
    status: normalizeCallStatus(asString(call.Status)),
    startedAt: parseExotelTimestamp(asString(call.StartTime)),
    endedAt: parseExotelTimestamp(asString(call.EndTime)),
    durationSeconds:
      durationSeconds != null && Number.isFinite(durationSeconds)
        ? durationSeconds
        : null,
    recordingUrl: asString(call.RecordingUrl),
  };
}

export { recordingRefFromUrl };
