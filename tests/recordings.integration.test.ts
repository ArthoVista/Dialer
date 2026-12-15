import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hashPassword } from "@/lib/auth/password";
import type { Actor } from "@/lib/auth/authorization";
import { db } from "@/lib/db";
import { normalizeStatusCallback } from "@/lib/telephony/exotel/normalizers";
import type { ProviderCallDetails } from "@/lib/telephony/types";
import type { PrivateRecordingStorage } from "@/lib/recordings/storage";
import {
  processRecording,
  type RecordingIngestDeps,
} from "@/lib/services/recordings/ingest-service";
import { purgeExpiredRecordings } from "@/lib/services/recordings/retention-service";
import { getRecordingAccess } from "@/lib/services/recordings/recording-service";
import { getOrCreateExotelProvider, processExotelWebhook } from "@/lib/services/telephony";
import type { Role } from "@/lib/roles";

// Mocked provider + memory storage. No real calls, no real S3.

const hasTestDatabase = Boolean(process.env.TEST_DATABASE_URL);
const maybe = hasTestDatabase ? it : it.skip;
const suffix = `${Date.now()}-${randomUUID().slice(0, 8)}`;

let passwordHash: string;
const createdUserIds: string[] = [];
const createdTeamIds: string[] = [];
const createdCallIds: string[] = [];
let providerId: string;

let superAdmin: Actor;
let admin: Actor;
let manager: Actor;
let agentA: Actor;
let agentB: Actor;

function recordingUrl(extension = "mp3"): string {
  return `https://s3-ap-southeast-1.amazonaws.com/recordings/${suffix}-${randomUUID()}.${extension}`;
}

function memoryStorage(): PrivateRecordingStorage & {
  objects: Map<string, { bytes: Uint8Array; contentType: string }>;
  deleted: string[];
  failPut: boolean;
  failDelete: boolean;
} {
  const objects = new Map<string, { bytes: Uint8Array; contentType: string }>();
  const state = {
    objects,
    deleted: [] as string[],
    failPut: false,
    failDelete: false,
  };
  return {
    provider: "s3",
    objects,
    get deleted() {
      return state.deleted;
    },
    get failPut() {
      return state.failPut;
    },
    set failPut(value: boolean) {
      state.failPut = value;
    },
    get failDelete() {
      return state.failDelete;
    },
    set failDelete(value: boolean) {
      state.failDelete = value;
    },
    async putObject({ key, bytes, contentType }) {
      if (state.failPut) throw new Error("upload failed");
      objects.set(key, { bytes, contentType });
    },
    async deleteObject(key) {
      if (state.failDelete) throw new Error("delete failed");
      state.deleted.push(key);
      objects.delete(key);
    },
    async headObject(key) {
      const found = objects.get(key);
      return { exists: Boolean(found), size: found ? found.bytes.byteLength : null };
    },
    async createSignedGetUrl({ key, expiresInSeconds, downloadFileName }) {
      const base = `https://storage.test/${key}?expires=${expiresInSeconds}`;
      return downloadFileName ? `${base}&name=${downloadFileName}` : base;
    },
  };
}

function providerReturning(url: string | null) {
  return {
    async getCallDetails(providerCallId: string): Promise<ProviderCallDetails> {
      return {
        providerCallId,
        status: "COMPLETED",
        startedAt: null,
        endedAt: null,
        durationSeconds: 42,
        recordingUrl: url,
      };
    },
  };
}

const fetchOk =
  (body = new Uint8Array([1, 2, 3, 4]), contentType = "audio/mpeg") =>
  async (): Promise<Response> =>
    new Response(body, {
      status: 200,
      headers: { "content-type": contentType, "content-length": String(body.byteLength) },
    });

async function makeUser(name: string, role: Role): Promise<Actor> {
  const user = await db.user.create({
    data: {
      name: `${name} ${suffix}`,
      email: `${name.toLowerCase()}-${suffix}@recording.test`,
      passwordHash,
      phone: "+919000000001",
      role,
      isActive: true,
    },
  });
  createdUserIds.push(user.id);
  return { id: user.id, role };
}

async function makeCall(
  agent: Actor | null,
  providerCallId = `rec-${randomUUID()}`,
  status: "QUEUED" | "COMPLETED" = "COMPLETED",
) {
  const call = await db.telephonyCall.create({
    data: {
      providerId,
      providerCallId,
      agentId: agent?.id ?? null,
      initiatedById: agent?.id ?? null,
      direction: "OUTBOUND",
      status,
      isTestCall: false,
      startedAt: new Date(),
      endedAt: new Date(),
    },
  });
  createdCallIds.push(call.id);
  return call;
}

async function makeRecording(callId: string, overrides: Record<string, unknown> = {}) {
  return db.callRecording.create({
    data: {
      callId,
      providerRef: `ref-${randomUUID()}.mp3`,
      status: "PENDING",
      ...overrides,
    },
  });
}

beforeAll(async () => {
  if (!hasTestDatabase) return;
  process.env.EXOTEL_RECORDING_ENABLED = "true";
  process.env.RECORDING_STORAGE_PROVIDER = "s3";
  process.env.RECORDING_S3_BUCKET = "private-recordings";
  process.env.RECORDING_S3_REGION = "ap-south-1";
  process.env.RECORDING_S3_ACCESS_KEY_ID = "test-key";
  process.env.RECORDING_S3_SECRET_ACCESS_KEY = "test-secret";
  process.env.RECORDING_RETENTION_DAYS = "90";

  passwordHash = await hashPassword("Recordings!Pass2026");
  providerId = (await getOrCreateExotelProvider()).id;

  superAdmin = await makeUser("RecSuper", "SUPER_ADMIN");
  admin = await makeUser("RecAdmin", "ADMIN");
  manager = await makeUser("RecManager", "MANAGER");
  agentA = await makeUser("RecAgentA", "AGENT");
  agentB = await makeUser("RecAgentB", "AGENT");

  const team = await db.team.create({
    data: { name: `Recording Team ${suffix}`, managerId: manager.id, isActive: true },
  });
  createdTeamIds.push(team.id);
  await db.teamMember.createMany({
    data: [
      { teamId: team.id, userId: agentA.id },
      { teamId: team.id, userId: agentB.id },
    ],
  });
});

afterAll(async () => {
  if (!hasTestDatabase) return;
  await db.callRecording.deleteMany({
    where: { call: { id: { in: createdCallIds } } },
  });
  // Delete only this file's events: other suites run in parallel and share
  // the provider row.
  await db.telephonyWebhookEvent.deleteMany({
    where: { callId: { in: createdCallIds } },
  });
  await db.telephonyCall.deleteMany({ where: { id: { in: createdCallIds } } });
  await db.agentPresence.deleteMany({ where: { userId: { in: createdUserIds } } });
  await db.teamMember.deleteMany({ where: { teamId: { in: createdTeamIds } } });
  await db.team.deleteMany({ where: { id: { in: createdTeamIds } } });
  await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

describe("recording ingestion with a mocked provider and storage", () => {
  maybe("stores a verified recording and marks it AVAILABLE", async () => {
    const call = await makeCall(agentA);
    const recording = await makeRecording(call.id);
    const storage = memoryStorage();
    const deps: RecordingIngestDeps = {
      provider: providerReturning(recordingUrl()),
      storage,
      fetchImpl: fetchOk(),
    };

    const result = await processRecording(recording.id, deps);
    expect(result.outcome).toBe("AVAILABLE");

    const stored = await db.callRecording.findUniqueOrThrow({ where: { id: recording.id } });
    expect(stored.status).toBe("AVAILABLE");
    expect(stored.storageKey).toContain(`recordings/${call.id}/${recording.id}`);
    expect(stored.fileSizeBytes).toBe(4);
    expect(stored.mimeType).toBe("audio/mpeg");
    expect(stored.retentionExpiresAt).not.toBeNull();
    expect(storage.objects.size).toBe(1);

    // A second pass must not duplicate or re-upload.
    const again = await processRecording(recording.id, deps);
    expect(again.outcome).toBe("SKIPPED");
  });

  maybe("keeps PROCESSING when the provider is delayed, then succeeds", async () => {
    const call = await makeCall(agentA);
    const recording = await makeRecording(call.id);
    const storage = memoryStorage();
    let clock = new Date("2026-02-01T10:00:00.000Z");

    const delayed = await processRecording(recording.id, {
      provider: providerReturning(null),
      storage,
      now: () => clock,
    });
    expect(delayed.outcome).toBe("RETRY");
    const pendingRow = await db.callRecording.findUniqueOrThrow({ where: { id: recording.id } });
    expect(pendingRow.status).toBe("PROCESSING");
    expect(pendingRow.retrievalAttempts).toBe(1);

    clock = new Date(clock.getTime() + 61_000);
    const ready = await processRecording(recording.id, {
      provider: providerReturning(recordingUrl()),
      storage,
      fetchImpl: fetchOk(),
      now: () => clock,
    });
    expect(ready.outcome).toBe("AVAILABLE");
  });

  maybe("fails after the retry budget and records a safe reason", async () => {
    const call = await makeCall(agentA);
    const recording = await makeRecording(call.id, { retrievalAttempts: 4, status: "PROCESSING" });
    const result = await processRecording(recording.id, {
      provider: providerReturning(null),
      storage: memoryStorage(),
      now: () => new Date("2026-03-01T00:00:00.000Z"),
    });
    expect(result.outcome).toBe("FAILED");
    const stored = await db.callRecording.findUniqueOrThrow({ where: { id: recording.id } });
    expect(stored.status).toBe("FAILED");
    expect(stored.failureReason).toBeTruthy();
    expect(stored.failureReason).not.toContain("http");
  });

  maybe("rejects a provider URL that is not allowlisted", async () => {
    const call = await makeCall(agentA);
    const recording = await makeRecording(call.id);
    const result = await processRecording(recording.id, {
      provider: providerReturning("https://evil.example.com/steal.mp3"),
      storage: memoryStorage(),
      fetchImpl: fetchOk(),
    });
    expect(result.outcome).toBe("FAILED");
    const stored = await db.callRecording.findUniqueOrThrow({ where: { id: recording.id } });
    expect(stored.status).toBe("FAILED");
  });

  maybe("keeps the row retryable when the upload fails", async () => {
    const call = await makeCall(agentA);
    const recording = await makeRecording(call.id);
    const storage = memoryStorage();
    storage.failPut = true;
    const result = await processRecording(recording.id, {
      provider: providerReturning(recordingUrl()),
      storage,
      fetchImpl: fetchOk(),
    });
    expect(result.outcome).toBe("RETRY");
    const stored = await db.callRecording.findUniqueOrThrow({ where: { id: recording.id } });
    expect(stored.status).toBe("PROCESSING");
    expect(stored.storageKey).toBeNull();
  });

  maybe("reports NOT_AVAILABLE when storage is not configured", async () => {
    const call = await makeCall(agentA);
    const recording = await makeRecording(call.id);
    const result = await processRecording(recording.id, {
      provider: providerReturning(recordingUrl()),
      storage: null,
    });
    expect(result.outcome).toBe("NOT_AVAILABLE");
    const stored = await db.callRecording.findUniqueOrThrow({ where: { id: recording.id } });
    expect(stored.status).toBe("NOT_AVAILABLE");
  });
});

describe("webhook recording idempotency", () => {
  maybe("a duplicate callback creates exactly one recording row", async () => {
    const providerCallId = `wh-${randomUUID()}`;
    const call = await makeCall(agentA, providerCallId, "QUEUED");
    const fields = {
      CallSid: providerCallId,
      EventType: "terminal",
      Status: "completed",
      DateUpdated: "2026-01-15 14:30:45",
      EndTime: "2026-01-15 14:30:45",
      ConversationDuration: "61",
      RecordingUrl: recordingUrl(),
    };

    const first = await processExotelWebhook(normalizeStatusCallback(fields));
    expect(first.outcome).toBe("PROCESSED");
    const second = await processExotelWebhook(normalizeStatusCallback(fields));
    expect(second.outcome).toBe("DUPLICATE");

    const rows = await db.callRecording.findMany({ where: { callId: call.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.providerRef).toMatch(/\.mp3$/);
    expect(rows[0]?.status).toBe("PENDING");
    expect(rows[0]?.providerRef).not.toContain("Signature");
  });
});

describe("recording authorization", () => {
  let callId: string;
  let recordingId: string;
  let storage: ReturnType<typeof memoryStorage>;

  beforeAll(async () => {
    if (!hasTestDatabase) return;
    const call = await makeCall(agentA);
    callId = call.id;
    const recording = await makeRecording(call.id);
    recordingId = recording.id;
    storage = memoryStorage();
    const result = await processRecording(recording.id, {
      provider: providerReturning(recordingUrl()),
      storage,
      fetchImpl: fetchOk(),
    });
    expect(result.outcome).toBe("AVAILABLE");
    expect(callId).toBeTruthy();
  });

  maybe("agent can play an own recording", async () => {
    const access = await getRecordingAccess(agentA, recordingId, "play", null, { storage });
    expect(access.url).toContain("https://storage.test/");
    expect(access.url).not.toContain("Signature=");
  });

  maybe("another agent cannot access it", async () => {
    await expect(
      getRecordingAccess(agentB, recordingId, "play", null, { storage }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  maybe("manager and admin can access a team recording", async () => {
    await expect(
      getRecordingAccess(manager, recordingId, "download", null, { storage }),
    ).resolves.toMatchObject({ fileName: expect.stringContaining(".mp3") });
    await expect(
      getRecordingAccess(admin, recordingId, "play", null, { storage }),
    ).resolves.toBeTruthy();
    await expect(
      getRecordingAccess(superAdmin, recordingId, "play", null, { storage }),
    ).resolves.toBeTruthy();
  });

  maybe("an agent cannot download: the download permission is not granted", async () => {
    await expect(
      getRecordingAccess(agentA, recordingId, "download", null, { storage }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  maybe("a non-AVAILABLE recording is not playable", async () => {
    const call = await makeCall(agentA);
    const pending = await makeRecording(call.id, { status: "PROCESSING" });
    await expect(
      getRecordingAccess(agentA, pending.id, "play", null, { storage }),
    ).rejects.toMatchObject({ code: "INVALID" });
  });

  maybe("a missing storage object marks the recording FAILED", async () => {
    const call = await makeCall(agentA);
    const recording = await makeRecording(call.id, {
      status: "AVAILABLE",
      storageKey: "recordings/missing/none.mp3",
      availableAt: new Date(),
    });
    await expect(
      getRecordingAccess(agentA, recording.id, "play", null, { storage }),
    ).rejects.toMatchObject({ code: "INVALID" });
    const stored = await db.callRecording.findUniqueOrThrow({ where: { id: recording.id } });
    expect(stored.status).toBe("FAILED");
  });
});

describe("retention cleanup", () => {
  maybe("deletes the object and marks the row DELETED", async () => {
    const call = await makeCall(agentA);
    const storage = memoryStorage();
    const recording = await makeRecording(call.id, {
      status: "AVAILABLE",
      storageKey: `recordings/${call.id}/expired.mp3`,
      availableAt: new Date("2025-01-01T00:00:00.000Z"),
      retentionExpiresAt: new Date("2025-04-01T00:00:00.000Z"),
    });
    storage.objects.set(recording.storageKey!, {
      bytes: new Uint8Array([9]),
      contentType: "audio/mpeg",
    });

    const report = await purgeExpiredRecordings(new Date("2026-01-01T00:00:00.000Z"), {
      storage,
    });
    expect(report.purged).toBeGreaterThanOrEqual(1);
    const stored = await db.callRecording.findUniqueOrThrow({ where: { id: recording.id } });
    expect(stored.status).toBe("DELETED");
    expect(stored.deletedAt).not.toBeNull();
    expect(storage.deleted).toContain(recording.storageKey);
  });

  maybe("a storage delete failure keeps the row AVAILABLE for a retry", async () => {
    const call = await makeCall(agentA);
    const storage = memoryStorage();
    const recording = await makeRecording(call.id, {
      status: "AVAILABLE",
      storageKey: `recordings/${call.id}/retry.mp3`,
      retentionExpiresAt: new Date("2025-04-01T00:00:00.000Z"),
    });
    storage.failDelete = true;
    await purgeExpiredRecordings(new Date("2026-01-01T00:00:00.000Z"), { storage });
    const stored = await db.callRecording.findUniqueOrThrow({ where: { id: recording.id } });
    expect(stored.status).toBe("AVAILABLE");
    expect(stored.failureReason).toContain("retry");
  });

  maybe("does not purge a recording before its expiry", async () => {
    const call = await makeCall(agentA);
    const storage = memoryStorage();
    const recording = await makeRecording(call.id, {
      status: "AVAILABLE",
      storageKey: `recordings/${call.id}/future.mp3`,
      retentionExpiresAt: new Date("2030-01-01T00:00:00.000Z"),
    });
    await purgeExpiredRecordings(new Date("2026-01-01T00:00:00.000Z"), { storage });
    const stored = await db.callRecording.findUniqueOrThrow({ where: { id: recording.id } });
    expect(stored.status).toBe("AVAILABLE");
  });
});
