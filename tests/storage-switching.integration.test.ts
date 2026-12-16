import { randomBytes, randomUUID } from "node:crypto";

import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { Actor } from "@/lib/auth/authorization";
import { hashPassword } from "@/lib/auth/password";
import { db } from "@/lib/db";
import type { PrivateRecordingStorage } from "@/lib/recordings/storage";
import { invalidateSettingsCache } from "@/lib/settings/effective-env";
import { resetRecordingStorageCache } from "@/lib/recordings/s3-storage";
import type { ProviderCallDetails } from "@/lib/telephony/types";
import { processRecording } from "@/lib/services/recordings/ingest-service";
import { getRecordingAccess } from "@/lib/services/recordings/recording-service";
import { purgeExpiredRecordings } from "@/lib/services/recordings/retention-service";
import { updateTelephonySettings } from "@/lib/services/settings/telephony-settings-service";
import { getOrCreateExotelProvider } from "@/lib/services/telephony";

// Mocked HTTP only: no real cloud provider is contacted.

const hasTestDatabase = Boolean(process.env.TEST_DATABASE_URL);
const maybe = hasTestDatabase ? it : it.skip;
const suffix = `${Date.now()}-${randomUUID().slice(0, 8)}`;
const ACCOUNT_ID = "0123456789abcdef0123456789abcdef";

const originalEnv = { ...process.env };
const createdUserIds: string[] = [];
const createdCallIds: string[] = [];
let passwordHash: string;
let providerId: string;
let agent: Actor;
let superAdmin: Actor;

const S3_ENV = {
  RECORDING_S3_BUCKET: "old-s3-bucket",
  RECORDING_S3_REGION: "ap-south-1",
  RECORDING_S3_ACCESS_KEY_ID: "aws-key",
  RECORDING_S3_SECRET_ACCESS_KEY: "aws-secret",
};
const R2_ENV = {
  RECORDING_R2_ACCOUNT_ID: ACCOUNT_ID,
  RECORDING_R2_BUCKET: "new-r2-bucket",
  RECORDING_R2_ACCESS_KEY_ID: "r2-key",
  RECORDING_R2_SECRET_ACCESS_KEY: "r2-secret",
};
const B2_ENV = {
  RECORDING_B2_REGION: "us-west-004",
  RECORDING_B2_BUCKET: "b2-bucket",
  RECORDING_B2_KEY_ID: "b2-key",
  RECORDING_B2_APPLICATION_KEY: "b2-app-key",
};
const WASABI_ENV = {
  RECORDING_WASABI_REGION: "ap-southeast-1",
  RECORDING_WASABI_BUCKET: "wasabi-bucket",
  RECORDING_WASABI_ACCESS_KEY_ID: "wasabi-key",
  RECORDING_WASABI_SECRET_ACCESS_KEY: "wasabi-secret",
};

function clearRecordingEnv(): void {
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("RECORDING_") || key.startsWith("EXOTEL_RECORDING")) {
      delete process.env[key];
    }
  }
  invalidateSettingsCache();
  resetRecordingStorageCache();
}

function setRecordingEnv(values: Record<string, string>): void {
  clearRecordingEnv();
  for (const [key, value] of Object.entries(values)) process.env[key] = value;
  invalidateSettingsCache();
  resetRecordingStorageCache();
}

function recordingUrl(): string {
  return `https://s3-ap-southeast-1.amazonaws.com/recordings/${suffix}-${randomUUID()}.mp3`;
}

function providerReturning(url: string | null) {
  return {
    async getCallDetails(providerCallId: string): Promise<ProviderCallDetails> {
      return {
        providerCallId,
        status: "COMPLETED",
        startedAt: null,
        endedAt: null,
        durationSeconds: 12,
        recordingUrl: url,
      };
    },
  };
}

const fetchAudioOk = async (): Promise<Response> =>
  new Response(new Uint8Array([1, 2, 3, 4]), {
    status: 200,
    headers: { "content-type": "audio/mpeg", "content-length": "4" },
  });

async function makeCall() {
  const call = await db.telephonyCall.create({
    data: {
      providerId,
      providerCallId: `switch-${randomUUID()}`,
      agentId: agent.id,
      initiatedById: agent.id,
      direction: "OUTBOUND",
      status: "COMPLETED",
      isTestCall: false,
      startedAt: new Date(),
      endedAt: new Date(),
    },
  });
  createdCallIds.push(call.id);
  return call;
}

async function makeRecording(
  callId: string,
  overrides: Record<string, unknown> = {},
) {
  return db.callRecording.create({
    data: {
      callId,
      providerRef: `ref-${randomUUID()}.mp3`,
      status: "PENDING",
      ...overrides,
    },
  });
}

function headOkFetch() {
  return vi.fn(async (_input: unknown, init?: RequestInit) => {
    const method = (init?.method ?? "GET").toUpperCase();
    if (method === "HEAD") {
      return new Response(null, {
        status: 200,
        headers: { "content-length": "4" },
      });
    }
    return new Response(null, { status: 204 });
  });
}

beforeAll(async () => {
  if (!hasTestDatabase) return;
  passwordHash = await hashPassword("Switching!Pass2026");
  providerId = (await getOrCreateExotelProvider()).id;

  const agentUser = await db.user.create({
    data: {
      name: `Switch Agent ${suffix}`,
      email: `switch-agent-${suffix}@storage.test`,
      passwordHash,
      phone: "+919000000020",
      role: "AGENT",
      isActive: true,
    },
  });
  createdUserIds.push(agentUser.id);
  agent = { id: agentUser.id, role: "AGENT" };

  const superUser = await db.user.create({
    data: {
      name: `Switch Super ${suffix}`,
      email: `switch-super-${suffix}@storage.test`,
      passwordHash,
      phone: "+919000000021",
      role: "SUPER_ADMIN",
      isActive: true,
    },
  });
  createdUserIds.push(superUser.id);
  superAdmin = { id: superUser.id, role: "SUPER_ADMIN" };
});

beforeEach(async () => {
  if (!hasTestDatabase) return;
  clearRecordingEnv();
  await db.telephonySetting.deleteMany({});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

afterAll(async () => {
  if (!hasTestDatabase) return;
  await db.callRecording.deleteMany({
    where: { call: { id: { in: createdCallIds } } },
  });
  await db.telephonyWebhookEvent.deleteMany({
    where: { callId: { in: createdCallIds } },
  });
  await db.telephonyCall.deleteMany({ where: { id: { in: createdCallIds } } });
  await db.agentPresence.deleteMany({
    where: { userId: { in: createdUserIds } },
  });
  await db.telephonySetting.deleteMany({});
  await db.auditLog.deleteMany({
    where: { actorId: { in: createdUserIds } },
  });
  await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
  process.env = { ...originalEnv };
});

describe("provider switching keeps existing recordings intact", () => {
  maybe("an S3 recording remains playable after selecting R2 for new recordings", async () => {
    setRecordingEnv({
      ...S3_ENV,
      ...R2_ENV,
      RECORDING_STORAGE_PROVIDER: "r2",
    });
    const fetchMock = headOkFetch();
    vi.stubGlobal("fetch", fetchMock);

    const call = await makeCall();
    const key = `recordings/${call.id}/old-s3-recording.mp3`;
    const recording = await makeRecording(call.id, {
      status: "AVAILABLE",
      storageProvider: "s3",
      storageKey: key,
      mimeType: "audio/mpeg",
      availableAt: new Date(),
    });

    const access = await getRecordingAccess(agent, recording.id, "play", null);
    expect(access.url).toContain("old-s3-bucket.s3.ap-south-1.amazonaws.com");
    expect(access.url).not.toContain("r2.cloudflarestorage.com");

    const requested = fetchMock.mock.calls[0]?.[0] as string;
    expect(requested).toContain("old-s3-bucket");
    expect(requested).not.toContain("new-r2-bucket");
  });

  maybe("new recordings use the newly selected provider (R2)", async () => {
    setRecordingEnv({
      ...S3_ENV,
      ...R2_ENV,
      RECORDING_STORAGE_PROVIDER: "r2",
      EXOTEL_RECORDING_ENABLED: "true",
    });

    const objects = new Set<string>();
    const hosts: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: unknown, init?: RequestInit) => {
        const method = (init?.method ?? "GET").toUpperCase();
        const url = new URL(String(input));
        hosts.push(url.host);
        if (method === "PUT") {
          objects.add(url.pathname);
          return new Response(null, { status: 200 });
        }
        if (method === "HEAD") {
          return new Response(null, {
            status: objects.has(url.pathname) ? 200 : 404,
            headers: { "content-length": "4" },
          });
        }
        return new Response(null, { status: 204 });
      }),
    );

    const call = await makeCall();
    const recording = await makeRecording(call.id);
    const result = await processRecording(recording.id, {
      provider: providerReturning(recordingUrl()),
      fetchImpl: fetchAudioOk,
    });

    expect(result.outcome).toBe("AVAILABLE");
    const stored = await db.callRecording.findUniqueOrThrow({
      where: { id: recording.id },
    });
    expect(stored.storageProvider).toBe("r2");
    expect(stored.storageKey).toContain(`recordings/${call.id}/${recording.id}`);
    expect(hosts.some((host) => host.endsWith(".r2.cloudflarestorage.com"))).toBe(true);
    expect(hosts.every((host) => !host.includes("amazonaws.com"))).toBe(true);
  });

  maybe("ingest keeps a row PROCESSING when HEAD verification fails", async () => {
    setRecordingEnv({
      ...R2_ENV,
      RECORDING_STORAGE_PROVIDER: "r2",
      EXOTEL_RECORDING_ENABLED: "true",
    });
    const call = await makeCall();
    const recording = await makeRecording(call.id);
    const storage: PrivateRecordingStorage = {
      provider: "r2",
      async putObject() {},
      async deleteObject() {},
      async headObject() {
        return { exists: false, size: null };
      },
      async createSignedGetUrl() {
        return "https://example.test/signed";
      },
    };

    const result = await processRecording(recording.id, {
      provider: providerReturning(recordingUrl()),
      fetchImpl: fetchAudioOk,
      storage,
    });
    expect(result.outcome).toBe("RETRY");
    const stored = await db.callRecording.findUniqueOrThrow({
      where: { id: recording.id },
    });
    expect(stored.status).toBe("PROCESSING");
    expect(stored.storageKey).toBeNull();
  });

  maybe("an existing Wasabi recording remains accessible after switching to R2", async () => {
    setRecordingEnv({
      ...R2_ENV,
      ...WASABI_ENV,
      RECORDING_STORAGE_PROVIDER: "r2",
    });
    vi.stubGlobal("fetch", headOkFetch());

    const call = await makeCall();
    const recording = await makeRecording(call.id, {
      status: "AVAILABLE",
      storageProvider: "wasabi",
      storageKey: `recordings/${call.id}/wasabi-recording.mp3`,
      mimeType: "audio/mpeg",
      availableAt: new Date(),
    });

    const access = await getRecordingAccess(agent, recording.id, "play", null);
    expect(access.url).toContain("s3.ap-southeast-1.wasabisys.com");
    expect(access.url).toContain("/wasabi-bucket/");
    expect(access.url).not.toContain("r2.cloudflarestorage.com");
  });

  maybe("an existing B2 recording is deleted through B2 during retention", async () => {
    setRecordingEnv({
      ...R2_ENV,
      ...B2_ENV,
      RECORDING_STORAGE_PROVIDER: "r2",
    });
    const deletedHosts: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: unknown, init?: RequestInit) => {
        const method = (init?.method ?? "GET").toUpperCase();
        if (method === "DELETE") deletedHosts.push(new URL(String(input)).host);
        return new Response(null, { status: 204 });
      }),
    );

    const call = await makeCall();
    const recording = await makeRecording(call.id, {
      status: "AVAILABLE",
      storageProvider: "backblaze",
      storageKey: `recordings/${call.id}/b2-recording.mp3`,
      availableAt: new Date("2025-01-01T00:00:00.000Z"),
      retentionExpiresAt: new Date("2025-04-01T00:00:00.000Z"),
    });

    const report = await purgeExpiredRecordings(new Date("2026-01-01T00:00:00.000Z"));
    expect(report.purged).toBeGreaterThanOrEqual(1);
    expect(deletedHosts).toContain("s3.us-west-004.backblazeb2.com");
    expect(deletedHosts.every((host) => !host.includes("r2.cloudflarestorage.com"))).toBe(true);
    const stored = await db.callRecording.findUniqueOrThrow({
      where: { id: recording.id },
    });
    expect(stored.status).toBe("DELETED");
  });

  maybe("missing old-provider configuration fails safely instead of using the new provider", async () => {
    // Active provider is R2. B2 credentials are missing for the old row.
    setRecordingEnv({
      ...R2_ENV,
      RECORDING_STORAGE_PROVIDER: "r2",
    });
    const fetched: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: unknown) => {
        fetched.push(String(input));
        return new Response(null, { status: 200 });
      }),
    );

    const call = await makeCall();
    const playable = await makeRecording(call.id, {
      status: "AVAILABLE",
      storageProvider: "backblaze",
      storageKey: `recordings/${call.id}/b2-only.mp3`,
      availableAt: new Date(),
      retentionExpiresAt: new Date("2030-01-01T00:00:00.000Z"),
    });

    await expect(
      getRecordingAccess(agent, playable.id, "play", null),
    ).rejects.toMatchObject({
      code: "INVALID",
      message: expect.stringContaining("Backblaze B2"),
    });
    expect(fetched).toHaveLength(0);
    const stillThere = await db.callRecording.findUniqueOrThrow({
      where: { id: playable.id },
    });
    expect(stillThere.status).toBe("AVAILABLE");

    const expired = await makeRecording(call.id, {
      status: "AVAILABLE",
      storageProvider: "backblaze",
      storageKey: `recordings/${call.id}/b2-expired.mp3`,
      availableAt: new Date("2025-01-01T00:00:00.000Z"),
      retentionExpiresAt: new Date("2025-04-01T00:00:00.000Z"),
    });
    const report = await purgeExpiredRecordings(
      new Date("2026-01-01T00:00:00.000Z"),
    );
    expect(report.failed).toBeGreaterThanOrEqual(1);
    expect(fetched).toHaveLength(0);
    const kept = await db.callRecording.findUniqueOrThrow({
      where: { id: expired.id },
    });
    expect(kept.status).toBe("AVAILABLE");
    expect(kept.failureReason).toContain("missing");
  });

  maybe("a storage delete failure never marks the recording DELETED", async () => {
    setRecordingEnv({
      ...R2_ENV,
      RECORDING_STORAGE_PROVIDER: "r2",
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 403 })));

    const call = await makeCall();
    const recording = await makeRecording(call.id, {
      status: "AVAILABLE",
      storageProvider: "r2",
      storageKey: `recordings/${call.id}/delete-fails.mp3`,
      availableAt: new Date("2025-01-01T00:00:00.000Z"),
      retentionExpiresAt: new Date("2025-04-01T00:00:00.000Z"),
    });

    const report = await purgeExpiredRecordings(
      new Date("2026-01-01T00:00:00.000Z"),
    );
    expect(report.failed).toBeGreaterThanOrEqual(1);
    const stored = await db.callRecording.findUniqueOrThrow({
      where: { id: recording.id },
    });
    expect(stored.status).toBe("AVAILABLE");
    expect(stored.deletedAt).toBeNull();
    expect(stored.failureReason).toContain("retry");
  });

  maybe("changing the storage provider voids verification and the last test result", async () => {
    clearRecordingEnv();
    process.env.SETTINGS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
    invalidateSettingsCache();

    await updateTelephonySettings(superAdmin, {
      values: {
        storageProvider: "s3",
        s3Bucket: "provider-switch-bucket",
        s3Region: "ap-south-1",
        s3AccessKeyId: "switch-access-key",
        s3SecretAccessKey: "switch-secret-key",
      },
    });
    const previousTestAt = new Date().toISOString();
    for (const [key, value] of [
      ["storageVerifiedAt", previousTestAt],
      ["storageLastTestAt", previousTestAt],
      ["storageLastTestOk", "true"],
      ["storageLastTestMessage", "ok"],
      ["realTestVerified", "true"],
    ] as const) {
      await db.telephonySetting.upsert({
        where: { group_key: { group: "RECORDING", key } },
        update: { value },
        create: { group: "RECORDING", key, value, isSecret: false },
      });
    }
    invalidateSettingsCache();

    await updateTelephonySettings(superAdmin, {
      values: { storageProvider: "r2" },
    });

    const rows = await db.telephonySetting.findMany({
      where: {
        key: {
          in: [
            "storageVerifiedAt",
            "storageLastTestAt",
            "storageLastTestOk",
            "storageLastTestMessage",
            "realTestVerified",
          ],
        },
      },
    });
    const byKey = new Map(rows.map((row) => [row.key, row.value]));
    expect(byKey.get("storageVerifiedAt") ?? null).toBeNull();
    expect(byKey.get("storageLastTestAt") ?? null).toBeNull();
    expect(byKey.get("storageLastTestOk") ?? null).toBeNull();
    expect(byKey.get("storageLastTestMessage") ?? null).toBeNull();
    expect(byKey.get("realTestVerified")).toBe("false");

    // Existing S3 configuration rows were not rewritten.
    const s3Bucket = await db.telephonySetting.findUnique({
      where: { group_key: { group: "STORAGE", key: "s3Bucket" } },
    });
    expect(s3Bucket?.value).toBe("provider-switch-bucket");
  });
});
