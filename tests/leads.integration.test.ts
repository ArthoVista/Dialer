import { randomUUID } from "node:crypto";

import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hashPassword } from "@/lib/auth/password";
import type { Actor } from "@/lib/auth/authorization";
import { db } from "@/lib/db";
import {
  addLeadNote,
  archiveLead,
  assignLead,
  bulkChangeStatus,
  changeLeadStatus,
  checkLeadDuplicates,
  createLead,
  getLeadDetail,
  listLeads,
  updateLead,
} from "@/lib/services/leads/leads";
import {
  configureLeadImport,
  createLeadImport,
  processLeadImport,
} from "@/lib/services/leads/imports";
import { autoMapHeaders } from "@/lib/leads/import/mapping";
import type { Role } from "@/lib/roles";

const hasTestDatabase = Boolean(process.env.TEST_DATABASE_URL);
const suffix = `${Date.now()}-${randomUUID().slice(0, 8)}`;
const password = "Integration!Pass2026";
const createdUserIds: string[] = [];
const createdTeamIds: string[] = [];

let admin: Actor;
let managerA: Actor;
let managerB: Actor;
let agentA: Actor;
let agentB: Actor;
let sourceId: string;
let sourceName: string;
let teamAId: string;
let teamBId: string;
let phoneCounter = 0;

function nextPhone(): string {
  phoneCounter += 1;
  return `98${String(Date.now()).slice(-6)}${String(phoneCounter).padStart(2, "0")}`;
}

async function createTestUser(role: Role, label: string): Promise<Actor> {
  const user = await db.user.create({
    data: {
      name: `Lead IT ${label}`,
      email: `lead-it-${label}-${suffix}@arthovista.test`,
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
  phone?: string;
  name?: string;
}) {
  return createLead(admin, {
    firstName: input?.name ?? "Lead Person",
    phone: input?.phone ?? nextPhone(),
    sourceId,
    assignedToId: input?.assignedToId,
    assignedTeamId: input?.assignedTeamId,
    status: "NEW",
    priority: "MEDIUM",
  });
}

describe.skipIf(!hasTestDatabase)("lead CRM services", () => {
  beforeAll(async () => {
    await db.$queryRaw`SELECT 1`;

    admin = await createTestUser("ADMIN", "admin");
    managerA = await createTestUser("MANAGER", "manager-a");
    managerB = await createTestUser("MANAGER", "manager-b");
    agentA = await createTestUser("AGENT", "agent-a");
    agentB = await createTestUser("AGENT", "agent-b");

    const teamA = await db.team.create({
      data: { name: `Lead IT Team A ${suffix}`, managerId: managerA.id },
      select: { id: true },
    });
    const teamB = await db.team.create({
      data: { name: `Lead IT Team B ${suffix}`, managerId: managerB.id },
      select: { id: true },
    });
    teamAId = teamA.id;
    teamBId = teamB.id;
    createdTeamIds.push(teamA.id, teamB.id);

    await db.teamMember.createMany({
      data: [
        { teamId: teamA.id, userId: agentA.id },
        { teamId: teamB.id, userId: agentB.id },
      ],
    });

    sourceName = `IT Source ${suffix}`;
    const source = await db.leadSource.create({
      data: { name: sourceName, code: `IT_${suffix.replace(/\W/g, "_")}` },
      select: { id: true },
    });
    sourceId = source.id;
  });

  afterAll(async () => {
    if (sourceId) {
      await db.lead.deleteMany({ where: { sourceId } });
      await db.leadImport.deleteMany({ where: { sourceId } });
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

  it("creates, reads and archives a lead, and rejects invalid phones", async () => {
    const phone = nextPhone();
    const created = await createTestLead({ phone, name: "Archive Person" });
    const detail = await getLeadDetail(admin, created.id);

    expect(detail.leadNumber).toBe(created.leadNumber);
    expect(detail.normalizedPhone).toBe(`91${phone}`);
    expect(detail.status).toBe("NEW");
    expect(detail.activities.some((activity) => activity.type === "CREATED")).toBe(true);

    await expect(
      createLead(admin, {
        firstName: "Bad Phone",
        phone: "12345",
        sourceId,
      }),
    ).rejects.toMatchObject({ code: "INVALID" });

    await expect(
      createLead(admin, { firstName: "Missing Source", phone: nextPhone(), sourceId: "" }),
    ).rejects.toMatchObject({ code: "INVALID" });

    await archiveLead(admin, created.id);
    const archived = await getLeadDetail(admin, created.id);
    expect(archived.deletedAt).not.toBeNull();
    const listed = await listLeads(admin, { q: "Archive Person" });
    expect(listed.leads.map((lead) => lead.id)).not.toContain(created.id);
  });

  it("detects duplicates by phone and email and records an override", async () => {
    const phone = nextPhone();
    const email = `duplicate-${suffix}@example.test`;
    const first = await createLead(admin, {
      firstName: "Duplicate First",
      phone,
      email,
      sourceId,
    });

    const matches = await checkLeadDuplicates(admin, { phone, email });
    expect(matches.map((match) => match.id)).toContain(first.id);

    await expect(
      createLead(admin, {
        firstName: "Duplicate Second",
        phone,
        email,
        sourceId,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    const override = await createLead(admin, {
      firstName: "Duplicate Second",
      phone,
      email,
      sourceId,
      allowDuplicate: true,
    });
    expect(override.duplicateOverride).toBe(true);

    const match = await db.leadDuplicateMatch.findFirst({
      where: { leadId: override.id },
      select: { decision: true },
    });
    expect(match?.decision).toBe("OVERRIDDEN");
  });

  it("serializes concurrent creates for one phone", async () => {
    const phone = nextPhone();
    const attempts = await Promise.allSettled([
      createLead(admin, { firstName: "Race One", phone, sourceId }),
      createLead(admin, { firstName: "Race Two", phone, sourceId }),
    ]);

    expect(attempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(1);
    const rejected = attempts.find((attempt) => attempt.status === "rejected");
    expect(rejected).toMatchObject({ status: "rejected" });
    expect(
      (rejected as PromiseRejectedResult).reason,
    ).toMatchObject({ code: "CONFLICT" });

    const count = await db.lead.count({
      where: { normalizedPhone: `91${phone}`, sourceId },
    });
    expect(count).toBe(1);
  });

  it("scopes agents and managers and rejects ownership manipulation", async () => {
    const leadA = await createTestLead({
      assignedToId: agentA.id,
      assignedTeamId: teamAId,
      name: "Scoped A",
    });
    const leadB = await createTestLead({
      assignedToId: agentB.id,
      assignedTeamId: teamBId,
      name: "Scoped B",
    });

    const agentList = await listLeads(agentA, { pageSize: 50 });
    expect(agentList.leads.map((lead) => lead.id)).toContain(leadA.id);
    expect(agentList.leads.map((lead) => lead.id)).not.toContain(leadB.id);

    await expect(getLeadDetail(agentA, leadB.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(updateLead(agentA, leadB.id, { description: "hack" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      bulkChangeStatus(agentA, [leadA.id, leadB.id], "CONTACTED"),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const managerList = await listLeads(managerA, { pageSize: 50 });
    expect(managerList.leads.map((lead) => lead.id)).toContain(leadA.id);
    expect(managerList.leads.map((lead) => lead.id)).not.toContain(leadB.id);

    const before = await getLeadDetail(agentA, leadA.id);
    await updateLead(agentA, leadA.id, {
      firstName: "Hacked Name",
      phone: nextPhone(),
      description: "Agent note",
    });
    const after = await getLeadDetail(agentA, leadA.id);
    expect(after.fullName).toBe(before.fullName);
    expect(after.phone).toBe(before.phone);
    expect(after.assignedToId).toBe(agentA.id);
    expect(after.description).toBe("Agent note");

    await expect(
      changeLeadStatus(agentA, leadA.id, "CONVERTED"),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(
      assignLead(managerA, leadA.id, { assignedToId: agentB.id }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(assignLead(agentA, leadA.id, { assignedToId: agentA.id })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("preserves assignment history, rejects inactive agents and records notes", async () => {
    const lead = await createTestLead({
      assignedToId: agentA.id,
      assignedTeamId: teamAId,
      name: "Assignment Person",
    });

    const moved = await createTestLead({
      assignedToId: agentA.id,
      assignedTeamId: teamAId,
      name: "Moved Person",
    });

    await assignLead(admin, moved.id, {
      assignedToId: agentB.id,
      reason: "Coverage",
    });

    const detail = await getLeadDetail(admin, moved.id);
    expect(detail.assignedToId).toBe(agentB.id);
    expect(detail.assignments.length).toBeGreaterThanOrEqual(1);
    expect(detail.assignments.some((assignment) => assignment.reason === "Coverage")).toBe(true);
    expect(detail.activities.some((activity) => activity.type === "REASSIGNED")).toBe(true);

    await db.user.update({ where: { id: agentB.id }, data: { isActive: false } });
    await expect(
      assignLead(admin, moved.id, { assignedToId: agentB.id }),
    ).rejects.toMatchObject({ code: "INVALID" });
    await db.user.update({ where: { id: agentB.id }, data: { isActive: true } });

    await addLeadNote(agentA, lead.id, "Called the customer; needs documents.");
    const noted = await getLeadDetail(agentA, lead.id);
    expect(noted.notes[0]?.body).toContain("needs documents");
    expect(noted.activities.some((activity) => activity.type === "NOTE_ADDED")).toBe(true);
  });

  it("imports CSV rows, skips existing duplicates and is idempotent on retry", async () => {
    const existingPhone = nextPhone();
    await createTestLead({ phone: existingPhone, name: "Existing Import Match" });

    const rows = [
      "Customer Name,Mobile,Email,City",
      `Import One,${nextPhone()},import1-${suffix}@example.test,Pune`,
      `Import Two,${nextPhone()},import2-${suffix}@example.test,Delhi`,
      `Existing Duplicate,${existingPhone},,Mumbai`,
      "Bad Phone,12345,,Nowhere",
    ].join("\n");

    const buffer = Buffer.from(rows, "utf8");
    const upload = await createLeadImport(admin, {
      fileName: `import-${suffix}.csv`,
      mimeType: "text/csv",
      buffer,
    });

    const mapping = autoMapHeaders(upload.headers);
    expect(mapping.phone).toBe(1);

    const summary = await configureLeadImport(admin, upload.importId, mapping, {
      sourceId,
      defaultStatus: "NEW",
      defaultPriority: "MEDIUM",
      duplicateStrategy: "SKIP",
    });

    expect(summary.totalRows).toBe(4);
    expect(summary.validRows).toBe(2);
    expect(summary.invalidRows).toBe(1);
    expect(summary.duplicateRows).toBeGreaterThanOrEqual(1);

    const report = await processLeadImport(admin, upload.importId);
    expect(report.status).toBe("COMPLETED");
    expect(report.importedRows).toBe(2);
    expect(report.failedRows).toBe(1);
    expect(report.duplicateRows).toBe(1);

    const countAfterFirst = await db.lead.count({ where: { sourceId } });
    const retried = await processLeadImport(admin, upload.importId);
    expect(retried.importedRows).toBe(2);
    expect(await db.lead.count({ where: { sourceId } })).toBe(countAfterFirst);
  });

  it("imports an XLSX file and rejects unauthorized or invalid uploads", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Leads");
    sheet.addRow(["Full Name", "Phone", "Email"]);
    sheet.addRow([`XLSX Lead ${suffix}`, nextPhone(), `xlsx-${suffix}@example.test`]);
    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

    const upload = await createLeadImport(admin, {
      fileName: `import-${suffix}.xlsx`,
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer,
    });

    await configureLeadImport(admin, upload.importId, autoMapHeaders(upload.headers), {
      sourceId,
      defaultStatus: "NEW",
      defaultPriority: "HIGH",
      duplicateStrategy: "SKIP",
    });
    const report = await processLeadImport(admin, upload.importId);
    expect(report.importedRows).toBe(1);

    await expect(
      createLeadImport(agentA, {
        fileName: "agent.csv",
        mimeType: "text/csv",
        buffer: Buffer.from("Name,Phone\nAgent,9876543210"),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(
      createLeadImport(admin, {
        fileName: "legacy.xls",
        mimeType: "application/vnd.ms-excel",
        buffer: Buffer.from("not an excel file"),
      }),
    ).rejects.toMatchObject({ code: "INVALID" });
  });
});
