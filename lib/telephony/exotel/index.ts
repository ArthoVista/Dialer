import type { TelephonyProviderAdapter } from "../types";
import { getEffectiveEnv } from "@/lib/settings/effective-env";
import { getExotelConfigStatus } from "./config";
import {
  exotelGetCallDetails,
  exotelHealthCheck,
  exotelInitiateCall,
} from "./client";
import { normalizeStatusCallback } from "./normalizers";
import { verifyWebhookSecret } from "./webhooks";

export const exotelAdapter: TelephonyProviderAdapter = {
  name: "EXOTEL",

  isConfigured() {
    return getExotelConfigStatus().configured;
  },

  async healthCheck() {
    const env = await getEffectiveEnv();
    if (!getExotelConfigStatus(env).configured) {
      return {
        ok: false,
        status: "NOT_CONFIGURED",
        message: "Exotel credentials are not configured on this server.",
      };
    }
    const result = await exotelHealthCheck();
    return {
      ok: result.ok,
      status: result.ok ? "DISCONNECTED" : "ERROR",
      message: result.message,
    };
  },

  initiateCall(input) {
    return exotelInitiateCall(input);
  },

  getCallDetails(providerCallId) {
    return exotelGetCallDetails(providerCallId);
  },

  normalizeWebhook(fields) {
    return normalizeStatusCallback(fields);
  },

  verifyWebhook({ headers, url, secret }) {
    const effective =
      secret ?? process.env.EXOTEL_WEBHOOK_SECRET?.trim() ?? null;
    return verifyWebhookSecret(effective, headers, url);
  },
};
