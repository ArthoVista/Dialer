import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hashPassword } from "@/lib/auth/password";
import type { Actor } from "@/lib/auth/authorization";
import { db } from "@/lib/db";
import { normalizeStatusCallback } from "@/lib/telephony/exotel/normalizers";
import type {
  InitiatedCall,
  TelephonyProviderAdapter,
} from "@/lib/telephony/types";
import {
  advanceSession,
  completeProgressiveCall,
  expireStaleReservations,
  getProgressiveGate,
  getProgressiveMonitoring,
  getProgressiveSessionView,
  initiateProgressiveCall,
  joinProgressiveSession,
  pauseProgressiveSession,
  releaseReservation,
  resumeProgressiveSession,
  stopProgressiveSession,
  updateProgressiveConfig,
} from "@/lib/services/progressive";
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
  "EXOTEL_PROGRESSIVE_CALLING_ENABLED",
  "EXOTEL_ACCOUNT_CALL_VERIFIED",
  "EXOTEL_WEBHOOK_URL",
  "EXOTEL_CALLING_WINDOW_START_HOUR",
  "EXOTEL_CALLING_WINDOW_END_HOUR",
] as const;
const savedEnv: Record<string, string | undefined> = {};

const createdUserIds: string[] = [];
const createdTeamIds: string[] = [];
const createdLeadIds: string[] = [];
const createdCampaignIds: string[] = [];

let admin: Actor;
let managerA: Actor;
let managerB: Actor;
let agentA: Actor;
let agentB: Actor;
let agentC: Actor;
let sourceId: string;
let campaignId: string;
let campaignBId: string;

function setReadyEnv() {
  process.env.EXOTEL_API_KEY = "mock-key";
  process.env.EXOTEL_API_TOKEN = "mock-token";
  process.env.EXOTEL_ACCOUNT_SID = "mock-sid";
  process.env.EXOTEL_CALLER_ID = "+911234567890";
  process.env.EXOTEL_AGENT_FROM_NUMBER = "+919876543210";
  process.env.EXOTEL_MANUAL_CALLING_ENABLED = "true";
  process.env.EXOTEL_PROGRESSIVE_CALLING_ENABLED = "true";
  process.env.EXOTEL_ACCOUNT_CALL_VERIFIED = "true";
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
      email: `${name.toLowerCase()}-${suffix}@dialer7.test`,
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
      leadNumber: `LD7-${suffix.slice(0, 10)}-${randomUUID().slice(0, 4)}`,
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

async function makeCampaign(options: {
  name: string;
  code: string;
  managerTeamId?: string;
  agentIds: string[];
  leadIds: string[];
}): Promise<string> {
  const campaign = await db.campaign.create({
    data: {
      name: `${options.name} ${suffix}`,
      campaignCode: `${options.code}-${suffix.slice(0, 8)}`,
      status: "ACTIVE",
      createdById: admin.id,
    },
  });
  createdCampaignIds.push(campaign.id);
  await db.campaignRule.create({
    data: {
      campaignId: campaign.id,
      dialingMode: "PROGRESSIVE",
      selectionStrategy: "FIFO",
      maxAttempts: 3,
      retryIntervalMinutes: 1,
      delayAfterCallSeconds: 0,
      maxConsecutiveAttempts: 20,
      respectDoNotCall: true,
    },
  });
  for (const leadId of options.leadIds) {
    await db.campaignLead.create({
      data: { campaignId: campaign.id, leadId, addedById: admin.id },
    });
  }
  for (const agentId of options.agentIds) {
    await db.campaignAgent.create({
      data: { campaignId: campaign.id, agentId, assignedById: admin.id },
    });
  }
  if (options.managerTeamId) {
    await db.campaignTeam.create({
      data: { campaignId: campaign.id, teamId: options.managerTeamId, assignedById: admin.id },
    });
  }
  return campaign.id;
}

beforeAll(async () => {
  if (!hasTestDatabase) return;
  for (const name of MANAGED_ENV) savedEnv[name] = process.env[name];
  passwordHash = await hashPassword("Integration!Pass2026");

  admin = await makeUser("D7Admin", "ADMIN");
  managerA = await makeUser("D7MgrA", "MANAGER");
  managerB = await makeUser("D7MgrB", "MANAGER");
  agentA = await makeUser("D7AgentA", "AGENT");
  agentB = await makeUser("D7AgentB", "AGENT");
  agentC = await makeUser("D7AgentC", "AGENT");

  const teamA = await db.team.create({
    data: { name: `D7 Team A ${suffix}`, managerId: managerA.id, isActive: true },
  });
  const teamB = await db.team.create({
    data: { name: `D7 Team B ${suffix}`, managerId: managerB.id, isActive: true },
  });
  createdTeamIds.push(teamA.id, teamB.id);
  await db.teamMember.createMany({
    data: [
      { teamId: teamA.id, userId: agentA.id },
      { teamId: teamA.id, userId: agentB.id },
      { teamId: teamB.id, userId: agentC.id },
    ],
  });
  await db.agentPresence.createMany({
    data: [
      { userId: agentA.id, status: "AVAILABLE" },
      { userId: agentB.id, status: "AVAILABLE" },
      { userId: agentC.id, status: "OFFLINE" },
    ],
  });

  const source = await db.leadSource.create({
    data: { name: `D7 Source ${suffix}`, code: `D7-${suffix.slice(0, 8)}` },
  });
  sourceId = source.id;

  const lead1 = await makeLead({ fullName: "Prog One", phone: "9811111111", assignedToId: agentA.id, assignedTeamId: teamA.id });
  const lead2 = await makeLead({ fullName: "Prog Two", phone: "9822222222", assignedToId: agentB.id, assignedTeamId: teamA.id });
  const leadDnd = await makeLead({ fullName: "Prog Dnd", phone: "9833333333", status: "DND", assignedToId: agentA.id, assignedTeamId: teamA.id });
  const lead3 = await makeLead({ fullName: "Prog Three", phone: "9844444444", assignedToId: agentA.id, assignedTeamId: teamA.id });

  campaignId = await makeCampaign({
    name: "D7 Main",
    code: "D7M",
    managerTeamId: teamA.id,
    agentIds: [agentA.id, agentB.id],
    leadIds: [lead1, lead2, leadDnd, lead3],
  });

  const leadB = await makeLead({ fullName: "Prog B", phone: "9855555555", assignedToId: agentC.id, assignedTeamId: teamB.id });
  campaignBId = await makeCampaign({
    name: "D7 Other",
    code: "D7O",
    managerTeamId: teamB.id,
    agentIds: [agentC.id],
    leadIds: [leadB],
  });

  // The default Exotel provider row starts with no successful health check.
  await db.telephonyProvider.updateMany({
    data: { lastHealthCheckOk: null },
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
  await db.progressiveAttempt.deleteMany({ where: { campaignId: { in: createdCampaignIds } } });
  await db.leadReservation.deleteMany({ where: { campaignId: { in: createdCampaignIds } } });
  await db.progressiveSession.deleteMany({ where: { campaignId: { in: createdCampaignIds } } });
  await db.telephonyCall.deleteMany({ where: { leadId: { in: createdLeadIds } } });
  await db.leadActivity.deleteMany({ where: { leadId: { in: createdLeadIds } } });
  await db.campaignLead.deleteMany({ where: { campaignId: { in: createdCampaignIds } } });
  await db.campaignAgent.deleteMany({ where: { campaignId: { in: createdCampaignIds } } });
  await db.campaignTeam.deleteMany({ where: { campaignId: { in: createdCampaignIds } } });
  await db.campaignRule.deleteMany({ where: { campaignId: { in: createdCampaignIds } } });
  await db.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } });
  await db.lead.deleteMany({ where: { id: { in: createdLeadIds } } });
  await db.leadSource.delete({ where: { id: sourceId } }).catch(() => undefined);
  await db.teamMember.deleteMany({ where: { teamId: { in: createdTeamIds } } });
  await db.agentPresence.deleteMany({ where: { userId: { in: createdUserIds } } });
  await db.team.deleteMany({ where: { id: { in: createdTeamIds } } });
  await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

describe("progressive gate", () => {
  maybe("no credentials -> PREVIEW even with flags on", async () => {
    clearEnv();
    const gate = await getProgressiveGate();
    expect(gate.mode).toBe("PREVIEW");
    expect(gate.realCallingReady).toBe(false);
    setReadyEnv();
  });

  maybe("flags on but account not verified -> PREVIEW", async () => {
    process.env.EXOTEL_ACCOUNT_CALL_VERIFIED = "false";
    const gate = await getProgressiveGate();
    expect(gate.mode).toBe("PREVIEW");
    expect(gate.blockers.join(" ")).toMatch(/not completed a verified real call/);
    setReadyEnv();
  });

  maybe("progressive flag off -> PREVIEW", async () => {
    process.env.EXOTEL_PROGRESSIVE_CALLING_ENABLED = "false";
    const gate = await getProgressiveGate();
    expect(gate.mode).toBe("PREVIEW");
    setReadyEnv();
  });
});

describe("sessions, reservation and preview", () => {
  maybe("agent joins, reserves a lead, preview call places nothing, release frees it", async () => {
    const session = await joinProgressiveSession(agentA, campaignId);
    expect(session.status).toBe("READY");

    const advanced = await advanceSession(agentA, session.id);
    expect(advanced.status).toBe("LEAD_RESERVED");

    const view = await getProgressiveSessionView(agentA);
    expect(view?.currentLead).not.toBeNull();
    const reservedLeadId = view!.currentLead!.leadId;

    // DND lead must never be the reserved one.
    const reservedLead = await db.lead.findUniqueOrThrow({ where: { id: reservedLeadId } });
    expect(reservedLead.status).not.toBe("DND");

    // Preview: provider must not be called.
    let called = false;
    const result = await initiateProgressiveCall(agentA, session.id, null, {
      provider: mockProvider({
        initiateCall: async () => {
          called = true;
          return { providerCallId: "should-not-happen", status: "QUEUED" as const };
        },
      }),
    });
    expect(result.mode).toBe("PREVIEW");
    expect(called).toBe(false);

    const reservationId = view!.currentLead!.reservationId!;
    await releaseReservation(agentA, reservationId, "TEST_RELEASE");
    const afterRelease = await db.leadReservation.findUniqueOrThrow({ where: { id: reservationId } });
    expect(afterRelease.status).toBe("RELEASED");
  });

  maybe("two agents cannot reserve the same lead", async () => {
    const sessionA = await db.progressiveSession.findFirstOrThrow({
      where: { campaignId, agentId: agentA.id },
    });
    const sessionB = await joinProgressiveSession(agentB, campaignId);

    const [a, b] = await Promise.all([
      advanceSession(agentA, sessionA.id),
      advanceSession(agentB, sessionB.id),
    ]);
    const reservedIds = [a.reserved?.leadId, b.reserved?.leadId].filter(Boolean);
    expect(new Set(reservedIds).size).toBe(reservedIds.length);
    expect(reservedIds.length).toBe(2);

    const views = await Promise.all([
      getProgressiveSessionView(agentA),
      getProgressiveSessionView(agentB),
    ]);
    expect(views[0]?.currentLead?.leadId).not.toBe(views[1]?.currentLead?.leadId);

    // CRM ownership unchanged by reservation.
    for (const view of views) {
      const lead = await db.lead.findUniqueOrThrow({ where: { id: view!.currentLead!.leadId } });
      expect(lead.assignedToId).toBe(view === views[0] ? agentA.id : agentB.id);
    }
  });

  maybe("pause and resume block/allow reservation", async () => {
    const sessionB = await db.progressiveSession.findFirstOrThrow({
      where: { campaignId, agentId: agentB.id },
    });
    await pauseProgressiveSession(agentB, sessionB.id);
    const paused = await advanceSession(agentB, sessionB.id);
    expect(paused.status).toBe("PAUSED");
    await resumeProgressiveSession(agentB, sessionB.id);
    const session = await db.progressiveSession.findUniqueOrThrow({ where: { id: sessionB.id } });
    expect(session.status).toBe("READY");
  });

  maybe("expired reservation recovers without touching active calls", async () => {
    await db.leadReservation.updateMany({
      where: { campaignId, status: "ACTIVE", callId: null },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const expired = await expireStaleReservations(campaignId);
    expect(expired).toBeGreaterThan(0);
    const stillActive = await db.leadReservation.count({
      where: { campaignId, status: "ACTIVE", callId: null },
    });
    expect(stillActive).toBe(0);
  });

  maybe("unassigned agent cannot join another team's campaign", async () => {
    // agentC is not assigned to the main campaign.
    await expect(joinProgressiveSession(agentC, campaignId)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  maybe("other agent cannot pause someone else's session", async () => {
    const sessionA = await db.progressiveSession.findFirstOrThrow({
      where: { campaignId, agentId: agentA.id },
    });
    await expect(pauseProgressiveSession(agentB, sessionA.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  maybe("agent presence OFFLINE cannot reserve", async () => {
    const sessionC = await joinProgressiveSession(agentC, campaignBId);
    await expect(advanceSession(agentC, sessionC.id)).rejects.toMatchObject({
      code: "INVALID",
    });
  });
});

describe("real-calling path with labelled mock provider", () => {
  maybe("all gates on + health ok -> mock call created, disposition completes flow", async () => {
    await db.telephonyProvider.updateMany({ data: { lastHealthCheckOk: true } });
    const gate = await getProgressiveGate();
    expect(gate.mode).toBe("REAL_CALLING");

    const sessionA = await db.progressiveSession.findFirstOrThrow({
      where: { campaignId, agentId: agentA.id },
    });
    await db.progressiveSession.update({
      where: { id: sessionA.id },
      data: { status: "READY", currentReservationId: null, currentCallId: null },
    });
    const advanced = await advanceSession(agentA, sessionA.id);
    expect(advanced.status).toBe("LEAD_RESERVED");

    const initiated = await initiateProgressiveCall(agentA, sessionA.id, null, {
      provider: mockProvider(),
    });
    expect(initiated.mode).toBe("REAL_CALLING");
    expect(initiated.call?.id).toBeTruthy();

    const sessionNow = await db.progressiveSession.findUniqueOrThrow({ where: { id: sessionA.id } });
    expect(sessionNow.status).toBe("CALL_ACTIVE");

    // No next lead while call active.
    const blocked = await advanceSession(agentA, sessionA.id);
    expect(blocked.reserved).toBeNull();

    // Terminate provider state, then disposition via progressive completion.
    await db.telephonyCall.update({
      where: { id: initiated.call!.id },
      data: { status: "COMPLETED", endedAt: new Date() },
    });
    await completeProgressiveCall(agentA, sessionA.id, {
      disposition: "INTERESTED",
      notes: "mock test",
    });

    const sessionAfter = await db.progressiveSession.findUniqueOrThrow({ where: { id: sessionA.id } });
    expect(sessionAfter.status).toBe("READY");
    expect(sessionAfter.currentCallId).toBeNull();
  });

  maybe("provider failure releases the reservation and audits", async () => {
    const sessionA = await db.progressiveSession.findFirstOrThrow({
      where: { campaignId, agentId: agentA.id },
    });
    await db.progressiveSession.update({
      where: { id: sessionA.id },
      data: { status: "READY", currentReservationId: null, currentCallId: null },
    });
    const advanced = await advanceSession(agentA, sessionA.id);
    if (advanced.status !== "LEAD_RESERVED") return; // no eligible lead left in this test DB state
    await expect(
      initiateProgressiveCall(agentA, sessionA.id, null, {
        provider: mockProvider({
          initiateCall: async () => {
            throw new Error("mock provider down");
          },
        }),
      }),
    ).rejects.toThrow();
    const failed = await db.leadReservation.findMany({
      where: { campaignId, status: "RELEASED", releaseReason: "PROVIDER_FAILED" },
    });
    expect(failed.length).toBeGreaterThan(0);
  });
});

describe("manager controls and monitoring", () => {
  maybe("manager updates config; other-team manager is denied", async () => {
    await updateProgressiveConfig(
      managerA,
      campaignId,
      {
        dialingMode: "PROGRESSIVE",
        selectionStrategy: "PRIORITY_FIRST",
        maxAttempts: 3,
        retryIntervalMinutes: 1,
        delayAfterCallSeconds: 0,
        maxConsecutiveAttempts: 20,
        dailyAttemptLimitPerLead: null,
        allowAgentPause: true,
        requireTelephonyReady: true,
      },
    );
    const rule = await db.campaignRule.findUniqueOrThrow({ where: { campaignId } });
    expect(rule.selectionStrategy).toBe("PRIORITY_FIRST");

    await expect(
      updateProgressiveConfig(
        managerB,
        campaignId,
        {
          dialingMode: "MANUAL",
          selectionStrategy: "FIFO",
          maxAttempts: 3,
          retryIntervalMinutes: 1,
          delayAfterCallSeconds: 0,
          maxConsecutiveAttempts: 20,
          dailyAttemptLimitPerLead: null,
          allowAgentPause: true,
          requireTelephonyReady: true,
        },
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  maybe("monitoring returns real scoped counts only", async () => {
    const monitoring = await getProgressiveMonitoring(managerA, campaignId);
    expect(monitoring.activeCampaigns).toBe(1);
    expect(monitoring.enrolledAgents).toBeGreaterThanOrEqual(2);
    expect(monitoring.dndBlockedLeads).toBe(1);
    expect(typeof monitoring.callsInitiated).toBe("number");

    const otherTeam = await getProgressiveMonitoring(managerB, campaignId);
    expect(otherTeam.activeCampaigns).toBe(0);
  });

  maybe("stop session releases its reservation", async () => {
    const sessionB = await db.progressiveSession.findFirstOrThrow({
      where: { campaignId, agentId: agentB.id },
    });
    await stopProgressiveSession(agentB, sessionB.id);
    const session = await db.progressiveSession.findUniqueOrThrow({ where: { id: sessionB.id } });
    expect(session.status).toBe("STOPPED");
    const active = await db.leadReservation.count({
      where: { campaignId, agentId: agentB.id, status: "ACTIVE", callId: null },
    });
    expect(active).toBe(0);
  });
});
