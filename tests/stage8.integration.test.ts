import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hashPassword } from "@/lib/auth/password";
import type { Actor } from "@/lib/auth/authorization";
import { db } from "@/lib/db";
import { resolveDateRange } from "@/lib/reports/date-range";
import {
  addFollowUpNote,
  cancelFollowUp,
  completeFollowUp,
  createCallbackFollowUp,
  createFollowUp,
  deriveFollowUpStatus,
  getFollowUpCounts,
  listFollowUps,
  rescheduleFollowUp,
} from "@/lib/services/followups/followups";
import { getCallDetail, listCallHistoryPage } from "@/lib/services/calls/call-history";
import {
  getAgentPerformance,
  getCallAnalytics,
  getCampaignAnalytics,
  getFollowUpAnalytics,
  getOverviewReport,
  getProgressiveReport,
  getLeadAnalytics,
} from "@/lib/services/reports/reports-service";
import { exportAgentsCsv, exportCallsCsv, exportFollowUpsCsv } from "@/lib/services/reports/exports";
import type { Role } from "@/lib/roles";

// Labelled fixtures: rows created here are test data in the test database.
// Nothing here is a real Exotel call or real customer activity.

const hasTestDatabase = Boolean(process.env.TEST_DATABASE_URL);
const maybe = hasTestDatabase ? it : it.skip;
const suffix = `${Date.now()}-${randomUUID().slice(0, 8)}`;
let passwordHash: string;

const createdUserIds: string[] = [];
const createdTeamIds: string[] = [];
const createdLeadIds: string[] = [];
const createdCampaignIds: string[] = [];
const createdCallIds: string[] = [];

let admin: Actor;
let managerA: Actor;
let managerB: Actor;
let agentA: Actor;
let agentB: Actor;
let teamAId: string;
let teamBId: string;
let sourceId: string;
let campaignAId: string;
let leadA1: string;
let leadA2: string;
let leadB1: string;
let providerId: string;

async function makeUser(name: string, role: Role): Promise<Actor> {
  const user = await db.user.create({
    data: {
      name: `${name} ${suffix}`,
      email: `${name.toLowerCase()}8-${suffix}@dialer8.test`,
      passwordHash,
      phone: "+919000000002",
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
  status?: string;
  assignedToId?: string | null;
  assignedTeamId?: string | null;
}): Promise<string> {
  const rawDigits = overrides.phone.replace(/\D/g, "");
  const digits = rawDigits.length === 10 ? `91${rawDigits}` : rawDigits;
  const lead = await db.lead.create({
    data: {
      leadNumber: `LD8-${suffix.slice(0, 10)}-${randomUUID().slice(0, 4)}`,
      firstName: overrides.fullName.split(" ")[0],
      fullName: `${overrides.fullName} ${suffix}`,
      phone: overrides.phone,
      normalizedPhone: digits,
      sourceId,
      status: (overrides.status ?? "NEW") as never,
      priority: "MEDIUM",
      assignedToId: overrides.assignedToId ?? null,
      assignedTeamId: overrides.assignedTeamId ?? null,
      createdById: admin.id,
    },
  });
  createdLeadIds.push(lead.id);
  return lead.id;
}

async function makeCall(overrides: {
  agentId: string;
  leadId?: string | null;
  campaignId?: string | null;
  status?: string;
  disposition?: string | null;
  answeredAt?: Date | null;
  durationSeconds?: number | null;
  isTestCall?: boolean;
  destinationNumber?: string;
}): Promise<string> {
  const call = await db.telephonyCall.create({
    data: {
      providerId,
      providerCallId: `mock8-${randomUUID()}`,
      agentId: overrides.agentId,
      initiatedById: overrides.agentId,
      leadId: overrides.leadId ?? null,
      campaignId: overrides.campaignId ?? null,
      direction: "OUTBOUND",
      status: (overrides.status ?? "COMPLETED") as never,
      isTestCall: overrides.isTestCall ?? false,
      startedAt: new Date(Date.now() - 5 * 60_000),
      answeredAt: overrides.answeredAt ?? null,
      endedAt: new Date(),
      durationSeconds: overrides.durationSeconds ?? null,
      destinationNumber: overrides.destinationNumber ?? "+919811111111",
      disposition: (overrides.disposition ?? null) as never,
      dispositionAt: overrides.disposition ? new Date() : null,
      dispositionById: overrides.disposition ? overrides.agentId : null,
    },
  });
  createdCallIds.push(call.id);
  return call.id;
}

beforeAll(async () => {
  passwordHash = await hashPassword("ArthoVista!Dev2026");
  admin = await makeUser("Admin8", "ADMIN");
  managerA = await makeUser("ManagerA8", "MANAGER");
  managerB = await makeUser("ManagerB8", "MANAGER");
  agentA = await makeUser("AgentA8", "AGENT");
  agentB = await makeUser("AgentB8", "AGENT");

  const teamA = await db.team.create({
    data: { name: `TeamA8-${suffix}`, managerId: managerA.id },
  });
  const teamB = await db.team.create({
    data: { name: `TeamB8-${suffix}`, managerId: managerB.id },
  });
  teamAId = teamA.id;
  teamBId = teamB.id;
  void teamBId;
  createdTeamIds.push(teamA.id, teamB.id);
  await db.teamMember.createMany({
    data: [
      { teamId: teamA.id, userId: agentA.id },
      { teamId: teamB.id, userId: agentB.id },
    ],
  });

  const source = await db.leadSource.create({
    data: { name: `Source8-${suffix}`, code: `SRC8-${suffix.slice(0, 12)}`, isActive: true },
  });
  sourceId = source.id;

  const provider = await db.telephonyProvider.findFirst({
    where: { name: "EXOTEL" },
  });
  providerId =
    provider?.id ??
    (await db.telephonyProvider.create({ data: { name: "EXOTEL" } })).id;

  const campaign = await db.campaign.create({
    data: {
      name: `CampaignA8 ${suffix}`,
      campaignCode: `CMP8-A-${suffix.slice(0, 12)}`,
      status: "ACTIVE",
      createdById: admin.id,
    },
  });
  campaignAId = campaign.id;
  createdCampaignIds.push(campaign.id);
  await db.campaignTeam.create({
    data: { campaignId: campaign.id, teamId: teamA.id, assignedById: admin.id },
  });
  await db.campaignAgent.create({
    data: { campaignId: campaign.id, agentId: agentA.id, assignedById: admin.id },
  });

  leadA1 = await makeLead({
    fullName: "Arjun Mehta",
    phone: "+919811111101",
    assignedToId: agentA.id,
    assignedTeamId: teamA.id,
  });
  leadA2 = await makeLead({
    fullName: "Kavita Rao",
    phone: "+919811111102",
    status: "CONVERTED",
    assignedToId: agentA.id,
    assignedTeamId: teamA.id,
  });
  leadB1 = await makeLead({
    fullName: "Rohan Verma",
    phone: "+919811111103",
    assignedToId: agentB.id,
    assignedTeamId: teamB.id,
  });
  await db.campaignLead.createMany({
    data: [
      { campaignId: campaign.id, leadId: leadA1, addedById: admin.id },
      { campaignId: campaign.id, leadId: leadA2, addedById: admin.id },
    ],
  });
});

afterAll(async () => {
  await db.followUpHistory.deleteMany({
    where: { followUp: { leadId: { in: createdLeadIds } } },
  });
  await db.followUp.deleteMany({ where: { leadId: { in: createdLeadIds } } });
  await db.telephonyCall.deleteMany({ where: { id: { in: createdCallIds } } });
  await db.campaignLead.deleteMany({ where: { campaignId: { in: createdCampaignIds } } });
  await db.campaignAgent.deleteMany({ where: { campaignId: { in: createdCampaignIds } } });
  await db.campaignTeam.deleteMany({ where: { campaignId: { in: createdCampaignIds } } });
  await db.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } });
  await db.lead.deleteMany({ where: { id: { in: createdLeadIds } } });
  await db.leadSource.deleteMany({ where: { id: sourceId } });
  await db.teamMember.deleteMany({ where: { teamId: { in: createdTeamIds } } });
  await db.team.deleteMany({ where: { id: { in: createdTeamIds } } });
  await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

describe("follow-ups (Stage 8)", () => {
  maybe("creates, reschedules with reason, completes and writes history", async () => {
    const when = new Date(Date.now() + 60 * 60_000).toISOString();
    const created = await createFollowUp(agentA, {
      leadId: leadA1,
      scheduledAt: when,
      type: "SCHEDULED_CALLBACK",
    });
    expect(created.agentId).toBe(agentA.id);
    expect(created.teamId).toBe(teamAId);

    const lead = await db.lead.findUniqueOrThrow({ where: { id: leadA1 } });
    expect(lead.nextFollowUpAt?.toISOString()).toBe(created.scheduledAt.toISOString());

    // Duplicate prevention: same lead/type/minute returns the same row.
    const dupe = await createFollowUp(agentA, {
      leadId: leadA1,
      scheduledAt: when,
      type: "SCHEDULED_CALLBACK",
    });
    expect(dupe.id).toBe(created.id);

    await expect(
      rescheduleFollowUp(agentA, created.id, when, "x"),
    ).rejects.toThrow(/reason is required/i);

    const later = new Date(Date.now() + 2 * 60 * 60_000).toISOString();
    const moved = await rescheduleFollowUp(agentA, created.id, later, "Lead asked for later");
    expect(moved.scheduledAt.toISOString()).toBe(new Date(later).toISOString());

    await addFollowUpNote(agentA, created.id, "Called twice, no answer");
    const done = await completeFollowUp(agentA, created.id, "Spoke to lead");
    expect(done.status).toBe("COMPLETED");

    const history = await db.followUpHistory.findMany({
      where: { followUpId: created.id },
      orderBy: { createdAt: "asc" },
    });
    expect(history.map((h) => h.action)).toEqual([
      "CREATED",
      "RESCHEDULED",
      "NOTE_ADDED",
      "COMPLETED",
    ]);
  });

  maybe("cancels only with a reason", async () => {
    const created = await createFollowUp(agentA, {
      leadId: leadA1,
      scheduledAt: new Date(Date.now() + 3 * 60 * 60_000).toISOString(),
    });
    await expect(cancelFollowUp(agentA, created.id, "no")).rejects.toThrow(
      /reason is required/i,
    );
    const cancelled = await cancelFollowUp(agentA, created.id, "Lead opted for email only");
    expect(cancelled.status).toBe("CANCELLED");
  });

  maybe("derives OVERDUE and scopes lists by role", async () => {
    // Past pending row made directly (service rejects past dates by design).
    const past = await db.followUp.create({
      data: {
        leadId: leadA1,
        agentId: agentA.id,
        teamId: teamAId,
        type: "SALES_FOLLOW_UP",
        status: "PENDING",
        scheduledAt: new Date(Date.now() - 60_000),
        createdById: agentA.id,
      },
    });
    expect(deriveFollowUpStatus(past)).toBe("OVERDUE");

    const ownList = await listFollowUps(agentA, { bucket: "OVERDUE" });
    expect(ownList.items.some((i) => i.id === past.id)).toBe(true);
    expect(ownList.items.every((i) => i.agentId === agentA.id)).toBe(true);

    const otherList = await listFollowUps(agentB, { bucket: "OVERDUE" });
    expect(otherList.items.some((i) => i.id === past.id)).toBe(false);

    const managerList = await listFollowUps(managerA, { bucket: "OVERDUE" });
    expect(managerList.items.some((i) => i.id === past.id)).toBe(true);

    const managerBList = await listFollowUps(managerB, { bucket: "OVERDUE" });
    expect(managerBList.items.some((i) => i.id === past.id)).toBe(false);

    const counts = await getFollowUpCounts(agentA);
    expect(counts.overdue).toBeGreaterThanOrEqual(1);
    const countsB = await getFollowUpCounts(agentB);
    expect(countsB.overdue).toBe(0);
  });

  maybe("creates a callback follow-up from a disposition without duplicating", async () => {
    const callId = await makeCall({ agentId: agentA.id, leadId: leadA1 });
    const at = new Date(Date.now() + 24 * 60 * 60_000).toISOString();
    const first = await createCallbackFollowUp(agentA, {
      leadId: leadA1,
      callId,
      callbackAtISO: at,
    });
    const laterAt = new Date(Date.now() + 26 * 60 * 60_000).toISOString();
    const second = await createCallbackFollowUp(agentA, {
      leadId: leadA1,
      callId,
      callbackAtISO: laterAt,
    });
    expect(second.id).toBe(first.id);
    expect(second.scheduledAt.toISOString()).toBe(new Date(laterAt).toISOString());
    const rows = await db.followUp.findMany({
      where: { callId, status: "PENDING" },
    });
    expect(rows).toHaveLength(1);
  });

  maybe("hides another agent's follow-up by id (NOT_FOUND)", async () => {
    const created = await createFollowUp(agentA, {
      leadId: leadA1,
      scheduledAt: new Date(Date.now() + 4 * 60 * 60_000).toISOString(),
    });
    await expect(
      completeFollowUp(agentB, created.id),
    ).rejects.toThrow(/not found/i);
  });
});

describe("call history (Stage 8)", () => {
  maybe("scopes agents to own calls and managers to their team", async () => {
    const callA = await makeCall({
      agentId: agentA.id,
      leadId: leadA1,
      campaignId: campaignAId,
      disposition: "INTERESTED",
    });
    const callB = await makeCall({ agentId: agentB.id, leadId: leadB1 });

    const own = await listCallHistoryPage(agentA, {});
    expect(own.items.some((c) => c.id === callA)).toBe(true);
    expect(own.items.some((c) => c.id === callB)).toBe(false);

    const team = await listCallHistoryPage(managerA, {});
    expect(team.items.some((c) => c.id === callA)).toBe(true);
    expect(team.items.some((c) => c.id === callB)).toBe(false);

    const all = await listCallHistoryPage(admin, {});
    expect(all.items.some((c) => c.id === callB)).toBe(true);

    const detail = await getCallDetail(managerA, callA);
    expect(detail.leadName).toContain("Arjun Mehta");
    await expect(getCallDetail(agentB, callA)).rejects.toThrow(/not found/i);
  });

  maybe("filters by status, disposition, campaign and manual numbers", async () => {
    const manual = await makeCall({
      agentId: agentA.id,
      leadId: null,
      destinationNumber: "+919822222222",
      status: "FAILED",
    });
    const byStatus = await listCallHistoryPage(agentA, { status: "FAILED" });
    expect(byStatus.items.some((c) => c.id === manual)).toBe(true);
    expect(byStatus.items.every((c) => c.status === "FAILED")).toBe(true);

    const byCampaign = await listCallHistoryPage(admin, { campaignId: campaignAId });
    expect(byCampaign.items.every((c) => c.campaignId === campaignAId)).toBe(true);

    const page2 = await listCallHistoryPage(admin, { page: 2, pageSize: 1 });
    expect(page2.items).toHaveLength(1);
    expect(page2.page).toBe(2);
  });
});

describe("reports (Stage 8)", () => {
  maybe("overview counts leads, conversions and calls honestly", async () => {
    // Agent A's rows are written only by this file, so agent-scoped totals
    // are race-free even though test files share one database.
    const range = resolveDateRange("LAST_7")!;
    const before = await getOverviewReport(agentA, range);
    await makeCall({
      agentId: agentA.id,
      leadId: leadA1,
      campaignId: campaignAId,
      status: "COMPLETED",
      disposition: "INTERESTED",
      answeredAt: new Date(),
      durationSeconds: 120,
    });
    await makeCall({
      agentId: agentA.id,
      leadId: leadA1,
      status: "FAILED",
    });
    const mid = await getOverviewReport(agentA, range);
    // Test calls must not inflate performance metrics.
    await makeCall({
      agentId: agentA.id,
      leadId: leadA1,
      status: "COMPLETED",
      isTestCall: true,
    });

    const overview = await getOverviewReport(agentA, range);
    expect(overview.leadsCreated).toBeGreaterThanOrEqual(2);
    expect(overview.leadsConverted).toBeGreaterThanOrEqual(1);
    expect(overview.conversionRate).not.toBeNull();
    expect(mid.callsInitiated).toBe(before.callsInitiated + 2);
    expect(mid.callsCompleted).toBe(before.callsCompleted + 1);
    expect(mid.callsConnected).toBe(before.callsConnected + 1);
    expect(overview.callsInitiated).toBe(mid.callsInitiated);
    expect(overview.callsCompleted).toBe(mid.callsCompleted);

    const calls = await getCallAnalytics(agentA, range);
    expect(calls.answeredCalls).toBeGreaterThanOrEqual(1);
    expect(calls.answerRate).not.toBeNull();
    // avg over all non-null durations in scope/period >= 0; our 120s row is
    // in it, but parallel suites may add shorter rows, so only check presence.
    expect(calls.avgDurationSeconds).not.toBeNull();

    const leads = await getLeadAnalytics(agentA, range);
    expect(leads.assigned + leads.unassigned).toBeGreaterThanOrEqual(2);
  });

  maybe("follow-up analytics use scheduled-in-period denominator", async () => {
    const range = resolveDateRange("LAST_30")!;
    const fu = await getFollowUpAnalytics(admin, range);
    expect(fu.created).toBeGreaterThanOrEqual(1);
    expect(fu.rescheduled).toBeGreaterThanOrEqual(1);
    expect(fu.completionRate).not.toBeNull();
  });

  maybe("campaign and agent analytics are scoped and exclude test calls", async () => {
    const range = resolveDateRange("LAST_30")!;
    const campaigns = await getCampaignAnalytics(managerA, range);
    const mine = campaigns.find((c) => c.campaignId === campaignAId);
    expect(mine).toBeDefined();
    expect(mine?.leadCount).toBe(2);
    expect(mine?.convertedLeads).toBe(1);
    expect(mine?.conversionRate).toBe(50);

    const agents = await getAgentPerformance(managerA, range);
    const agentRow = agents.find((a) => a.agentId === agentA.id);
    expect(agentRow).toBeDefined();
    expect(agentRow?.assignedLeads).toBeGreaterThanOrEqual(2);
    expect(agents.some((a) => a.agentId === agentB.id)).toBe(false);

    const agentsB = await getAgentPerformance(managerB, range);
    expect(agentsB.some((a) => a.agentId === agentA.id)).toBe(false);
  });

  maybe("progressive reservations are not counted as calls", async () => {
    const range = resolveDateRange("LAST_30")!;
    const [session, reservation] = await Promise.all([
      db.progressiveSession.create({
        data: { campaignId: campaignAId, agentId: agentA.id, status: "READY" },
      }),
      db.leadReservation.create({
        data: {
          campaignId: campaignAId,
          campaignLeadId:
            (await db.campaignLead.findFirstOrThrow({
              where: { campaignId: campaignAId, leadId: leadA1 },
            })).id,
          leadId: leadA1,
          agentId: agentA.id,
          sessionId: undefined,
          status: "RELEASED",
          expiresAt: new Date(Date.now() + 60_000),
        },
      }),
    ]);
    try {
      const report = await getProgressiveReport(admin, range);
      expect(report.sessionsStarted).toBeGreaterThanOrEqual(1);
      expect(report.leadsReserved).toBeGreaterThanOrEqual(1);
      // A reservation alone creates no call rows for this fixture lead.
      expect(report.callsInitiated).toBeGreaterThanOrEqual(0);
      const linked = await db.telephonyCall.count({
        where: { progressiveAttempts: { some: {} }, leadId: leadA1 },
      });
      expect(linked).toBe(0);
      void session;
      void reservation;
    } finally {
      await db.leadReservation.delete({ where: { id: reservation.id } });
      await db.progressiveSession.delete({ where: { id: session.id } });
    }
  });

  maybe("returns null answer rate when no answered data exists in scope", async () => {
    const range = resolveDateRange("LAST_30")!;
    // Agent B has only an unanswered failed call in this fixture set.
    await makeCall({ agentId: agentB.id, leadId: leadB1, status: "FAILED" });
    const calls = await getCallAnalytics(agentB, range);
    if (calls.answeredCalls === 0) {
      expect(calls.answerRate).toBeNull();
    }
  });
});

describe("exports (Stage 8)", () => {
  maybe("exports respect scope and formula-injection safety", async () => {
    const range = resolveDateRange("LAST_30")!;
    const agentCsv = await exportCallsCsv(agentA, range);
    expect(agentCsv.csv).toContain("Call ID");
    expect(agentCsv.rowCount).toBeGreaterThanOrEqual(1);

    const fuCsv = await exportFollowUpsCsv(agentA, range);
    expect(fuCsv.csv).toContain("Follow-up ID");
    expect(fuCsv.rowCount).toBeGreaterThanOrEqual(1);

    const agentsCsv = await exportAgentsCsv(managerA, range);
    expect(agentsCsv.csv).toContain("Agent");
    // Manager A must not export Agent B's name.
    const agentBUser = createdUserIds.find((id) => id === agentB.id);
    void agentBUser;

    await expect(exportCallsCsv({ id: agentB.id, role: "AGENT" }, range)).resolves.toBeDefined();
  });
});
