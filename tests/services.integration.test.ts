import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hashPassword } from "@/lib/auth/password";
import {
  isLoginRateLimited,
  recordLoginAttempt,
} from "@/lib/auth/rate-limit";
import { db } from "@/lib/db";
import type { Actor } from "@/lib/auth/authorization";
import {
  changePresence,
  getOrCreatePresence,
  recordHeartbeat,
} from "@/lib/services/presence";
import {
  addTeamMember,
  createTeam,
  getTeamDetail,
  listAssignableAgents,
  listTeams,
  removeTeamMember,
  updateTeam,
} from "@/lib/services/teams";
import {
  createUser,
  getUserDetail,
  listUsers,
  setUserActive,
  updateUser,
} from "@/lib/services/users";
import type { Role } from "@/lib/roles";

const hasTestDatabase = Boolean(process.env.TEST_DATABASE_URL);
const suffix = `${Date.now()}-${randomUUID().slice(0, 8)}`;
const createdUserIds: string[] = [];
const createdTeamIds: string[] = [];
const password = "Integration!Pass2026";

function email(label: string): string {
  return `it-${label}-${suffix}@arthovista.test`;
}

async function createActor(role: Role, label: string): Promise<Actor> {
  const user = await db.user.create({
    data: {
      name: `IT ${label}`,
      email: email(label),
      phone: "+91 90000 00000",
      role,
      passwordHash: await hashPassword(password),
    },
    select: { id: true },
  });

  createdUserIds.push(user.id);

  return { id: user.id, role };
}

describe.skipIf(!hasTestDatabase)("database-backed services", () => {
  beforeAll(async () => {
    await db.$queryRaw`SELECT 1`;
  });

  afterAll(async () => {
    if (createdTeamIds.length > 0) {
      await db.team.deleteMany({ where: { id: { in: createdTeamIds } } });
    }

    if (createdUserIds.length > 0) {
      await db.auditLog.deleteMany({
        where: { entityId: { in: createdUserIds } },
      });
      await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }

    await db.$disconnect();
  });

  it("creates a user with an Argon2id hash and safe audit trail", async () => {
    const admin = await createActor("ADMIN", "admin-create");
    const result = await createUser(admin, {
      name: "Integration Agent",
      email: email("created-agent"),
      phone: "+91 98765 43210",
      role: "AGENT",
      password,
    });
    createdUserIds.push(result.id);

    const stored = await db.user.findUnique({
      where: { id: result.id },
      select: { passwordHash: true, role: true },
    });

    expect(stored?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(stored?.passwordHash).not.toContain(password);
    expect(stored?.role).toBe("AGENT");

    const audit = await db.auditLog.findFirst({
      where: { action: "USER_CREATED", entityId: result.id },
      select: { actorId: true, metadata: true },
    });

    expect(audit?.actorId).toBe(admin.id);
    expect(JSON.stringify(audit?.metadata)).not.toContain(password);

    const detail = await getUserDetail(admin, result.id);
    expect(detail.email).toBe(email("created-agent"));
    expect(JSON.stringify(detail)).not.toContain("passwordHash");
  });

  it("blocks duplicate emails and admin privilege escalation", async () => {
    const admin = await createActor("ADMIN", "admin-guards");

    await createUser(admin, {
      name: "Guard Target",
      email: email("guard-target"),
      phone: "+91 98765 43210",
      role: "AGENT",
      password,
    });

    await expect(
      createUser(admin, {
        name: "Duplicate",
        email: email("guard-target"),
        phone: "+91 98765 43210",
        role: "AGENT",
        password,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    await expect(
      createUser(admin, {
        name: "Escalation",
        email: email("escalation"),
        phone: "+91 98765 43210",
        role: "SUPER_ADMIN",
        password,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const superAdmin = await createActor("SUPER_ADMIN", "super-guard");

    await expect(
      updateUser(admin, superAdmin.id, {
        name: "Changed",
        email: email("super-guard"),
        phone: "+91 90000 00000",
        role: "AGENT",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("blocks self-management and agent access to user lists", async () => {
    const admin = await createActor("ADMIN", "admin-self");
    const agent = await createActor("AGENT", "agent-denied");
    const manager = await createActor("MANAGER", "manager-denied");

    await expect(
      updateUser(admin, admin.id, {
        name: "Self Change",
        email: email("admin-self"),
        phone: "+91 90000 00000",
        role: "AGENT",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(listUsers(agent)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(listUsers(manager)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    const listed = await listUsers(admin, { search: email("agent-denied") });
    expect(listed.users).toHaveLength(1);
    expect(listed.users[0]?.id).toBe(agent.id);
  });

  it("deactivates a user and revokes every session", async () => {
    const admin = await createActor("ADMIN", "admin-deactivate");
    const target = await createUser(admin, {
      name: "Leaving Agent",
      email: email("deactivated"),
      phone: "+91 98765 43210",
      role: "AGENT",
      password,
    });
    createdUserIds.push(target.id);

    await db.session.create({
      data: {
        tokenHash: randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", ""),
        userId: target.id,
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });

    await setUserActive(admin, target.id, false, "127.0.0.1");

    const stored = await db.user.findUnique({
      where: { id: target.id },
      select: { isActive: true },
    });
    const sessions = await db.session.count({ where: { userId: target.id } });

    expect(stored?.isActive).toBe(false);
    expect(sessions).toBe(0);
  });

  it("enforces team scope for managers and allows admin management", async () => {
    const admin = await createActor("ADMIN", "admin-teams");
    const managerA = await createActor("MANAGER", "manager-a");
    const managerB = await createActor("MANAGER", "manager-b");
    const agent = await createActor("AGENT", "team-agent");
    const secondAgent = await createActor("AGENT", "team-agent-2");

    const teamA = await createTeam(admin, {
      name: `IT Sales A ${suffix}`,
      description: "Integration team A",
      managerId: managerA.id,
    });
    const teamB = await createTeam(admin, {
      name: `IT Sales B ${suffix}`,
      description: "Integration team B",
      managerId: managerB.id,
    });
    createdTeamIds.push(teamA.id, teamB.id);

    const assignable = await listAssignableAgents(managerA, teamA.id);
    expect(assignable.map((candidate) => candidate.id)).toContain(agent.id);

    await addTeamMember(managerA, teamA.id, agent.id);

    const detail = await getTeamDetail(managerA, teamA.id);
    expect(detail.members.map((member) => member.userId)).toContain(agent.id);

    await expect(addTeamMember(managerA, teamA.id, agent.id)).rejects.toMatchObject(
      { code: "CONFLICT" },
    );

    await expect(getTeamDetail(managerA, teamB.id)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(addTeamMember(managerA, teamB.id, secondAgent.id)).rejects.toMatchObject(
      { code: "FORBIDDEN" },
    );

    const managerTeams = await listTeams(managerA);
    expect(managerTeams.map((team) => team.id)).toEqual([teamA.id]);

    await expect(listTeams(agent)).rejects.toMatchObject({ code: "FORBIDDEN" });

    await updateTeam(managerA, teamA.id, {
      name: `IT Sales A updated ${suffix}`,
      description: "Updated by manager",
      managerId: managerB.id,
    });

    const afterManagerUpdate = await getTeamDetail(admin, teamA.id);
    expect(afterManagerUpdate.name).toBe(`IT Sales A updated ${suffix}`);
    expect(afterManagerUpdate.manager?.id).toBe(managerA.id);

    await removeTeamMember(managerA, teamA.id, agent.id);
    const empty = await getTeamDetail(managerA, teamA.id);
    expect(empty.members).toHaveLength(0);
  });

  it("rate limits repeated failures for an email and address", async () => {
    const email = `rate-limit-${suffix}@arthovista.test`;
    const ipAddress = `10.99.0.${Math.floor(Math.random() * 200) + 1}`;

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await recordLoginAttempt({ email, ipAddress, success: false });
    }

    await expect(isLoginRateLimited(email, ipAddress)).resolves.toBe(true);
    await expect(
      isLoginRateLimited(`other-${email}`, "10.99.1.250"),
    ).resolves.toBe(false);

    await db.loginAttempt.deleteMany({ where: { email } });
  });

  it("validates presence transitions and records status history", async () => {
    const agent = await createActor("AGENT", "presence-agent");

    const initial = await getOrCreatePresence(agent.id);
    expect(initial.status).toBe("OFFLINE");

    const available = await changePresence(agent.id, "AVAILABLE");
    expect(available.status).toBe("AVAILABLE");

    const onCall = await changePresence(agent.id, "ON_CALL");
    expect(onCall.status).toBe("ON_CALL");

    await expect(changePresence(agent.id, "AVAILABLE")).rejects.toMatchObject({
      code: "INVALID",
    });

    const wrapUp = await changePresence(agent.id, "WRAP_UP");
    expect(wrapUp.status).toBe("WRAP_UP");

    await changePresence(agent.id, "AVAILABLE");

    const events = await db.agentStatusEvent.findMany({
      where: { userId: agent.id },
      orderBy: { startedAt: "asc" },
      select: { previousStatus: true, newStatus: true, endedAt: true },
    });

    expect(events).toHaveLength(4);
    expect(events[0]?.previousStatus).toBe("OFFLINE");
    expect(events[0]?.newStatus).toBe("AVAILABLE");
    expect(events.filter((event) => event.endedAt === null)).toHaveLength(1);

    const firstHeartbeat = await recordHeartbeat(agent.id);
    await new Promise((resolve) => setTimeout(resolve, 5));
    const secondHeartbeat = await recordHeartbeat(agent.id);

    expect(secondHeartbeat.lastHeartbeatAt.getTime()).toBeGreaterThanOrEqual(
      firstHeartbeat.lastHeartbeatAt.getTime(),
    );
  });
});
