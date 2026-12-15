import { describe, expect, it } from "vitest";

import {
  DEFAULT_RETENTION_DAYS,
  getRecordingConfigStatus,
  isRecordingEnabled,
  retentionExpiresAt,
} from "@/lib/recordings/config";
import { describeRecordingState } from "@/lib/recordings/presentation";
import { createS3Storage } from "@/lib/recordings/s3-storage";
import { recordingStorageKey } from "@/lib/recordings/storage";
import { checkRecordingUrl, hostMatchesAllowlist } from "@/lib/recordings/url";

const storageEnv = {
  EXOTEL_RECORDING_ENABLED: "true",
  RECORDING_STORAGE_PROVIDER: "s3",
  RECORDING_S3_BUCKET: "private-recordings",
  RECORDING_S3_REGION: "ap-south-1",
  RECORDING_S3_ACCESS_KEY_ID: "test-key",
  RECORDING_S3_SECRET_ACCESS_KEY: "test-secret",
  RECORDING_S3_FORCE_PATH_STYLE: "true",
} as unknown as NodeJS.ProcessEnv;

describe("recording configuration", () => {
  it("is off by default and reports storage as not configured", () => {
    const status = getRecordingConfigStatus({} as unknown as NodeJS.ProcessEnv);
    expect(status.enabled).toBe(false);
    expect(status.storageConfigured).toBe(false);
    expect(status.ready).toBe(false);
    expect(status.retentionDays).toBe(DEFAULT_RETENTION_DAYS);
  });

  it("needs both the flag and private storage to be ready", () => {
    expect(isRecordingEnabled({} as unknown as NodeJS.ProcessEnv)).toBe(false);
    expect(isRecordingEnabled(storageEnv)).toBe(true);
    const flagOnly = {
      EXOTEL_RECORDING_ENABLED: "true",
    } as unknown as NodeJS.ProcessEnv;
    expect(isRecordingEnabled(flagOnly)).toBe(false);
  });

  it("computes a retention expiry from the availability time", () => {
    const available = new Date("2026-01-01T00:00:00.000Z");
    const expiry = retentionExpiresAt(available, 90);
    expect(expiry.toISOString()).toBe("2026-04-01T00:00:00.000Z");
  });
});

describe("provider recording URL validation", () => {
  const hosts = ["*.exotel.com", "*.amazonaws.com"];

  it("matches exact hosts and subdomains only", () => {
    expect(hostMatchesAllowlist("s3-ap-southeast-1.amazonaws.com", hosts)).toBe(true);
    expect(hostMatchesAllowlist("api.exotel.com", hosts)).toBe(true);
    expect(hostMatchesAllowlist("evilexample.com", hosts)).toBe(false);
    expect(hostMatchesAllowlist("amazonaws.com.evil.test", hosts)).toBe(false);
  });

  it("accepts a documented temporary S3 link", () => {
    const result = checkRecordingUrl(
      "https://s3-ap-southeast-1.amazonaws.com/recordings/abc123.mp3?Signature=x",
      hosts,
    );
    expect(result.ok).toBe(true);
  });

  it("rejects http, unknown hosts, private hosts and credentials", () => {
    expect(checkRecordingUrl("http://s3.example.com/a.mp3", hosts).ok).toBe(false);
    expect(checkRecordingUrl("https://evil.example.com/a.mp3", hosts).ok).toBe(false);
    expect(checkRecordingUrl("https://127.0.0.1/a.mp3", hosts).ok).toBe(false);
    expect(checkRecordingUrl("https://user:pass@api.exotel.com/a.mp3", hosts).ok).toBe(false);
    expect(checkRecordingUrl(null, hosts).ok).toBe(false);
  });
});

describe("recording storage keys", () => {
  it("builds a server-side key with a sanitised extension", () => {
    expect(
      recordingStorageKey({
        callId: "call-1",
        recordingId: "rec-1",
        extension: "MP3?x=1",
      }),
    ).toBe("recordings/call-1/rec-1.mp3x1");
  });
});

describe("S3 signed URLs", () => {
  const storage = createS3Storage({
    bucket: "private-recordings",
    region: "ap-south-1",
    endpoint: "https://s3.ap-south-1.amazonaws.com",
    accessKeyId: "test-key",
    secretAccessKey: "test-secret",
    forcePathStyle: true,
  });

  it("returns a short-lived URL that carries no secret", async () => {
    const url = await storage.createSignedGetUrl({
      key: "recordings/call-1/rec-1.mp3",
      expiresInSeconds: 300,
      downloadFileName: "call-recording-abc.mp3",
    });
    expect(url.startsWith("https://s3.ap-south-1.amazonaws.com/private-recordings/")).toBe(true);
    expect(url).toContain("X-Amz-Signature=");
    expect(url).toContain("X-Amz-Expires=300");
    expect(url).toContain("response-content-disposition=attachment");
    expect(url).not.toContain("test-secret");
  });

  it("expires the signature in time: a different expiry changes the signature", async () => {
    const a = await storage.createSignedGetUrl({ key: "k", expiresInSeconds: 60 });
    const b = await storage.createSignedGetUrl({ key: "k", expiresInSeconds: 600 });
    expect(a).not.toBe(b);
  });
});

describe("recording state presentation", () => {
  it("covers every documented recording state", () => {
    expect(describeRecordingState("AVAILABLE").playable).toBe(true);
    expect(describeRecordingState("AVAILABLE").downloadable).toBe(true);
    expect(describeRecordingState("PENDING").playable).toBe(false);
    expect(describeRecordingState("PROCESSING").playable).toBe(false);
    expect(describeRecordingState("FAILED", "safe reason").description).toBe("safe reason");
    expect(describeRecordingState("DELETED").label).toBe("Deleted");
    expect(describeRecordingState("EXPIRED").playable).toBe(false);
    expect(describeRecordingState("NOT_AVAILABLE").label).toBe("Not available");
  });
});
