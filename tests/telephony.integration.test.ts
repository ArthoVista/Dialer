import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hashPassword } from "@/lib/auth/password";
import type { Actor } from "@/lib/auth/authorization";
import { db } from "@/lib/db";
import { normalizeStatusCallback } from "@/lib/telephony/exotel/normalizers";
import {
  getAgentTelephonyStatus,
  getOrCreateExotelProvider,
  getTelephonyStatus,
  processExotelWebhook,
  requestTestCall,
  runHealthCheck,
} from "@/lib/services/telephony";
import type { Role } from "@/lib/roles";

// Local fixtures use the documented Exotel StatusCallback shape.
// They simulate webhook deliveries; they are not real Exotel calls.

const hasTestDatabase = Boolean(process.env.TEST_DATABASE_URL);
const maybe = hasTestDatabase ? it : it.skip;
const suffix = `${Date.now()}-${randomUUID().slice(0, 8)}`;
let passwordHash: string;

const createdUserIds: string[] = [];
const createdTeamIds: string[] = [];
const createdCallIds: string[] = [];

let superAdmin: Actor;
let admin: Actor;
let managerA: Actor;
let agentA: Actor;
let agentB: Actor;
let teamAId: string;
let providerId: string;

async function makeUser(
  name: string,
  role: Role,
): Promise<{ id: string; role: Role }> {
  const user = await db.user.create({
    data: {
      name: `${name} ${suffix}`,
      email: `${name.toLowerCase()}-${suffix}@telephony.test`,
      passwordHash,
      phone: "+919000000000",
      role,
      isActive: true,
    },
  });
  createdUserIds.push(user.id);
  return { id: user.id, role };
}

beforeAll(async () => {
  if (!hasTestDatabase) return;
  passwordHash = await hashPassword("Integration!Pass2026");
  const provider = await getOrCreateExotelProvider();
  providerId = provider.id;

  const sa = await makeUser("TeleSA", "SUPER_ADMIN");
  const ad = await makeUser("TeleAdmin", "ADMIN");
  const mgr = await makeUser("TeleMgr", "MANAGER");
  superAdmin = sa;
  admin = ad;
  managerA = mgr;

  const team = await db.team.create({
    data: {
      name: `Telephony Team ${suffix}`,
      managerId: mgr.id,
      isActive: true,
    },
  });
  teamAId = team.id;
  createdTeamIds.push(teamAId);

  const a1 = await makeUser("TeleAgentA", "AGENT");
  const a2 = await makeUser("TeleAgentB", "AGENT");
  agentA = a1;
  agentB = a2;

  await db.teamMember.createMany({
    data: [
      { teamId: teamAId, userId: a1.id },
      { teamId: teamAId, userId: a2.id },
    ],
  });
  await db.agentPresence.createMany({
    data: [
      { userId: a1.id, status: "AVAILABLE" },
      { userId: a2.id, status: "OFFLINE" },
    ],
  });
});

afterAll(async () => {
  if (!hasTestDatabase) return;
  await db.telephonyCall.deleteMany({ where: { id: { in: createdCallIds } } });
  await db.telephonyWebhookEvent.deleteMany({
    where: { providerId },
  });
  await db.agentTelephonySession.deleteMany({
    where: { userId: { in: createdUserIds } },
  });
  await db.teamMember.deleteMany({ where: { teamId: { in: createdTeamIds } } });
  await db.agentPresence.deleteMany({ where: { userId: { in: createdUserIds } } });
  await db.team.deleteMany({ where: { id: { in: createdTeamIds } } });
  await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

describe("telephony config status (honest, no fake success)", () => {
  maybe("reports NOT_CONFIGURED shape without credentials", async () => {
    // The test environment has no EXOTEL_* core credentials.
    process.env.EXOTEL_API_KEY = "";
    delete process.env.EXOTEL_API_KEY;
    delete process.env.EXOTEL_API_TOKEN;
    delete process.env.EXOTEL_ACCOUNT_SID;

    const status = await getTelephonyStatus(superAdmin);
    expect(status.provider).toBe("EXOTEL");
    expect(status.configured).toBe(false);
    expect(status.missingVariables).toContain("EXOTEL_API_KEY");

    const health = await runHealthCheck(superAdmin);
    expect(health.ok).toBe(false);
    expect(health.status).toBe("NOT_CONFIGURED");
  });

  maybe("settings status is forbidden for managers and agents", async () => {
    await expect(getTelephonyStatus(managerA)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(getTelephonyStatus(agentA)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});

describe("agent telephony isolation", () => {
  maybe("an agent sees own status as NOT_CONFIGURED/DISCONNECTED, never CONNECTED", async () => {
    const view = await getAgentTelephonyStatus(agentA, agentA.id);
    expect(["NOT_CONFIGURED", "DISCONNECTED"]).toContain(view.telephonyStatus);
    expect(view.applicationPresence).toBe("AVAILABLE");
  });

  maybe("an agent cannot read another agent's status (NOT_FOUND)", async () => {
    await expect(
      getAgentTelephonyStatus(agentA, agentB.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  maybe("a manager can read a managed team member's status", async () => {
    const view = await getAgentTelephonyStatus(managerA, agentA.id);
    expect(view.userId).toBe(agentA.id);
  });

  maybe("admin can read any agent status", async () => {
    const view = await getAgentTelephonyStatus(admin, agentB.id);
    expect(view.userId).toBe(agentB.id);
  });
});

describe("test-call authorization", () => {
  maybe("rejects when credentials are not configured", async () => {
    await expect(
      requestTestCall(admin, "+919999999999"),
    ).rejects.toMatchObject({ code: "INVALID" });
  });

  maybe("rejects agents and managers by permission", async () => {
    await expect(
      requestTestCall(agentA, "+919999999999"),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      requestTestCall(managerA, "+919999999999"),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("webhook processing", () => {
  let callId: string;
  const providerCallId = `test-${suffix}`;

  beforeAll(async () => {
    if (!hasTestDatabase) return;
    const provider = await getOrCreateExotelProvider();
    providerId = provider.id;
    const call = await db.telephonyCall.create({
      data: {
        providerId: provider.id,
        providerCallId,
        initiatedById: superAdmin.id,
        direction: "OUTBOUND",
        status: "QUEUED",
        isTestCall: true,
        startedAt: new Date(),
      },
    });
    callId = call.id;
    createdCallIds.push(callId);
  });

  maybe("processes a valid terminal webhook and records recording reference only", async () => {
    const normalized = normalizeStatusCallback({
      CallSid: providerCallId,
      EventType: "terminal",
      Status: "completed",
      DateUpdated: "2024-01-15 14:30:45",
      StartTime: "2024-01-15 14:25:12",
      EndTime: "2024-01-15 14:30:45",
      ConversationDuration: "320",
      RecordingUrl:
        "https://s3-ap-southeast-1.amazonaws.com/recordings/abc123.mp3?Signature=secret",
    });

    const result = await processExotelWebhook(normalized);
    expect(result.outcome).toBe("PROCESSED");

    const call = await db.telephonyCall.findUnique({ where: { id: callId } });
    expect(call?.status).toBe("COMPLETED");
    expect(call?.durationSeconds).toBe(320);

    const recordings = await db.callRecording.findMany({
      where: { callId },
    });
    expect(recordings).toHaveLength(1);
    expect(recordings[0]?.providerRef).toBe("abc123.mp3");
    expect(recordings[0]?.providerRef).not.toContain("Signature");
  });

  maybe("duplicate delivery is idempotent", async () => {
    const normalized = normalizeStatusCallback({
      CallSid: providerCallId,
      EventType: "terminal",
      Status: "completed",
      DateUpdated: "2024-01-15 14:30:45",
    });
    const result = await processExotelWebhook(normalized);
    expect(result.outcome).toBe("DUPLICATE");

    const events = await db.telephonyWebhookEvent.count({
      where: { providerCallId },
    });
    expect(events).toBe(1);
  });

  maybe("out-of-order terminal after completion keeps first terminal state", async () => {
    const normalized = normalizeStatusCallback({
      CallSid: providerCallId,
      EventType: "terminal",
      Status: "failed",
      DateUpdated: "2024-01-15 14:31:10",
    });
    const result = await processExotelWebhook(normalized);
    expect(result.outcome).toBe("IGNORED");

    const call = await db.telephonyCall.findUnique({ where: { id: callId } });
    expect(call?.status).toBe("COMPLETED");
  });

  maybe("unknown provider call id is recorded but creates no call row", async () => {
    const unknownCallId = `unknown-${suffix}`;
    const normalized = normalizeStatusCallback({
      CallSid: unknownCallId,
      EventType: "terminal",
      Status: "completed",
      DateUpdated: "2024-01-15 16:00:00",
    });
    const result = await processExotelWebhook(normalized);
    expect(result.outcome).toBe("IGNORED");

    const created = await db.telephonyCall.findFirst({
      where: { providerCallId: unknownCallId },
    });
    expect(created).toBeNull();
  });

  maybe("payload without CallSid is ignored, unknown event type is handled", async () => {
    const noCall = normalizeStatusCallback({
      Status: "completed",
      DateUpdated: "2024-01-15 16:05:00",
    });
    expect((await processExotelWebhook(noCall)).outcome).toBe("IGNORED");

    const mystery = normalizeStatusCallback({
      CallSid: providerCallId,
      EventType: "mystery",
      Status: "completed",
      DateUpdated: "2024-01-15 16:06:00",
    });
    // Unknown event type with a known call and a terminal status still
    // normalizes to CALL_TERMINAL only via Status; here EventType is
    // present but unrecognized, so it stays UNKNOWN and must not crash.
    const result = await processExotelWebhook(mystery);
    expect(["IGNORED", "PROCESSED"]).toContain(result.outcome);
  });
});
