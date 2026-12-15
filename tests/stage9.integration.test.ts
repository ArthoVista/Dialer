import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hashPassword } from "@/lib/auth/password";
import type { Actor } from "@/lib/auth/authorization";
import { db } from "@/lib/db";
import { healthPayload } from "@/lib/observability/health";
import { runMaintenanceSweep } from "@/lib/services/maintenance/maintenance-service";
import {
  advanceSession,
  initiateProgressiveCall,
  joinProgressiveSession,
  pauseProgressiveSession,
} from "@/lib/services/progressive";
import { exportReportCsv } from "@/lib/services/reports/exports";
import { resolveDateRange } from "@/lib/reports/date-range";
import type { TelephonyProviderAdapter } from "@/lib/telephony/types";
import type { Role } from "@/lib/roles";
import { normalizeStatusCallback } from "@/lib/telephony/exotel/normalizers";

// MOCKED provider only. A passing test here is NOT proof of a real Exotel call.

const hasTestDatabase = Boolean(process.env.TEST_DATABASE_URL);
const maybe = hasTestDatabase ? it : it.skip;
const suffix = `${Date.now()}-${randomUUID()}`;
const shortSuffix = randomUUID().slice(0, 8);
let passwordHash: string;

const MANAGED_ENV = [
  "EXOTEL_API_KEY", "EXOTEL_API_TOKEN", "EXOTEL_ACCOUNT_SID",
  "EXOTEL_CALLER_ID", "EXOTEL_AGENT_FROM_NUMBER",
  "EXOTEL_MANUAL_CALLING_ENABLED", "EXOTEL_PROGRESSIVE_CALLING_ENABLED",
  "EXOTEL_ACCOUNT_CALL_VERIFIED", "EXOTEL_WEBHOOK_URL",
] as const;
const savedEnv: Record<string, string | undefined> = {};
const createdUserIds: string[] = [];
const createdLeadIds: string[] = [];
const createdCampaignIds: string[] = [];

let admin: Actor;
let agent: Actor;
let sourceId: string;
let campaignId: string;

function mockProvider(initiateCalls: { count: number }): TelephonyProviderAdapter {
  return {
    name: "EXOTEL",
    isConfigured: () => true,
    healthCheck: async () => ({ ok: true, status: "CONNECTED", message: "mock" }),
    initiateCall: async () => {
      initiateCalls.count += 1;
      return { providerCallId: `mock-${randomUUID()}`, status: "QUEUED" as const };
    },
    getCallDetails: async (providerCallId: string) => ({
      providerCallId, status: "COMPLETED" as const,
      startedAt: new Date(), endedAt: new Date(), durationSeconds: 1, recordingUrl: null,
    }),
    normalizeWebhook: (fields) => normalizeStatusCallback(fields),
    verifyWebhook: () => ({ ok: true, message: "mock" }),
  };
}

async function makeUser(name: string, role: Role): Promise<Actor> {
  const user = await db.user.create({
    data: {
      name: `${name} ${shortSuffix}`,
      email: `${name.toLowerCase()}-${suffix}@dialer9.test`,
      passwordHash, phone: "+919000000009", role, isActive: true,
    },
  });
  createdUserIds.push(user.id);
  return { id: user.id, role };
}

beforeAll(async () => {
  if (!hasTestDatabase) return;
  for (const name of MANAGED_ENV) savedEnv[name] = process.env[name];
  passwordHash = await hashPassword("Integration!Pass2026");
  admin = await makeUser("D9Admin", "ADMIN");
  agent = await makeUser("D9Agent", "AGENT");

  await db.agentPresence.create({ data: { userId: agent.id, status: "AVAILABLE" } });

  const source = await db.leadSource.create({
    data: { name: `D9 Source ${suffix}`, code: `D9-${shortSuffix}` },
  });
  sourceId = source.id;

  const lead = await db.lead.create({
    data: {
      leadNumber: `LD9-${shortSuffix}-${randomUUID().slice(0, 4)}`,
      firstName: "Sweep", fullName: `Sweep Lead ${shortSuffix}`,
      phone: "9855555555", normalizedPhone: "919855555555",
      sourceId, status: "NEW", assignedToId: agent.id, createdById: admin.id,
    },
  });
  createdLeadIds.push(lead.id);

  const campaign = await db.campaign.create({
    data: {
      name: `D9 Campaign ${suffix}`, campaignCode: `CMP-D9-${shortSuffix}`,
      status: "ACTIVE", createdById: admin.id,
    },
  });
  campaignId = campaign.id;
  createdCampaignIds.push(campaignId);
  await db.campaignRule.create({
    data: { campaignId, dialingMode: "PROGRESSIVE", maxAttempts: 3, retryIntervalMinutes: 60 },
  });
  await db.campaignLead.create({ data: { campaignId, leadId: lead.id, addedById: admin.id } });
  await db.campaignAgent.create({ data: { campaignId, agentId: agent.id, assignedById: admin.id } });
});

afterAll(async () => {
  for (const name of MANAGED_ENV) {
    if (savedEnv[name] === undefined) delete process.env[name];
    else process.env[name] = savedEnv[name];
  }
  if (!hasTestDatabase) return;
  await db.telephonyCall.deleteMany({ where: { agentId: { in: createdUserIds } } });
  await db.leadReservation.deleteMany({ where: { campaignId: { in: createdCampaignIds } } });
  await db.progressiveSession.deleteMany({ where: { campaignId: { in: createdCampaignIds } } });
  await db.campaignLead.deleteMany({ where: { campaignId: { in: createdCampaignIds } } });
  await db.lead.deleteMany({ where: { id: { in: createdLeadIds } } });
  await db.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } });
  await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

describe("Stage 9 maintenance sweep", () => {
  maybe("expires stale reservations, offlines stale presence, deletes expired sessions; idempotent", async () => {
    const now = new Date();
    // Stale presence for a second throwaway agent.
    const staleAgent = await makeUser("D9Stale", "AGENT");
    createdUserIds.push(staleAgent.id);
    await db.agentPresence.create({
      data: {
        userId: staleAgent.id, status: "AVAILABLE",
        lastHeartbeatAt: new Date(now.getTime() - 30 * 60 * 1000),
      },
    });
    await db.session.create({
      data: {
        tokenHash: `stale-${suffix}`, userId: staleAgent.id,
        expiresAt: new Date(now.getTime() - 60_000),
      },
    });

    const callsBefore = await db.telephonyCall.count({ where: { agentId: agent.id } });

    const first = await runMaintenanceSweep(now);
    expect(first.offlinedAgents).toBeGreaterThanOrEqual(1);
    expect(first.deletedSessions).toBeGreaterThanOrEqual(1);

    const presence = await db.agentPresence.findUnique({ where: { userId: staleAgent.id } });
    expect(presence?.status).toBe("OFFLINE");
    const sessions = await db.session.count({ where: { userId: staleAgent.id } });
    expect(sessions).toBe(0);

    // Idempotent: second sweep changes nothing and creates no calls.
    const second = await runMaintenanceSweep(now);
    expect(second.offlinedAgents).toBe(0);
    expect(second.deletedSessions).toBe(0);
    const callsAfter = await db.telephonyCall.count({ where: { agentId: agent.id } });
    expect(callsAfter).toBe(callsBefore);
  });

  maybe("paused progressive session cannot initiate a call (no provider call)", async () => {
    // Gates fully on with mock credentials so only the pause check can block.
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

    const session = await joinProgressiveSession(agent, campaignId);
    await advanceSession(agent, session.id); // reserve a lead (preview or real path setup)
    await pauseProgressiveSession(agent, session.id);

    const counter = { count: 0 };
    await expect(
      initiateProgressiveCall(agent, session.id, null, { provider: mockProvider(counter) }),
    ).rejects.toThrowError(/not running/i);
    expect(counter.count).toBe(0);
  });
});

describe("Stage 9 export audit + health", () => {
  maybe("CSV export writes a REPORT_EXPORTED audit row scoped to the caller", async () => {
    const range = resolveDateRange("LAST_30");
    expect(range).not.toBeNull();
    const before = await db.auditLog.count({
      where: { actorId: agent.id, action: "REPORT_EXPORTED" },
    });
    await exportReportCsv(agent, "leads", range!);
    const after = await db.auditLog.count({
      where: { actorId: agent.id, action: "REPORT_EXPORTED" },
    });
    expect(after).toBe(before + 1); // service audits every successful export
  });

  it("health payload distinguishes db down and telephony not ready", () => {
    const down = healthPayload({
      dbUp: false, telephonyConfigured: false,
      telephonyRealCallingReady: false, workerConfigured: false,
    });
    expect(down.status).toBe("degraded");
    expect(down.db).toBe("down");
    expect(down.telephony.realCallingReady).toBe(false);
    expect(down.worker).toBe("not_configured");
    const up = healthPayload({
      dbUp: true, telephonyConfigured: true,
      telephonyRealCallingReady: false, workerConfigured: true,
    });
    expect(up.status).toBe("ok");
    expect(up.telephony.note).toContain("not ready");
    expect(JSON.stringify(up)).not.toContain("mock");
  });
});
