import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hashPassword } from "@/lib/auth/password";
import type { Actor } from "@/lib/auth/authorization";
import { db } from "@/lib/db";
import { normalizeStatusCallback } from "@/lib/telephony/exotel/normalizers";
import { ProviderError } from "@/lib/telephony/exotel/errors";
import type {
  InitiatedCall,
  TelephonyProviderAdapter,
} from "@/lib/telephony/types";
import {
  getCallForActor,
  getDialerGate,
  getOrCreateExotelProvider,
  initiateManualCall,
  listCallHistory,
  processExotelWebhook,
  refreshCallStatus,
  searchDialerLeads,
  submitDisposition,
} from "@/lib/services/telephony";
import type { Role } from "@/lib/roles";

// MOCKED provider: every "provider" response below is a local fake created
// for these tests. A passing test here is NOT proof of a real Exotel call.

const hasTestDatabase = Boolean(process.env.TEST_DATABASE_URL);
const maybe = hasTestDatabase ? it : it.skip;
const suffix = `${Date.now()}-${randomUUID().slice(0, 8)}`;
let passwordHash: string;

const MANAGED_ENV = [
  "EXOTEL_API_KEY",
  "EXOTEL_API_TOKEN",
  "EXOTEL_ACCOUNT_SID",
  "EXOTEL_CALLER_ID",
  "EXOTEL_AGENT_FROM_NUMBER",
  "EXOTEL_MANUAL_CALLING_ENABLED",
  "EXOTEL_WEBHOOK_URL",
  "EXOTEL_CALLING_WINDOW_START_HOUR",
  "EXOTEL_CALLING_WINDOW_END_HOUR",
] as const;
const savedEnv: Record<string, string | undefined> = {};

const createdUserIds: string[] = [];
const createdTeamIds: string[] = [];
const createdLeadIds: string[] = [];
const createdCallIds: string[] = [];

let admin: Actor;
let managerA: Actor;
let agentA: Actor;
let agentB: Actor;
let sourceId: string;
let leadAId: string; // agent A's lead
let leadDndId: string; // agent A's DND lead
let leadBId: string; // agent B's lead (out of scope for A)
let campaignId: string;

function setReadyEnv() {
  process.env.EXOTEL_API_KEY = "mock-key";
  process.env.EXOTEL_API_TOKEN = "mock-token";
  process.env.EXOTEL_ACCOUNT_SID = "mock-sid";
  process.env.EXOTEL_CALLER_ID = "+911234567890";
  process.env.EXOTEL_AGENT_FROM_NUMBER = "+919876543210";
  process.env.EXOTEL_MANUAL_CALLING_ENABLED = "true";
  process.env.EXOTEL_WEBHOOK_URL = "https://example.test/api/telephony/webhooks/exotel";
  delete process.env.EXOTEL_CALLING_WINDOW_START_HOUR;
  delete process.env.EXOTEL_CALLING_WINDOW_END_HOUR;
}

function clearEnv() {
  for (const name of MANAGED_ENV) delete process.env[name];
}

function mockProvider(overrides: Partial<TelephonyProviderAdapter> = {}): TelephonyProviderAdapter {
  const initiated: InitiatedCall = {
    providerCallId: `mock-${randomUUID()}`,
    status: "QUEUED",
  };
  return {
    name: "EXOTEL",
    isConfigured: () => true,
    healthCheck: async () => ({ ok: true, status: "CONNECTED", message: "mock" }),
    initiateCall: async () => initiated,
    getCallDetails: async (providerCallId: string) => ({
      providerCallId,
      status: "COMPLETED" as const,
      startedAt: new Date(),
      endedAt: new Date(),
      durationSeconds: 42,
      recordingUrl: null,
    }),
    normalizeWebhook: (fields) => normalizeStatusCallback(fields),
    verifyWebhook: () => ({ ok: true, message: "mock" }),
    ...overrides,
  };
}

async function makeUser(name: string, role: Role): Promise<Actor> {
  const user = await db.user.create({
    data: {
      name: `${name} ${suffix}`,
      email: `${name.toLowerCase()}-${suffix}@dialer6.test`,
      passwordHash,
      phone: "+919000000001",
      role,
      isActive: true,
    },
  });
  createdUserIds.push(user.id);
  return { id: user.id, role };
}

async function makeLead(overrides: {
  fullName: string;
  phone: string;
  status?: "NEW" | "DND";
  assignedToId: string;
  assignedTeamId?: string;
}): Promise<string> {
  const rawDigits = overrides.phone.replace(/\D/g, "");
  const digits = rawDigits.length === 10 ? `91${rawDigits}` : rawDigits;
  const lead = await db.lead.create({
    data: {
      leadNumber: `LD-${suffix.slice(0, 10)}-${randomUUID().slice(0, 4)}`,
      firstName: overrides.fullName.split(" ")[0],
      fullName: `${overrides.fullName} ${suffix}`,
      phone: overrides.phone,
      normalizedPhone: digits,
      sourceId,
      status: overrides.status ?? "NEW",
      assignedToId: overrides.assignedToId,
      assignedTeamId: overrides.assignedTeamId ?? null,
      createdById: admin.id,
    },
  });
  createdLeadIds.push(lead.id);
  return lead.id;
}

async function terminateCall(callId: string) {
  await db.telephonyCall.update({
    where: { id: callId },
    data: { status: "COMPLETED", endedAt: new Date() },
  });
}

beforeAll(async () => {
  if (!hasTestDatabase) return;
  for (const name of MANAGED_ENV) savedEnv[name] = process.env[name];
  passwordHash = await hashPassword("Integration!Pass2026");

  admin = await makeUser("D6Admin", "ADMIN");
  managerA = await makeUser("D6Mgr", "MANAGER");
  agentA = await makeUser("D6AgentA", "AGENT");
  agentB = await makeUser("D6AgentB", "AGENT");

  const team = await db.team.create({
    data: { name: `D6 Team ${suffix}`, managerId: managerA.id, isActive: true },
  });
  createdTeamIds.push(team.id);
  await db.teamMember.createMany({
    data: [
      { teamId: team.id, userId: agentA.id },
      { teamId: team.id, userId: agentB.id },
    ],
  });
  await db.agentPresence.createMany({
    data: [
      { userId: agentA.id, status: "AVAILABLE" },
      { userId: agentB.id, status: "AVAILABLE" },
    ],
  });

  const source = await db.leadSource.create({
    data: { name: `D6 Source ${suffix}`, code: `D6-${suffix.slice(0, 8)}` },
  });
  sourceId = source.id;

  leadAId = await makeLead({ fullName: "Alpha Lead", phone: "9811111111", assignedToId: agentA.id, assignedTeamId: team.id });
  leadDndId = await makeLead({ fullName: "Dnd Lead", phone: "9822222222", status: "DND", assignedToId: agentA.id, assignedTeamId: team.id });
  leadBId = await makeLead({ fullName: "Beta Lead", phone: "9833333333", assignedToId: agentB.id, assignedTeamId: team.id });

  const campaign = await db.campaign.create({
    data: {
      name: `D6 Campaign ${suffix}`,
      campaignCode: `D6C-${suffix.slice(0, 8)}`,
      createdById: admin.id,
    },
  });
  campaignId = campaign.id;
  await db.campaignLead.create({
    data: { campaignId, leadId: leadAId, addedById: admin.id },
  });
  // An agent can see a campaign only when assigned to it (Stage 4 scope).
  await db.campaignAgent.create({
    data: { campaignId, agentId: agentA.id, assignedById: admin.id },
  });
  setReadyEnv();
});

afterAll(async () => {
  if (!hasTestDatabase) return;
  clearEnv();
  for (const [name, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  await db.telephonyCall.deleteMany({ where: { id: { in: createdCallIds } } });
  await db.telephonyCall.deleteMany({ where: { leadId: { in: createdLeadIds } } });
  await db.leadActivity.deleteMany({ where: { leadId: { in: createdLeadIds } } });
  await db.campaignLead.deleteMany({ where: { campaignId } });
  await db.campaignAgent.deleteMany({ where: { campaignId } });
  await db.campaign.deleteMany({ where: { id: campaignId } });
  await db.lead.deleteMany({ where: { id: { in: createdLeadIds } } });
  await db.leadSource.delete({ where: { id: sourceId } }).catch(() => undefined);
  await db.teamMember.deleteMany({ where: { teamId: { in: createdTeamIds } } });
  await db.agentPresence.deleteMany({ where: { userId: { in: createdUserIds } } });
  await db.team.deleteMany({ where: { id: { in: createdTeamIds } } });
  await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

describe("dialer gate (honest, no fake readiness)", () => {
  maybe("reports not ready without credentials and lists missing names", async () => {
    clearEnv();
    const gate = await getDialerGate();
    expect(gate.configured).toBe(false);
    expect(gate.ready).toBe(false);
    expect(gate.missingVariables).toContain("EXOTEL_API_KEY");
    expect(gate.hangupSupported).toBe(false);
    expect(gate.phoneBridge).toBe(true);
    expect(gate.browserCalling).toBe(false);
    setReadyEnv();
  });

  maybe("initiation without credentials fails before any provider call", async () => {
    clearEnv();
    let called = false;
    const provider = mockProvider({
      initiateCall: async () => {
        called = true;
        return { providerCallId: "x", status: "QUEUED" as const };
      },
    });
    await expect(
      initiateManualCall(agentA, { leadId: leadAId }, null, { provider }),
    ).rejects.toMatchObject({ code: "INVALID" });
    expect(called).toBe(false);
    setReadyEnv();
  });

  maybe("disabled manual-calling gate blocks initiation", async () => {
    process.env.EXOTEL_MANUAL_CALLING_ENABLED = "false";
    await expect(
      initiateManualCall(agentA, { leadId: leadAId }, null, { provider: mockProvider() }),
    ).rejects.toMatchObject({ code: "INVALID" });
    setReadyEnv();
  });

  maybe("missing caller ID / agent number / callback URL each block", async () => {
    const original = { ...process.env };
    delete process.env.EXOTEL_CALLER_ID;
    await expect(
      initiateManualCall(agentA, { leadId: leadAId }, null, { provider: mockProvider() }),
    ).rejects.toMatchObject({ code: "INVALID" });
    process.env.EXOTEL_CALLER_ID = original.EXOTEL_CALLER_ID;

    delete process.env.EXOTEL_AGENT_FROM_NUMBER;
    await expect(
      initiateManualCall(agentA, { leadId: leadAId }, null, { provider: mockProvider() }),
    ).rejects.toMatchObject({ code: "INVALID" });
    process.env.EXOTEL_AGENT_FROM_NUMBER = original.EXOTEL_AGENT_FROM_NUMBER;

    delete process.env.EXOTEL_WEBHOOK_URL;
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.APP_URL;
    await expect(
      initiateManualCall(agentA, { leadId: leadAId }, null, { provider: mockProvider() }),
    ).rejects.toMatchObject({ code: "INVALID" });
    setReadyEnv();
  });
});

describe("manual call initiation (mocked provider)", () => {
  maybe("creates a QUEUED call with the mock provider id and audits it", async () => {
    const call = await initiateManualCall(
      agentA,
      { leadId: leadAId, campaignId },
      null,
      { provider: mockProvider() },
    );
    createdCallIds.push(call.id);
    expect(call.status).toBe("QUEUED");
    expect(call.providerCallId).toMatch(/^mock-/);
    expect(call.agentId).toBe(agentA.id);
    expect(call.campaignId).toBe(campaignId);
    const row = await db.telephonyCall.findUniqueOrThrow({ where: { id: call.id } });
    expect(row.destinationNumber).toBe("919811111111");
    const activity = await db.leadActivity.findFirst({
      where: { leadId: leadAId, type: "CALL_PLACED" },
    });
    expect(activity).not.toBeNull();
    await terminateCall(call.id);
  });

  maybe("blocks a second call while one is active (duplicate initiation)", async () => {
    const first = await initiateManualCall(
      agentB,
      { destinationNumber: "+919844444444" },
      null,
      { provider: mockProvider() },
    );
    createdCallIds.push(first.id);
    await expect(
      initiateManualCall(
        agentB,
        { destinationNumber: "+919855555555" },
        null,
        { provider: mockProvider() },
      ),
    ).rejects.toMatchObject({ code: "INVALID" });
    await terminateCall(first.id);
  });

  maybe("presence other than AVAILABLE blocks calling", async () => {
    await db.agentPresence.update({ where: { userId: agentB.id }, data: { status: "BREAK" } });
    await expect(
      initiateManualCall(agentB, { destinationNumber: "+919866666666" }, null, { provider: mockProvider() }),
    ).rejects.toMatchObject({ code: "INVALID" });
    await db.agentPresence.update({ where: { userId: agentB.id }, data: { status: "AVAILABLE" } });
  });

  maybe("DND lead is blocked by lead id and by manual number; out-of-scope lead is NOT_FOUND", async () => {
    await expect(
      initiateManualCall(agentA, { leadId: leadDndId }, null, { provider: mockProvider() }),
    ).rejects.toMatchObject({ code: "INVALID" });
    await expect(
      initiateManualCall(agentA, { destinationNumber: "+919822222222" }, null, { provider: mockProvider() }),
    ).rejects.toMatchObject({ code: "INVALID" });
    await expect(
      initiateManualCall(agentA, { leadId: leadBId }, null, { provider: mockProvider() }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  maybe("campaign that does not contain the lead is rejected", async () => {
    // Campaign contains leadA only; call leadA via a fake campaign id inside scope is
    // covered by membership failure (a different, empty campaign of the admin).
    const other = await db.campaign.create({
      data: {
        name: `D6 Empty ${suffix}`,
        campaignCode: `D6E-${suffix.slice(0, 10)}-${randomUUID().slice(0, 6)}`,
        createdById: admin.id,
      },
    });
    await expect(
      initiateManualCall(
        agentA,
        { leadId: leadAId, campaignId: other.id },
        null,
        { provider: mockProvider() },
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await db.campaign.delete({ where: { id: other.id } });
  });

  maybe("provider failure and timeout mark the call FAILED with a sanitized reason", async () => {
    const failing = mockProvider({
      initiateCall: async () => {
        throw new ProviderError("UPSTREAM", "Exotel returned an error.", 502);
      },
    });
    await expect(
      initiateManualCall(agentA, { destinationNumber: "+919877777777" }, null, { provider: failing }),
    ).rejects.toMatchObject({ code: "INVALID" });
    const failed = await db.telephonyCall.findFirst({
      where: { agentId: agentA.id, destinationNumber: "919877777777" },
    });
    expect(failed?.status).toBe("FAILED");
    expect(failed?.failureReason).toContain("Exotel returned an error");
    createdCallIds.push(failed!.id);

    const timingOut = mockProvider({
      initiateCall: async () => {
        throw new ProviderError("UPSTREAM", "The request timed out.");
      },
    });
    await expect(
      initiateManualCall(agentA, { destinationNumber: "+919888888888" }, null, { provider: timingOut }),
    ).rejects.toMatchObject({ code: "INVALID" });
    const timedOut = await db.telephonyCall.findFirst({
      where: { agentId: agentA.id, destinationNumber: "919888888888" },
    });
    expect(timedOut?.status).toBe("FAILED");
    createdCallIds.push(timedOut!.id);
  });

  maybe("invalid and non-Indian manual numbers are rejected", async () => {
    await expect(
      initiateManualCall(agentA, { destinationNumber: "12345" }, null, { provider: mockProvider() }),
    ).rejects.toMatchObject({ code: "INVALID" });
    await expect(
      initiateManualCall(agentA, { destinationNumber: "+442071234567" }, null, { provider: mockProvider() }),
    ).rejects.toMatchObject({ code: "INVALID" });
  });
});

describe("lead search scope", () => {
  maybe("an agent finds only own leads; a manager finds team leads", async () => {
    const own = await searchDialerLeads(agentA, "Alpha");
    expect(own.map((l) => l.id)).toContain(leadAId);
    expect(own.map((l) => l.id)).not.toContain(leadBId);
    const team = await searchDialerLeads(managerA, "Beta");
    expect(team.map((l) => l.id)).toContain(leadBId);
  });
});

describe("disposition workflow", () => {
  maybe("non-terminal disposition rejected; terminal accepted; lead status unchanged; callback sets follow-up", async () => {
    const call = await initiateManualCall(
      agentA,
      { leadId: leadAId },
      null,
      { provider: mockProvider() },
    );
    createdCallIds.push(call.id);
    await expect(
      submitDisposition(agentA, call.id, { disposition: "INTERESTED" }),
    ).rejects.toMatchObject({ code: "INVALID" });

    await terminateCall(call.id);
    const before = await db.lead.findUniqueOrThrow({ where: { id: leadAId } });
    const callbackAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const saved = await submitDisposition(agentA, call.id, {
      disposition: "CALLBACK_REQUESTED",
      notes: "Call back tomorrow morning.",
      callbackAt,
    });
    expect(saved.disposition).toBe("CALLBACK_REQUESTED");
    const after = await db.lead.findUniqueOrThrow({ where: { id: leadAId } });
    expect(after.status).toBe(before.status); // CRM status never auto-changed
    expect(after.nextFollowUpAt).not.toBeNull();
    const activity = await db.leadActivity.findFirst({
      where: { leadId: leadAId, type: "CALL_DISPOSITION" },
      orderBy: { createdAt: "desc" },
    });
    expect(activity).not.toBeNull();
  });

  maybe("another agent cannot disposition or read the call (IDOR)", async () => {
    const call = await initiateManualCall(
      agentA,
      { destinationNumber: "+919899999999" },
      null,
      { provider: mockProvider() },
    );
    createdCallIds.push(call.id);
    await terminateCall(call.id);
    await expect(getCallForActor(agentB, call.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      submitDisposition(agentB, call.id, { disposition: "OTHER" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("call history scope and status refresh", () => {
  maybe("agent sees own only, manager sees team, admin sees all", async () => {
    const aHist = await listCallHistory(agentA, { page: 1, pageSize: 50 });
    expect(aHist.items.every((c) => c.agentId === agentA.id)).toBe(true);
    expect(aHist.total).toBeGreaterThan(0);

    const mHist = await listCallHistory(managerA, { page: 1, pageSize: 50 });
    const ids = [agentA.id, agentB.id];
    expect(mHist.items.every((c) => ids.includes(c.agentId as string))).toBe(true);
    expect(mHist.total).toBeGreaterThan(0);

    const all = await listCallHistory(admin, { page: 1, pageSize: 50 });
    expect(all.total).toBeGreaterThanOrEqual(mHist.total);
  });

  maybe("refresh applies mock Call Details; terminal state is never overwritten", async () => {
    const call = await initiateManualCall(
      agentA,
      { destinationNumber: "+919810101010" },
      null,
      { provider: mockProvider() },
    );
    createdCallIds.push(call.id);
    const refreshed = await refreshCallStatus(agentA, call.id, { provider: mockProvider() });
    expect(refreshed.status).toBe("COMPLETED");
    expect(refreshed.durationSeconds).toBe(42);
    const again = await refreshCallStatus(agentA, call.id, { provider: mockProvider() });
    expect(again.status).toBe("COMPLETED");
  });

  maybe("webhook moves a dialer call to COMPLETED once; duplicate is a no-op", async () => {
    const provider = await getOrCreateExotelProvider();
    const call = await initiateManualCall(
      agentA,
      { destinationNumber: "+919820202020" },
      null,
      { provider: mockProvider() },
    );
    createdCallIds.push(call.id);
    const sid = call.providerCallId as string;
    const fields = {
      CallSid: sid,
      Status: "completed",
      EventType: "terminal",
      DateUpdated: "2026-12-14 12:00:00",
      StartTime: "2026-12-14 11:59:00",
      EndTime: "2026-12-14 12:00:00",
      Duration: "60",
    };
    const first = await processExotelWebhook(normalizeStatusCallback(fields));
    expect(first.outcome).toBe("PROCESSED");
    const dup = await processExotelWebhook(normalizeStatusCallback(fields));
    expect(dup.outcome).toBe("DUPLICATE");
    const row = await db.telephonyCall.findUniqueOrThrow({ where: { id: call.id } });
    expect(row.status).toBe("COMPLETED");
    expect(row.providerId).toBe(provider.id);
    await db.telephonyWebhookEvent.deleteMany({ where: { providerCallId: sid } });
  });
});
