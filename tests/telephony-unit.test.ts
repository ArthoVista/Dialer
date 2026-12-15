import { describe, expect, it } from "vitest";

import {
  getExotelConfig,
  getExotelConfigStatus,
} from "@/lib/telephony/exotel/config";
import { providerErrorFromResponse } from "@/lib/telephony/exotel/errors";
import {
  normalizeCallStatus,
  normalizeStatusCallback,
  parseExotelTimestamp,
  recordingRefFromUrl,
} from "@/lib/telephony/exotel/normalizers";
import { verifyWebhookSecret } from "@/lib/telephony/exotel/webhooks";
import { buildExotelStatusCallbackUrl } from "@/lib/telephony/exotel/callbacks";

// Local fixtures use the documented Exotel StatusCallback example shape
// (developer.exotel.com voice-v1 status-callback). They are not real calls.

describe("Exotel config validation", () => {
  it("reports missing variable names without values", () => {
    const status = getExotelConfigStatus({} as unknown as NodeJS.ProcessEnv);
    expect(status.configured).toBe(false);
    expect(status.missing).toEqual([
      "EXOTEL_API_KEY",
      "EXOTEL_API_TOKEN",
      "EXOTEL_ACCOUNT_SID",
    ]);
  });

  it("is configured only when all three core variables exist", () => {
    const env = {
      EXOTEL_API_KEY: "key",
      EXOTEL_API_TOKEN: "token",
      EXOTEL_ACCOUNT_SID: "sid-123",
    } as unknown as NodeJS.ProcessEnv;
    expect(getExotelConfigStatus(env).configured).toBe(true);
    const config = getExotelConfig(env);
    expect(config?.subdomain).toBe("api.exotel.com");
    expect(config?.accountSid).toBe("sid-123");
  });

  it("half-set credentials stay unconfigured", () => {
    const env = { EXOTEL_API_KEY: "key" } as unknown as NodeJS.ProcessEnv;
    expect(getExotelConfig(env)).toBeNull();
    expect(getExotelConfigStatus(env).missing).toContain("EXOTEL_API_TOKEN");
  });
});

describe("Exotel error mapping", () => {
  it("maps 401 to a safe AUTH message without leaking provider text", () => {
    const error = providerErrorFromResponse(
      401,
      JSON.stringify({
        RestException: { Status: 401, Message: "secret detail" },
      }),
    );
    expect(error.code).toBe("AUTH");
    expect(error.message).not.toContain("secret detail");
  });

  it("maps 429 to RATE_LIMITED", () => {
    const error = providerErrorFromResponse(429, "{}");
    expect(error.code).toBe("RATE_LIMITED");
  });
});

describe("status normalization", () => {
  it("maps documented statuses", () => {
    expect(normalizeCallStatus("completed")).toBe("COMPLETED");
    expect(normalizeCallStatus("no-answer")).toBe("NO_ANSWER");
    expect(normalizeCallStatus("busy")).toBe("BUSY");
    expect(normalizeCallStatus("in-progress")).toBe("IN_PROGRESS");
    expect(normalizeCallStatus("something-else")).toBe("UNKNOWN");
  });

  it("parses naive Exotel timestamps as Asia/Kolkata", () => {
    const parsed = parseExotelTimestamp("2024-01-15 14:30:45");
    expect(parsed?.toISOString()).toBe("2024-01-15T09:00:45.000Z");
  });

  it("keeps only the recording file name, never the signed URL", () => {
    expect(
      recordingRefFromUrl(
        "https://s3.example.com/recordings/abc123.mp3?Signature=xyz",
      ),
    ).toBe("abc123.mp3");
  });
});

describe("StatusCallback normalization (documented fixture shape)", () => {
  const terminalFixture = {
    CallSid: "80bfbec2d78bbbf10fb851f4fa165211",
    DateUpdated: "2024-01-15 14:30:45",
    Status: "completed",
    RecordingUrl: "https://s3-ap-southeast-1.amazonaws.com/recordings/abc123.mp3",
    EventType: "terminal",
    DateCreated: "2024-01-15 14:25:10",
    To: "09123456789",
    From: "09876543210",
    StartTime: "2024-01-15 14:25:12",
    EndTime: "2024-01-15 14:30:45",
    ConversationDuration: "320",
    Direction: "outbound-api",
  };

  it("normalizes a terminal payload and builds a stable idempotency key", () => {
    const first = normalizeStatusCallback(terminalFixture);
    const second = normalizeStatusCallback(terminalFixture);
    expect(first.providerCallId).toBe("80bfbec2d78bbbf10fb851f4fa165211");
    expect(first.eventType).toBe("CALL_TERMINAL");
    expect(first.callStatus).toBe("COMPLETED");
    expect(first.durationSeconds).toBe(320);
    expect(first.hasRecording).toBe(true);
    expect(first.providerEventId).toBe(second.providerEventId);
    expect(first.providerEventId).toHaveLength(64);
  });

  it("different update times produce different event ids (not duplicates)", () => {
    const a = normalizeStatusCallback({
      ...terminalFixture,
      Status: "busy",
    });
    const b = normalizeStatusCallback(terminalFixture);
    expect(a.providerEventId).not.toBe(b.providerEventId);
  });

  it("answered events map to CALL_ANSWERED", () => {
    const event = normalizeStatusCallback({
      CallSid: "call-1",
      EventType: "answered",
      Status: "in-progress",
      DateUpdated: "2024-01-15 14:25:30",
    });
    expect(event.eventType).toBe("CALL_ANSWERED");
    expect(event.answeredAt).not.toBeNull();
  });

  it("unknown event types stay UNKNOWN but keep the call id", () => {
    const event = normalizeStatusCallback({
      CallSid: "call-9",
      EventType: "mystery",
      Status: "completed",
      DateUpdated: "2024-01-15 15:00:00",
    });
    expect(event.eventType).toBe("UNKNOWN");
    expect(event.providerCallId).toBe("call-9");
  });
});

describe("Exotel callback URL builder", () => {
  const env = (values: Record<string, string>): NodeJS.ProcessEnv =>
    values as unknown as NodeJS.ProcessEnv;

  it("adds the webhook path to a base URL", () => {
    expect(
      buildExotelStatusCallbackUrl(env({ EXOTEL_WEBHOOK_URL: "https://app.example.com" })),
    ).toBe("https://app.example.com/api/telephony/webhooks/exotel");
  });

  it("does not duplicate a full webhook URL", () => {
    expect(
      buildExotelStatusCallbackUrl(
        env({ EXOTEL_WEBHOOK_URL: "https://app.example.com/api/telephony/webhooks/exotel" }),
      ),
    ).toBe("https://app.example.com/api/telephony/webhooks/exotel");
  });

  it("falls back to the app URL", () => {
    expect(
      buildExotelStatusCallbackUrl(env({ NEXT_PUBLIC_APP_URL: "https://app.example.com/" })),
    ).toBe("https://app.example.com/api/telephony/webhooks/exotel");
  });

  it("adds the shared secret as the token query value", () => {
    const result = buildExotelStatusCallbackUrl(
      env({
        EXOTEL_WEBHOOK_URL: "https://app.example.com",
        EXOTEL_WEBHOOK_SECRET: "shared secret",
      }),
    );
    const url = new URL(result!);
    expect(url.pathname).toBe("/api/telephony/webhooks/exotel");
    expect(url.searchParams.get("token")).toBe("shared secret");
  });

  it("returns null for a missing or invalid URL", () => {
    expect(buildExotelStatusCallbackUrl(env({}))).toBeNull();
    expect(
      buildExotelStatusCallbackUrl(env({ EXOTEL_WEBHOOK_URL: "not a url" })),
    ).toBeNull();
    expect(
      buildExotelStatusCallbackUrl(env({ EXOTEL_WEBHOOK_URL: "ftp://app.example.com" })),
    ).toBeNull();
  });
});

describe("webhook shared-secret verification", () => {
  const url = new URL("https://app.example.com/api/telephony/webhooks/exotel");

  it("passes when no secret is configured (validation is the control)", () => {
    const headers = new Headers();
    expect(verifyWebhookSecret(null, headers, url).ok).toBe(true);
  });

  it("rejects a wrong secret", () => {
    const headers = new Headers({ "x-exotel-webhook-secret": "wrong" });
    expect(verifyWebhookSecret("right-secret", headers, url).ok).toBe(false);
  });

  it("accepts the correct header secret", () => {
    const headers = new Headers({ "x-exotel-webhook-secret": "right-secret" });
    expect(verifyWebhookSecret("right-secret", headers, url).ok).toBe(true);
  });
});
