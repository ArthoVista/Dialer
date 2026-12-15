import "dotenv/config";

import type { Role } from "../lib/generated/prisma/enums";
import { hashPassword } from "../lib/auth/password";
import { db } from "../lib/db";

/**
 * Development seed only. It refuses to run when NODE_ENV=production.
 * Re-running is safe: users, teams and memberships are upserted.
 * Passwords are only written on create unless SEED_RESET_PASSWORDS=true.
 */
const DEFAULT_SEED_PASSWORD = "ArthoVista!Dev2026";
const SEED_PASSWORD = process.env.SEED_PASSWORD ?? DEFAULT_SEED_PASSWORD;
const RESET_PASSWORDS = process.env.SEED_RESET_PASSWORDS === "true";

if (process.env.NODE_ENV === "production") {
  throw new Error(
    "Refusing to seed: NODE_ENV=production. Seed data is development-only.",
  );
}

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is not configured.");
}

if (SEED_PASSWORD.length < 12) {
  throw new Error("SEED_PASSWORD must contain at least 12 characters.");
}

interface SeedUser {
  name: string;
  email: string;
  phone: string;
  role: Role;
}

const superAdmin: SeedUser = {
  name: "Aarav Mehta",
  email: "superadmin@arthovista.test",
  phone: "+91 90000 10001",
  role: "SUPER_ADMIN",
};

const admin: SeedUser = {
  name: "Neha Kapoor",
  email: "admin@arthovista.test",
  phone: "+91 90000 10002",
  role: "ADMIN",
};

const managers: SeedUser[] = [
  {
    name: "Rohan Iyer",
    email: "manager.a@arthovista.test",
    phone: "+91 90000 10003",
    role: "MANAGER",
  },
  {
    name: "Sneha Verma",
    email: "manager.b@arthovista.test",
    phone: "+91 90000 10004",
    role: "MANAGER",
  },
];

const agentNames = [
  "Isha Nair",
  "Kabir Menon",
  "Meera Joshi",
  "Arjun Desai",
  "Riya Bhat",
  "Vivaan Shah",
  "Anaya Kulkarni",
  "Aditya Rao",
  "Diya Shetty",
  "Krishna Pillai",
  "Sara Khan",
  "Dev Malhotra",
  "Nisha Gupta",
  "Omkar Patil",
  "Tara Sinha",
  "Yash Thakur",
  "Pooja Reddy",
  "Manav Chawla",
  "Kavya Iyer",
  "Ritesh Das",
  "Simran Kaur",
  "Harsh Vardhan",
  "Anika Bose",
  "Nikhil Jain",
  "Trisha Roy",
  "Sameer Ali",
  "Aisha Siddiqui",
  "Varun Mehta",
  "Leela Krishnan",
  "Farhan Qureshi",
];

const agents: SeedUser[] = agentNames.map((name, index) => {
  const number = String(index + 1).padStart(2, "0");

  return {
    name,
    email: `agent${number}@arthovista.test`,
    phone: `+91 90000 2${String(index + 1).padStart(3, "0")}`,
    role: "AGENT",
  };
});

const teams = [
  {
    name: "Sales A",
    description: "Inbound loan enquiries for the western region.",
    managerEmail: managers[0].email,
    isActive: true,
  },
  {
    name: "Sales B",
    description: "Outbound follow-ups for pre-approved customers.",
    managerEmail: managers[1].email,
    isActive: true,
  },
  {
    name: "Sales C",
    description: "New pilot pod awaiting a manager assignment.",
    managerEmail: null,
    isActive: true,
  },
  {
    name: "Sales D",
    description: "Former pilot pod kept for historical reference.",
    managerEmail: null,
    isActive: false,
  },
] as const;

async function upsertUser(
  user: SeedUser,
  passwordHash: string,
): Promise<string> {
  const record = await db.user.upsert({
    where: { email: user.email },
    create: {
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      passwordHash,
    },
    update: {
      name: user.name,
      phone: user.phone,
      role: user.role,
      isActive: true,
      ...(RESET_PASSWORDS ? { passwordHash } : {}),
    },
    select: { id: true },
  });

  return record.id;
}

async function main() {
  const passwordHash = await hashPassword(SEED_PASSWORD);

  const userIds = new Map<string, string>();

  for (const user of [superAdmin, admin, ...managers, ...agents]) {
    userIds.set(user.email, await upsertUser(user, passwordHash));
  }

  const teamIds = new Map<string, string>();

  for (const team of teams) {
    const managerId = team.managerEmail
      ? userIds.get(team.managerEmail)
      : null;

    const record = await db.team.upsert({
      where: { name: team.name },
      create: {
        name: team.name,
        description: team.description,
        managerId: managerId ?? null,
        isActive: team.isActive,
      },
      update: {
        description: team.description,
        managerId: managerId ?? null,
        isActive: team.isActive,
      },
      select: { id: true },
    });

    teamIds.set(team.name, record.id);
  }

  const assignments: Array<{ teamName: string; agentIndexes: number[] }> = [
    {
      teamName: "Sales A",
      agentIndexes: Array.from({ length: 10 }, (_, index) => index + 1),
    },
    {
      teamName: "Sales B",
      agentIndexes: Array.from({ length: 10 }, (_, index) => index + 11),
    },
    { teamName: "Sales C", agentIndexes: [21, 22, 23, 24, 25] },
  ];

  for (const assignment of assignments) {
    const teamId = teamIds.get(assignment.teamName);

    if (!teamId) continue;

    for (const agentNumber of assignment.agentIndexes) {
      const email = `agent${String(agentNumber).padStart(2, "0")}@arthovista.test`;
      const userId = userIds.get(email);

      if (!userId) continue;

      await db.teamMember.upsert({
        where: { userId },
        create: { teamId, userId },
        update: { teamId },
      });
    }
  }

  for (const userId of userIds.values()) {
    await db.agentPresence.upsert({
      where: { userId },
      create: { userId, status: "OFFLINE" },
      update: {},
    });
  }

  const leadSources = [
    { name: "Website", code: "WEBSITE", description: "Inbound website enquiry" },
    { name: "Meta Ads", code: "META_ADS", description: "Facebook and Instagram campaigns" },
    { name: "Google Ads", code: "GOOGLE_ADS", description: "Search and display campaigns" },
    { name: "WhatsApp", code: "WHATSAPP", description: "WhatsApp enquiry" },
    { name: "Google Sheets", code: "GOOGLE_SHEETS", description: "Shared sales sheet" },
    { name: "CSV Import", code: "CSV_IMPORT", description: "Uploaded CSV file" },
    { name: "Excel Import", code: "EXCEL_IMPORT", description: "Uploaded Excel workbook" },
    { name: "Referral", code: "REFERRAL", description: "Partner or customer referral" },
    { name: "Manual", code: "MANUAL", description: "Added by a team member" },
    { name: "Other", code: "OTHER", description: "Unclassified source" },
  ] as const;

  const sourceIds = new Map<string, string>();

  for (const source of leadSources) {
    const record = await db.leadSource.upsert({
      where: { code: source.code },
      create: { ...source, isActive: true },
      update: { name: source.name, description: source.description },
      select: { id: true },
    });
    sourceIds.set(source.code, record.id);
  }

  const leadTags = [
    "High Potential",
    "Urgent",
    "Interested in Loan",
    "Website Enquiry",
    "Follow-up Required",
    "Business Funding",
    "Government Scheme",
  ];

  for (const name of leadTags) {
    await db.leadTag.upsert({
      where: { name },
      create: { name },
      update: {},
    });
  }

  const adminId = userIds.get(admin.email)!;
  const sampleLeads = [
    { name: "Vikram Sethi", phone: "+91 98100 41001", email: "vikram.sethi@example.test", company: "Sethi Textiles", city: "Delhi", state: "Delhi", source: "WEBSITE", team: "Sales A", agent: 1, status: "NEW", priority: "HIGH" },
    { name: "Priya Menon", phone: "+91 98100 41002", email: "priya.menon@example.test", company: "Bluewave Foods", city: "Kochi", state: "Kerala", source: "META_ADS", team: "Sales A", agent: 1, status: "CONTACTED", priority: "MEDIUM" },
    { name: "Rahul Bansal", phone: "+91 98100 41003", email: null, company: "Bansal Motors", city: "Jaipur", state: "Rajasthan", source: "GOOGLE_ADS", team: "Sales A", agent: 2, status: "INTERESTED", priority: "URGENT" },
    { name: "Fatima Sheikh", phone: "+91 98100 41004", email: "fatima.sheikh@example.test", company: "Crescent Retail", city: "Hyderabad", state: "Telangana", source: "WHATSAPP", team: "Sales A", agent: 2, status: "FOLLOW_UP", priority: "HIGH" },
    { name: "Anand Kulkarni", phone: "+91 98100 41005", email: null, company: "Kulkarni Agro", city: "Pune", state: "Maharashtra", source: "REFERRAL", team: "Sales A", agent: 3, status: "CALLBACK", priority: "MEDIUM" },
    { name: "Meghna Rao", phone: "+91 98100 41006", email: "meghna.rao@example.test", company: "Rao Interiors", city: "Bengaluru", state: "Karnataka", source: "WEBSITE", team: "Sales A", agent: 3, status: "CONVERTED", priority: "HIGH" },
    { name: "Sandeep Yadav", phone: "+91 98100 41007", email: null, company: "Yadav Logistics", city: "Lucknow", state: "Uttar Pradesh", source: "CSV_IMPORT", team: "Sales B", agent: 11, status: "NEW", priority: "LOW" },
    { name: "Kritika Jain", phone: "+91 98100 41008", email: "kritika.jain@example.test", company: "Jain Jewellers", city: "Indore", state: "Madhya Pradesh", source: "META_ADS", team: "Sales B", agent: 11, status: "NOT_INTERESTED", priority: "LOW" },
    { name: "Imran Khan", phone: "+91 98100 41009", email: "imran.khan@example.test", company: "Khan Exports", city: "Mumbai", state: "Maharashtra", source: "GOOGLE_ADS", team: "Sales B", agent: 12, status: "INTERESTED", priority: "URGENT" },
    { name: "Shreya Ghosh", phone: "+91 98100 41010", email: null, company: "Ghosh Design", city: "Kolkata", state: "West Bengal", source: "WHATSAPP", team: "Sales B", agent: 12, status: "CONTACTED", priority: "MEDIUM" },
    { name: "Naveen Kumar", phone: "+91 98100 41011", email: "naveen.kumar@example.test", company: "Kumar Poultry", city: "Coimbatore", state: "Tamil Nadu", source: "REFERRAL", team: "Sales B", agent: 13, status: "FOLLOW_UP", priority: "HIGH" },
    { name: "Ritika Sen", phone: "+91 98100 41012", email: null, company: "Sen Handicrafts", city: "Guwahati", state: "Assam", source: "WEBSITE", team: "Sales B", agent: 13, status: "DND", priority: "LOW" },
    { name: "Karan Ahuja", phone: "+91 98100 41013", email: "karan.ahuja@example.test", company: "Ahuja Electricals", city: "Chandigarh", state: "Chandigarh", source: "MANUAL", team: "Sales C", agent: 21, status: "NEW", priority: "MEDIUM" },
    { name: "Neelam Chauhan", phone: "+91 98100 41014", email: null, company: "Chauhan Dairy", city: "Bhopal", state: "Madhya Pradesh", source: "GOOGLE_SHEETS", team: "Sales C", agent: 21, status: "CALLBACK", priority: "HIGH" },
    { name: "Himanshu Patel", phone: "+91 98100 41015", email: "himanshu.patel@example.test", company: "Patel Chemicals", city: "Ahmedabad", state: "Gujarat", source: "EXCEL_IMPORT", team: "Sales C", agent: 22, status: "INTERESTED", priority: "URGENT" },
    { name: "Aparna Iyer", phone: "+91 98100 41016", email: null, company: "Iyer Consulting", city: "Chennai", state: "Tamil Nadu", source: "REFERRAL", team: "Sales C", agent: 22, status: "LOST", priority: "LOW" },
    { name: "Rohit Sharma", phone: "+91 98100 41017", email: "rohit.sharma@example.test", company: "Sharma Sports", city: "Jalandhar", state: "Punjab", source: "META_ADS", team: null, agent: null, status: "NEW", priority: "MEDIUM" },
    { name: "Tanya Dutta", phone: "+91 98100 41018", email: "tanya.dutta@example.test", company: null, city: "Kolkata", state: "West Bengal", source: "OTHER", team: null, agent: null, status: "CONTACTED", priority: "LOW" },
  ] as const;

  let sampleLeadCount = 0;

  for (const [index, sample] of sampleLeads.entries()) {
    const leadNumber = `LD-${String(index + 1).padStart(6, "0")}`;
    const existing = await db.lead.findUnique({ where: { leadNumber }, select: { id: true } });

    if (existing) continue;

    const agentEmail = sample.agent
      ? `agent${String(sample.agent).padStart(2, "0")}@arthovista.test`
      : null;
    const agentId = agentEmail ? userIds.get(agentEmail) ?? null : null;
    const teamId = sample.team ? teamIds.get(sample.team) ?? null : null;
    const sourceId = sourceIds.get(sample.source);

    if (!sourceId) continue;

    const names = sample.name.split(" ");
    const createdAt = new Date(Date.now() - (sampleLeads.length - index) * 36e5);
    const lead = await db.lead.create({
      data: {
        leadNumber,
        firstName: names[0],
        lastName: names.slice(1).join(" ") || null,
        fullName: sample.name,
        phone: sample.phone,
        normalizedPhone: `91${sample.phone.replace(/\D/g, "").slice(-10)}`,
        email: sample.email,
        companyName: sample.company,
        city: sample.city,
        state: sample.state,
        sourceId,
        status: sample.status,
        priority: sample.priority,
        assignedToId: agentId,
        assignedTeamId: teamId,
        createdById: adminId,
        createdAt,
        nextFollowUpAt: sample.status === "FOLLOW_UP" || sample.status === "CALLBACK"
          ? new Date(Date.now() + 864e5)
          : null,
      },
      select: { id: true },
    });

    await db.leadAssignment.create({
      data: {
        leadId: lead.id,
        toUserId: agentId,
        toTeamId: teamId,
        assignedById: adminId,
        reason: "Seed assignment",
      },
    });
    await db.leadActivity.create({
      data: {
        leadId: lead.id,
        actorId: adminId,
        type: "CREATED",
        summary: "Lead created from the development seed",
        createdAt,
      },
    });
    if (agentId) {
      await db.leadActivity.create({
        data: {
          leadId: lead.id,
          actorId: adminId,
          type: "ASSIGNED",
          summary: `Assigned to ${agentEmail}`,
          createdAt,
        },
      });
    }

    sampleLeadCount += 1;
  }

  const maxLead = await db.lead.findFirst({
    orderBy: { leadNumber: "desc" },
    select: { leadNumber: true },
  });
  const maxLeadNumber = maxLead ? Number(maxLead.leadNumber.replace("LD-", "")) : 0;
  const sequence = await db.leadSequence.findUnique({ where: { id: 1 } });
  await db.leadSequence.upsert({
    where: { id: 1 },
    create: { id: 1, value: Math.max(maxLeadNumber, sampleLeads.length) },
    update: { value: Math.max(sequence?.value ?? 0, maxLeadNumber, sampleLeads.length) },
  });

    // Stage 4 sample campaigns: one active Sales A campaign, one Sales B draft.
  // Idempotent: campaigns are found by campaignCode and associations are only
  // created when missing, so re-running the seed does not duplicate rows.
  const superAdminId = userIds.get(superAdmin.email)!;
  const salesATeamId = teamIds.get("Sales A")!;
  const salesBTeamId = teamIds.get("Sales B")!;
  const agent01Id = userIds.get("agent01@arthovista.test")!;
  const agent11Id = userIds.get("agent11@arthovista.test")!;

  const seedCampaign = async (input: {
    code: string;
    name: string;
    type: "OUTBOUND" | "INBOUND";
    status: "DRAFT" | "ACTIVE";
    priority: "HIGH" | "MEDIUM";
    teamId: string;
    agentId: string;
    leadNumbers: string[];
  }) => {
    const existing = await db.campaign.findUnique({
      where: { campaignCode: input.code },
      select: { id: true },
    });
    if (existing) return existing.id;

    const leads = await db.lead.findMany({
      where: { leadNumber: { in: input.leadNumbers }, deletedAt: null },
      select: { id: true },
    });

    const campaign = await db.$transaction(async (tx) => {
      const created = await tx.campaign.create({
        data: {
          name: input.name,
          campaignCode: input.code,
          description: "Development seed campaign (Stage 4).",
          objective: "Demo campaign data for review; no calls are placed.",
          campaignType: input.type,
          status: input.status,
          priority: input.priority,
          startDate: new Date("2026-12-14T00:00:00.000Z"),
          endDate: new Date("2026-12-31T00:00:00.000Z"),
          timezone: "Asia/Kolkata",
          createdById: superAdminId,
        },
        select: { id: true },
      });

      await tx.campaignRule.create({
        data: {
          campaignId: created.id,
          maxAttempts: 3,
          retryIntervalMinutes: 60,
          leadPriorityMode: "PRIORITY_FIRST",
          allowCallbacks: true,
          allowFollowUps: true,
          respectDoNotCall: true,
          timezone: "Asia/Kolkata",
        },
      });

      await tx.campaignSchedule.createMany({
        data: Array.from({ length: 7 }, (_, dayOfWeek) => ({
          campaignId: created.id,
          dayOfWeek,
          startTime: "09:00",
          endTime: "18:00",
          isEnabled: dayOfWeek < 5,
          timezone: "Asia/Kolkata",
        })),
      });

      await tx.campaignTeam.create({
        data: { campaignId: created.id, teamId: input.teamId, assignedById: superAdminId },
      });
      await tx.campaignAgent.create({
        data: { campaignId: created.id, agentId: input.agentId, assignedById: superAdminId },
      });
      if (leads.length > 0) {
        await tx.campaignLead.createMany({
          data: leads.map((lead) => ({ campaignId: created.id, leadId: lead.id, addedById: superAdminId })),
        });
      }
      await tx.callingScript.create({
        data: {
          campaignId: created.id,
          title: `${input.name} script`,
          content: "Greeting: Hello, this is ArthoVista.\n\nQualification: Tell me about your funding requirement.",
          version: 1,
          isActive: true,
          createdById: superAdminId,
          updatedById: superAdminId,
        },
      });

      return created;
    });

    return campaign.id;
  };

  await seedCampaign({
    code: "CMP-SALES-A-OUTBOUND",
    name: "Sales A Outbound — December",
    type: "OUTBOUND",
    status: "ACTIVE",
    priority: "HIGH",
    teamId: salesATeamId,
    agentId: agent01Id,
    leadNumbers: ["LD-000001", "LD-000002", "LD-000003", "LD-000004"],
  });
  await seedCampaign({
    code: "CMP-SALES-B-DRAFT",
    name: "Sales B Follow-up — Draft",
    type: "INBOUND",
    status: "DRAFT",
    priority: "MEDIUM",
    teamId: salesBTeamId,
    agentId: agent11Id,
    leadNumbers: ["LD-000007", "LD-000008", "LD-000009"],
  });

  const [userCount, teamCount, membershipCount] = await Promise.all([
    db.user.count(),
    db.team.count(),
    db.teamMember.count(),
  ]);

  console.log("Seed complete.");
  console.log(`  Users: ${userCount} (${agents.length} seeded agents)`);
  console.log(`  Teams: ${teamCount} (${membershipCount} memberships)`);
  console.log(`  Lead sources: ${leadSources.length}, tags: ${leadTags.length}`);
  console.log(`  Sample leads added this run: ${sampleLeadCount}`);
  console.log("");
  console.log("Development sign-in accounts (password is not stored in source):");
  console.log(`  superadmin@arthovista.test  SUPER_ADMIN  ${SEED_PASSWORD}`);
  console.log(`  admin@arthovista.test       ADMIN        ${SEED_PASSWORD}`);
  console.log(`  manager.a@arthovista.test   MANAGER      ${SEED_PASSWORD}`);
  console.log(`  manager.b@arthovista.test   MANAGER      ${SEED_PASSWORD}`);
  console.log(`  agent01@arthovista.test     AGENT        ${SEED_PASSWORD}`);
  console.log("");
  console.log(
    RESET_PASSWORDS
      ? "SEED_RESET_PASSWORDS=true: existing seeded passwords were reset."
      : "Existing seeded passwords were left unchanged. Set SEED_RESET_PASSWORDS=true to reset them.",
  );
}

main()
  .catch((error) => {
    console.error("Seed failed.");
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
