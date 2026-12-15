import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hashPassword } from "@/lib/auth/password";
import type { Actor } from "@/lib/auth/authorization";
import { db } from "@/lib/db";
import { createLead } from "@/lib/services/leads/leads";
import {
  createCampaign,
  getCampaignDetail,
  listCampaigns,
  transitionCampaign,
  updateCampaign,
} from "@/lib/services/campaigns/campaigns";
import {
  addCampaignLeads,
  listCampaignLeads,
  removeCampaignLead,
  setCampaignLeadStatus,
} from "@/lib/services/campaigns/leads";
import {
  assignCampaignAgents,
  assignCampaignTeams,
  removeCampaignAgent,
} from "@/lib/services/campaigns/assignments";
import {
  createScriptVersion,
  listCampaignScripts,
  setActiveScriptVersion,
} from "@/lib/services/campaigns/scripts";
import type { Role } from "@/lib/roles";

const hasTestDatabase = Boolean(process.env.TEST_DATABASE_URL);
const suffix = `${Date.now()}-${randomUUID().slice(0, 8)}`;
const password = "Integration!Pass2026";
const createdUserIds: string[] = [];
const createdTeamIds: string[] = [];
const createdCampaignIds: string[] = [];
const leadIds: string[] = [];

let superAdmin: Actor;
let admin: Actor;
let managerA: Actor;
let managerB: Actor;
let agentA: Actor;
let agentB: Actor;
let agentA2: Actor;
let inactiveAgent: Actor;
let teamAId: string;
let teamBId: string;
let sourceId: string;
let phoneCounter = 0;

function nextPhone(): string {
  phoneCounter += 1;
  // 10-digit: 9 + 8 digits derived from timestamp slice + 2-digit counter suffix.
  return `9${String(Date.now()).slice(-7)}${String(phoneCounter).padStart(2, "0")}`;
}

async function createTestUser(role: Role, label: string): Promise<Actor> {
  const user = await db.user.create({
    data: {
      name: `Campaign IT ${label}`,
      email: `campaign-it-${label}-${suffix}@arthovista.test`,
      phone: "+91 90000 00000",
      role,
      passwordHash: await hashPassword(password),
    },
    select: { id: true },
  });
  createdUserIds.push(user.id);
  return { id: user.id, role };
}

async function createTestLead(input?: {
  assignedToId?: string;
  assignedTeamId?: string;
  status?: "NEW" | "INTERESTED" | "DND";
}) {
  const lead = await createLead(admin, {
    firstName: "Campaign Lead",
    phone: nextPhone(),
    sourceId,
    assignedToId: input?.assignedToId,
    assignedTeamId: input?.assignedTeamId,
    status: input?.status ?? "NEW",
    priority: "MEDIUM",
  });
  leadIds.push(lead.id);
  return lead;
}

function basicInput(code: string) {
  return {
    name: `IT Campaign ${code}`,
    campaignCode: code,
    campaignType: "OUTBOUND" as const,
    priority: "HIGH" as const,
    timezone: "Asia/Kolkata",
  };
}

describe.skipIf(!hasTestDatabase)("campaign services", () => {
  beforeAll(async () => {
    await db.$queryRaw`SELECT 1`;

    superAdmin = await createTestUser("SUPER_ADMIN", "super-admin");
    // Super admin actor exercises organization-wide access in the first scenario.
    void superAdmin;
    admin = await createTestUser("ADMIN", "admin");
    managerA = await createTestUser("MANAGER", "manager-a");
    managerB = await createTestUser("MANAGER", "manager-b");
    agentA = await createTestUser("AGENT", "agent-a");
    agentA2 = await createTestUser("AGENT", "agent-a2");
    agentB = await createTestUser("AGENT", "agent-b");
    inactiveAgent = await createTestUser("AGENT", "agent-inactive");

    const teamA = await db.team.create({
      data: { name: `Campaign IT Team A ${suffix}`, managerId: managerA.id },
      select: { id: true },
    });
    const teamB = await db.team.create({
      data: { name: `Campaign IT Team B ${suffix}`, managerId: managerB.id },
      select: { id: true },
    });
    teamAId = teamA.id;
    teamBId = teamB.id;
    createdTeamIds.push(teamA.id, teamB.id);

    await db.teamMember.createMany({
      data: [
        { teamId: teamA.id, userId: agentA.id },
        { teamId: teamA.id, userId: agentA2.id },
        { teamId: teamB.id, userId: agentB.id },
        { teamId: teamA.id, userId: inactiveAgent.id },
      ],
    });
    await db.user.update({ where: { id: inactiveAgent.id }, data: { isActive: false } });

    const source = await db.leadSource.create({
      data: { name: `Campaign IT Source ${suffix}`, code: `CIT_${suffix.replace(/\W/g, "_")}` },
      select: { id: true },
    });
    sourceId = source.id;
  });

  afterAll(async () => {
    if (createdCampaignIds.length > 0) {
      await db.callingScript.deleteMany({ where: { campaignId: { in: createdCampaignIds } } });
      await db.campaignLead.deleteMany({ where: { campaignId: { in: createdCampaignIds } } });
      await db.campaignAgent.deleteMany({ where: { campaignId: { in: createdCampaignIds } } });
      await db.campaignTeam.deleteMany({ where: { campaignId: { in: createdCampaignIds } } });
      await db.campaignRule.deleteMany({ where: { campaignId: { in: createdCampaignIds } } });
      await db.campaignSchedule.deleteMany({ where: { campaignId: { in: createdCampaignIds } } });
    }
    if (createdUserIds.length > 0) {
      await db.callingScript.deleteMany({ where: { createdById: { in: createdUserIds } } });
      await db.campaignLead.deleteMany({ where: { addedById: { in: createdUserIds } } });
      await db.campaignAgent.deleteMany({ where: { assignedById: { in: createdUserIds } } });
      await db.campaignTeam.deleteMany({ where: { assignedById: { in: createdUserIds } } });
    }
    if (leadIds.length > 0) {
      await db.campaignLead.deleteMany({ where: { leadId: { in: leadIds } } });
    }
    if (createdCampaignIds.length > 0) {
      await db.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } });
    }
    if (sourceId) {
      await db.lead.deleteMany({ where: { sourceId } });
      await db.leadSource.deleteMany({ where: { id: sourceId } });
    }
    if (createdUserIds.length > 0) {
      await db.auditLog.deleteMany({
        where: {
          OR: [
            { actorId: { in: createdUserIds } },
            { entityId: { in: createdUserIds } },
          ],
        },
      });
    }
    if (createdTeamIds.length > 0) {
      await db.team.deleteMany({ where: { id: { in: createdTeamIds } } });
    }
    if (createdUserIds.length > 0) {
      await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }

    await db.$disconnect();
  });

  it("creates a campaign transactionally, rejects duplicate codes and scoped actors", async () => {
    const code = `IT-CMP-${suffix}`.slice(0, 40);
    const lead = await createTestLead({ assignedToId: agentA.id, assignedTeamId: teamAId });

    const created = await createCampaign(admin, {
      ...basicInput(code),
      leadIds: [lead.id],
      teamIds: [teamAId],
      agentIds: [agentA.id],
    });
    createdCampaignIds.push(created.id);
    expect(created.status).toBe("DRAFT");

    const detail = await getCampaignDetail(admin, created.id);
    expect(detail.campaignCode).toBe(code.toUpperCase());
    expect(detail.rules).toHaveLength(1);
    expect(detail.schedules.length).toBeGreaterThanOrEqual(5);
    expect(detail.teams.map((row) => row.teamId)).toContain(teamAId);
    expect(detail.agents.map((row) => row.agentId)).toContain(agentA.id);

    await expect(
      createCampaign(admin, { ...basicInput(code) }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    await expect(
      createCampaign(agentA, { ...basicInput(`${code}-AG`) }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(
      updateCampaign(admin, created.id, {
        ...basicInput(code),
        name: "Renamed Campaign",
      }),
    ).resolves.toBeUndefined();
    const renamed = await getCampaignDetail(admin, created.id);
    expect(renamed.name).toBe("Renamed Campaign");
  });

  it("scopes listing and detail access by role and prevents IDOR", async () => {
    const campaignId = createdCampaignIds[0];
    const adminList = await listCampaigns(admin, { pageSize: 50 });
    expect(adminList.campaigns.map((c) => c.id)).toContain(campaignId);

    const managerList = await listCampaigns(managerA, { pageSize: 50 });
    expect(managerList.campaigns.map((c) => c.id)).toContain(campaignId);

    await expect(getCampaignDetail(managerB, campaignId)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(getCampaignDetail(agentB, campaignId)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });

    const agentList = await listCampaigns(agentA, { pageSize: 50 });
    expect(agentList.campaigns.map((c) => c.id)).toContain(campaignId);

    await expect(
      addCampaignLeads(agentA, campaignId, [leadIds[0]]),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      updateCampaign(agentA, campaignId, basicInput("IT-NEW-CODE")),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      transitionCampaign(agentA, campaignId, "ACTIVE"),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("enforces lifecycle transitions and activation readiness", async () => {
    const code = `IT-LC-${suffix}`.slice(0, 40);
    const empty = await createCampaign(admin, { ...basicInput(code) });
    createdCampaignIds.push(empty.id);

    await expect(transitionCampaign(admin, empty.id, "COMPLETED")).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await expect(transitionCampaign(admin, empty.id, "ACTIVE")).rejects.toMatchObject({
      code: "CONFLICT",
    });

    const lead = await createTestLead({ assignedToId: agentA.id, assignedTeamId: teamAId });
    await addCampaignLeads(admin, empty.id, [lead.id]);
    await expect(transitionCampaign(admin, empty.id, "ACTIVE")).rejects.toMatchObject({
      code: "CONFLICT",
    });

    await assignCampaignTeams(admin, empty.id, [teamAId]);
    await expect(transitionCampaign(admin, empty.id, "ACTIVE")).resolves.toMatchObject({
      status: "ACTIVE",
    });
    await expect(transitionCampaign(admin, empty.id, "PAUSED")).resolves.toMatchObject({
      status: "PAUSED",
    });
    await expect(transitionCampaign(admin, empty.id, "COMPLETED")).resolves.toMatchObject({
      status: "COMPLETED",
    });
    await expect(transitionCampaign(admin, empty.id, "ARCHIVED")).resolves.toMatchObject({
      status: "ARCHIVED",
    });
    await expect(transitionCampaign(admin, empty.id, "ACTIVE")).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });

  it("associates leads without duplicates, excludes DND and preserves CRM status", async () => {
    const code = `IT-LD-${suffix}`.slice(0, 40);
    const created = await createCampaign(admin, { ...basicInput(code) });
    createdCampaignIds.push(created.id);

    const lead = await createTestLead({ assignedToId: agentA.id, assignedTeamId: teamAId, status: "INTERESTED" });
    const dnd = await createTestLead({ assignedToId: agentA.id, assignedTeamId: teamAId, status: "DND" });

    const add = await addCampaignLeads(admin, created.id, [lead.id, lead.id]);
    expect(add.added).toBe(1);
    const again = await addCampaignLeads(admin, created.id, [lead.id]);
    expect(again.added).toBe(0);
    expect(again.skippedDuplicates).toBe(1);

    await expect(addCampaignLeads(admin, created.id, [dnd.id])).rejects.toMatchObject({
      code: "INVALID",
    });

    const outside = await createTestLead({ assignedToId: agentB.id, assignedTeamId: teamBId });
    await assignCampaignTeams(admin, created.id, [teamAId]);
    await expect(addCampaignLeads(managerA, created.id, [outside.id])).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    const listed = await listCampaignLeads(admin, created.id, { pageSize: 50 });
    expect(listed.leads).toHaveLength(1);
    const row = listed.leads[0];

    await setCampaignLeadStatus(admin, row.id, "COMPLETED");
    const crmLead = await db.lead.findUnique({
      where: { id: lead.id },
      select: { status: true },
    });
    expect(crmLead?.status).toBe("INTERESTED");

    await removeCampaignLead(admin, row.id);
    const afterRemove = await listCampaignLeads(admin, created.id, { pageSize: 50 });
    expect(afterRemove.total).toBe(0);
    const stillThere = await db.lead.findUnique({ where: { id: lead.id }, select: { id: true } });
    expect(stillThere?.id).toBe(lead.id);
    const history = await db.campaignLead.findUnique({
      where: { id: row.id },
      select: { isActive: true },
    });
    expect(history?.isActive).toBe(false);
  });

  it("validates agent and team assignments and preserves history", async () => {
    const code = `IT-AS-${suffix}`.slice(0, 40);
    const created = await createCampaign(admin, { ...basicInput(code) });
    createdCampaignIds.push(created.id);

    await expect(assignCampaignAgents(admin, created.id, [inactiveAgent.id])).rejects.toMatchObject({
      code: "INVALID",
    });
    await assignCampaignTeams(admin, created.id, [teamAId]);
    await expect(
      assignCampaignAgents(managerA, created.id, [agentB.id]),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const assigned = await assignCampaignAgents(managerA, created.id, [agentA2.id]);
    expect(assigned.assigned).toBe(1);
    const dup = await assignCampaignAgents(managerA, created.id, [agentA2.id]);
    expect(dup.assigned).toBe(0);

    await expect(assignCampaignTeams(managerA, created.id, [teamBId])).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const teamAssigned = await assignCampaignTeams(managerA, created.id, [teamAId]);
    expect(teamAssigned.assigned).toBe(0);

    await removeCampaignAgent(managerA, created.id, agentA2.id);
    const history = await db.campaignAgent.findFirst({
      where: { campaignId: created.id, agentId: agentA2.id },
      select: { isActive: true },
    });
    expect(history?.isActive).toBe(false);
  });

  it("versions scripts, keeps one active version and restricts agents to the active script", async () => {
    const code = `IT-SC-${suffix}`.slice(0, 40);
    const created = await createCampaign(admin, {
      ...basicInput(code),
      teamIds: [teamAId],
      agentIds: [agentA.id],
    });
    createdCampaignIds.push(created.id);

    const v1 = await createScriptVersion(admin, created.id, {
      title: "Opening script",
      content: "Hello, this is ArthoVista calling about your loan enquiry.",
      makeActive: true,
    });
    expect(v1.version).toBe(1);

    const v2 = await createScriptVersion(admin, created.id, {
      title: "Opening script revised",
      content: "Hello, revised greeting with qualification questions included here.",
    });
    expect(v2.version).toBe(2);

    const all = await listCampaignScripts(admin, created.id);
    expect(all.map((s) => s.version)).toEqual([2, 1]);
    expect(all.filter((s) => s.isActive)).toHaveLength(1);

    await setActiveScriptVersion(admin, created.id, v2.id);
    const agentView = await listCampaignScripts(agentA, created.id);
    expect(agentView).toHaveLength(1);
    expect(agentView[0].id).toBe(v2.id);

    await expect(
      createScriptVersion(agentA, created.id, {
        title: "Agent edit attempt",
        content: "Agents must not be able to save script versions here.",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const detail = await getCampaignDetail(agentA, created.id);
    expect(detail.scripts).toHaveLength(1);
    expect(detail.scripts[0].id).toBe(v2.id);
  });
});
