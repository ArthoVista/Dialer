import type { Prisma } from "@/lib/generated/prisma/client";
import type {
  LeadPriority,
  LeadStatus,
} from "@/lib/generated/prisma/enums";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/authorization";
import { requirePermission } from "@/lib/auth/authorization";
import { can } from "@/lib/auth/permissions";
import { recordAudit } from "@/lib/auth/audit";
import {
  LEAD_PRIORITIES,
  LEAD_STATUSES,
  LEAD_STATUS_LABELS,
} from "@/lib/leads/constants";
import { normalizeEmail, normalizePhone } from "@/lib/leads/phone";
import {
  assertAgentStatusAllowed,
  isUuid,
  leadAccessWhere,
  managedTeamIds,
  requireLeadView,
} from "@/lib/services/leads/access";
import { addLeadActivity } from "@/lib/services/leads/activity";
import {
  findDuplicateLeads,
  recordDuplicateDecisions,
  type DuplicateCandidate,
} from "@/lib/services/leads/duplicates";

export interface LeadInput {
  firstName?: string;
  lastName?: string;
  fullName?: string;
  phone: string;
  alternatePhone?: string;
  email?: string;
  companyName?: string;
  businessName?: string;
  city?: string;
  state?: string;
  pincode?: string;
  address?: string;
  sourceId: string;
  status?: LeadStatus;
  priority?: LeadPriority;
  assignedToId?: string;
  assignedTeamId?: string;
  description?: string;
  nextFollowUpAt?: string;
  tagIds?: string[];
  allowDuplicate?: boolean;
}

export interface AssignmentInput {
  assignedToId?: string;
  assignedTeamId?: string;
  reason?: string;
}

export interface LeadListQuery {
  q?: string;
  status?: LeadStatus;
  priority?: LeadPriority;
  sourceId?: string;
  assignedToId?: string;
  teamId?: string;
  from?: string;
  to?: string;
  sort?: "createdAt" | "updatedAt" | "fullName" | "status" | "priority" | "nextFollowUpAt";
  direction?: "asc" | "desc";
  page?: number;
  pageSize?: number;
}

interface ResolvedAssignment {
  agentId: string | null;
  teamId: string | null;
}

function toDate(value: string | undefined, label: string): Date | null {
  if (!value) {
    return null;
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    throw new AppError("INVALID", `Choose a valid ${label}.`);
  }

  return date;
}

function splitName(input: LeadInput): {
  firstName: string;
  lastName: string | null;
  fullName: string;
} {
  const combined = input.fullName?.trim();
  const first = input.firstName?.trim();
  const last = input.lastName?.trim();

  const fullName = combined || [first, last].filter(Boolean).join(" ");

  if (!fullName) {
    throw new AppError("INVALID", "Enter a first name or a full name.");
  }

  const parts = fullName.split(/\s+/);

  return {
    firstName: first || parts[0],
    lastName: last ?? (parts.length > 1 ? parts.slice(1).join(" ") : null),
    fullName,
  };
}

async function assertSourceActive(sourceId: string): Promise<void> {
  if (!isUuid(sourceId)) {
    throw new AppError("INVALID", "Choose a valid lead source.");
  }

  const source = await db.leadSource.findUnique({
    where: { id: sourceId },
    select: { id: true, isActive: true },
  });

  if (!source) {
    throw new AppError("INVALID", "Choose a valid lead source.");
  }

  if (!source.isActive) {
    throw new AppError("INVALID", "This lead source is inactive.");
  }
}

async function assertTagsActive(tagIds: string[] | undefined): Promise<string[]> {
  if (!tagIds || tagIds.length === 0) {
    return [];
  }

  const unique = [...new Set(tagIds)];

  if (unique.some((tagId) => !isUuid(tagId))) {
    throw new AppError("INVALID", "One or more selected tags are not available.");
  }

  const tags = await db.leadTag.findMany({
    where: { id: { in: unique }, isActive: true },
    select: { id: true },
  });

  if (tags.length !== unique.length) {
    throw new AppError("INVALID", "One or more selected tags are not available.");
  }

  return unique;
}

async function resolveAssignment(
  actor: Actor,
  input: AssignmentInput,
  options: { allowClear?: boolean; defaultManagerTeam?: boolean } = {},
): Promise<ResolvedAssignment> {
  requirePermission(actor, "leads.assign");

  const isManager = !can(actor.role, "leads.viewAll");
  const permittedTeams = isManager ? await managedTeamIds(actor) : [];

  if (isManager && permittedTeams.length === 0) {
    throw new AppError("FORBIDDEN", "You do not manage an active team.");
  }

  let teamId: string | null = null;
  let agentId: string | null = null;

  if (input.assignedToId) {
    if (!isUuid(input.assignedToId)) {
      throw new AppError("INVALID", "Choose an active agent.");
    }

    const agent = await db.user.findUnique({
      where: { id: input.assignedToId },
      select: {
        id: true,
        role: true,
        isActive: true,
        teamMembership: {
          select: {
            teamId: true,
            team: { select: { isActive: true } },
          },
        },
      },
    });

    if (!agent || agent.role !== "AGENT") {
      throw new AppError("INVALID", "Choose an active agent.");
    }

    if (!agent.isActive) {
      throw new AppError("INVALID", "This agent is inactive.");
    }

    if (!agent.teamMembership?.team.isActive) {
      throw new AppError("INVALID", "This agent is not in an active team.");
    }

    agentId = agent.id;
    teamId = agent.teamMembership.teamId;

    if (isManager && !permittedTeams.includes(teamId)) {
      throw new AppError("FORBIDDEN", "You cannot assign to that agent.");
    }
  }

  if (input.assignedTeamId) {
    if (!isUuid(input.assignedTeamId)) {
      throw new AppError("INVALID", "Choose an active team.");
    }

    const team = await db.team.findUnique({
      where: { id: input.assignedTeamId },
      select: { id: true, isActive: true },
    });

    if (!team || !team.isActive) {
      throw new AppError("INVALID", "Choose an active team.");
    }

    if (isManager && !permittedTeams.includes(team.id)) {
      throw new AppError("FORBIDDEN", "You cannot assign to that team.");
    }

    if (teamId && teamId !== team.id) {
      throw new AppError("INVALID", "The agent does not belong to that team.");
    }

    teamId = team.id;
  }

  if (isManager && !teamId) {
    if (options.defaultManagerTeam && permittedTeams.length === 1) {
      teamId = permittedTeams[0];
    } else {
      throw new AppError("INVALID", "Choose one of your teams.");
    }
  }

  if (!isManager && !teamId && !agentId && !options.allowClear) {
    // Admin creates an unassigned lead; this is valid.
    return { agentId: null, teamId: null };
  }

  return { agentId, teamId };
}

async function nextLeadNumber(tx: Prisma.TransactionClient): Promise<string> {
  const sequence = await tx.leadSequence.upsert({
    where: { id: 1 },
    update: { value: { increment: 1 } },
    create: { id: 1, value: 1 },
    select: { value: true },
  });

  return `LD-${String(sequence.value).padStart(6, "0")}`;
}

async function lockPhone(
  tx: Prisma.TransactionClient,
  normalizedPhone: string,
): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`lead-phone:${normalizedPhone}`}))`;
}

export async function checkLeadDuplicates(
  actor: Actor,
  input: { phone: string; email?: string | null; excludeLeadId?: string },
): Promise<DuplicateCandidate[]> {
  return findDuplicateLeads(actor, input);
}

export async function createLead(
  actor: Actor,
  input: LeadInput,
  ipAddress?: string | null,
): Promise<{ id: string; leadNumber: string; duplicateOverride: boolean }> {
  requirePermission(actor, "leads.create");
  await assertSourceActive(input.sourceId);

  const phone = normalizePhone(input.phone);

  if (!phone.ok) {
    throw new AppError("INVALID", phone.message);
  }

  const alternate = input.alternatePhone
    ? normalizePhone(input.alternatePhone)
    : null;

  if (alternate && !alternate.ok) {
    throw new AppError("INVALID", alternate.message);
  }

  const names = splitName(input);
  const email = normalizeEmail(input.email);
  const assignment = await resolveAssignment(
    actor,
    input,
    { defaultManagerTeam: true },
  );
  const tagIds = await assertTagsActive(input.tagIds);
  const duplicates = await findDuplicateLeads(actor, {
    phone: input.phone,
    email,
  });

  if (duplicates.length > 0 && !input.allowDuplicate) {
    throw new AppError(
      "CONFLICT",
      "A matching lead already exists. Review the duplicate warning before saving.",
    );
  }

  const nextFollowUpAt = toDate(input.nextFollowUpAt, "follow-up date");

  let created: { id: string; leadNumber: string; duplicateOverride: boolean };

  try {
    created = await db.$transaction(async (tx) => {
      await lockPhone(tx, phone.normalized);

      const existing = await tx.lead.findFirst({
        where: { normalizedPhone: phone.normalized, deletedAt: null },
        select: { id: true, leadNumber: true },
      });

      if (existing && !input.allowDuplicate) {
        throw new AppError(
          "CONFLICT",
          `A lead with this phone number now exists (${existing.leadNumber}). Open it before saving.`,
        );
      }

      const lead = await tx.lead.create({
        data: {
          leadNumber: await nextLeadNumber(tx),
          firstName: names.firstName,
          lastName: names.lastName,
          fullName: names.fullName,
          phone: phone.display,
          normalizedPhone: phone.normalized,
          alternatePhone: alternate?.ok ? alternate.display : null,
          alternatePhoneNormalized: alternate?.ok ? alternate.normalized : null,
          email,
          companyName: input.companyName || null,
          businessName: input.businessName || null,
          city: input.city || null,
          state: input.state || null,
          pincode: input.pincode || null,
          address: input.address || null,
          sourceId: input.sourceId,
          status: input.status ?? "NEW",
          priority: input.priority ?? "MEDIUM",
          assignedToId: assignment.agentId,
          assignedTeamId: assignment.teamId,
          createdById: actor.id,
          nextFollowUpAt,
          description: input.description || null,
        },
        select: { id: true, leadNumber: true },
      });

      if (assignment.agentId || assignment.teamId) {
        await tx.leadAssignment.create({
          data: {
            leadId: lead.id,
            toUserId: assignment.agentId,
            toTeamId: assignment.teamId,
            assignedById: actor.id,
            reason: "Created with assignment",
          },
        });
      }

      await addLeadActivity(tx, {
        leadId: lead.id,
        actorId: actor.id,
        type: "CREATED",
        summary: `Lead ${lead.leadNumber} created`,
      });

      if (assignment.agentId) {
        const agent = await tx.user.findUnique({
          where: { id: assignment.agentId },
          select: { name: true },
        });
        await addLeadActivity(tx, {
          leadId: lead.id,
          actorId: actor.id,
          type: "ASSIGNED",
          summary: `Assigned to ${agent?.name ?? "an agent"}`,
        });
      }

      if (tagIds.length > 0) {
        await tx.leadTagAssignment.createMany({
          data: tagIds.map((tagId) => ({
            leadId: lead.id,
            tagId,
            assignedById: actor.id,
          })),
        });
      }

      if (duplicates.length > 0 && input.allowDuplicate) {
        await recordDuplicateDecisions(
          tx,
          duplicates.map((duplicate) => ({
            leadId: lead.id,
            matchedLeadId: duplicate.id,
            reason: duplicate.reason,
          })),
          "OVERRIDDEN",
          actor.id,
        );
      }

      return {
        id: lead.id,
        leadNumber: lead.leadNumber,
        duplicateOverride: duplicates.length > 0,
      };
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("CONFLICT", "The lead could not be created.");
  }

  await recordAudit({
    actorId: actor.id,
    action: "LEAD_CREATED",
    entityType: "lead",
    entityId: created.id,
    metadata: { leadNumber: created.leadNumber, sourceId: input.sourceId },
    ipAddress,
  });

  if (created.duplicateOverride) {
    await recordAudit({
      actorId: actor.id,
      action: "LEAD_DUPLICATE_OVERRIDE",
      entityType: "lead",
      entityId: created.id,
      metadata: { leadNumber: created.leadNumber, phone: phone.normalized },
      ipAddress,
    });
  }

  return created;
}

export interface UpdateLeadInput {
  firstName?: string;
  lastName?: string;
  fullName?: string;
  phone?: string;
  alternatePhone?: string;
  email?: string;
  companyName?: string;
  businessName?: string;
  city?: string;
  state?: string;
  pincode?: string;
  address?: string;
  priority?: LeadPriority;
  description?: string;
  nextFollowUpAt?: string;
  allowDuplicate?: boolean;
}

export async function updateLead(
  actor: Actor,
  leadId: string,
  input: UpdateLeadInput,
  ipAddress?: string | null,
): Promise<void> {
  const canEdit = can(actor.role, "leads.edit");
  const canEditAssigned = can(actor.role, "leads.editAssigned");

  if (!canEdit && !canEditAssigned) {
    throw new AppError("FORBIDDEN", "You cannot edit this lead.");
  }

  if (!isUuid(leadId)) {
    throw new AppError("NOT_FOUND", "Lead not found.");
  }

  const scope = await leadAccessWhere(actor);
  const current = await db.lead.findFirst({
    where: { AND: [{ id: leadId }, scope] },
  });

  if (!current) {
    throw new AppError("NOT_FOUND", "Lead not found.");
  }

  if (current.deletedAt) {
    throw new AppError("CONFLICT", "Archived leads cannot be edited.");
  }

  const data: Prisma.LeadUpdateInput = {};
  const changed: string[] = [];
  let newNormalizedPhone: string | null = null;

  if (canEdit) {
    if (input.firstName !== undefined || input.lastName !== undefined || input.fullName !== undefined) {
      const names = splitName({
        ...input,
        phone: input.phone ?? current.phone,
        sourceId: current.sourceId,
        firstName: input.firstName ?? current.firstName,
        lastName: input.lastName ?? current.lastName ?? undefined,
        fullName: input.fullName,
      });

      if (names.fullName !== current.fullName) changed.push("name");
      data.firstName = names.firstName;
      data.lastName = names.lastName;
      data.fullName = names.fullName;
    }

    if (input.phone !== undefined && input.phone !== current.phone) {
      const phone = normalizePhone(input.phone);

      if (!phone.ok) throw new AppError("INVALID", phone.message);

      data.phone = phone.display;
      data.normalizedPhone = phone.normalized;
      newNormalizedPhone = phone.normalized;
      changed.push("phone");
    }

    if (input.alternatePhone !== undefined) {
      if (input.alternatePhone === "") {
        data.alternatePhone = null;
        data.alternatePhoneNormalized = null;
      } else {
        const alternate = normalizePhone(input.alternatePhone);
        if (!alternate.ok) throw new AppError("INVALID", alternate.message);
        data.alternatePhone = alternate.display;
        data.alternatePhoneNormalized = alternate.normalized;
      }
      changed.push("alternate phone");
    }

    const textFields: Array<[keyof UpdateLeadInput, keyof Prisma.LeadUpdateInput]> = [
      ["email", "email"],
      ["companyName", "companyName"],
      ["businessName", "businessName"],
      ["city", "city"],
      ["state", "state"],
      ["pincode", "pincode"],
      ["address", "address"],
      ["description", "description"],
    ];

    for (const [inputKey, dataKey] of textFields) {
      const value = input[inputKey];

      if (value === undefined) continue;

      const normalized =
        inputKey === "email"
          ? normalizeEmail(value as string)
          : value || null;

      if (normalized !== current[dataKey as keyof typeof current]) {
        changed.push(String(inputKey));
      }

      (data as Record<string, unknown>)[dataKey] = normalized;
    }
  }

  if (input.priority && input.priority !== current.priority) {
    if (!LEAD_PRIORITIES.includes(input.priority)) {
      throw new AppError("INVALID", "Choose a valid priority.");
    }
    data.priority = input.priority;
    changed.push("priority");
  }

  if (canEditAssigned && !canEdit && input.description !== undefined) {
    data.description = input.description || null;
    changed.push("description");
  }

  if (input.nextFollowUpAt !== undefined) {
    const next = toDate(input.nextFollowUpAt, "follow-up date");
    data.nextFollowUpAt = next;
    changed.push("follow-up date");
  }

  if (changed.length === 0) {
    return;
  }

  const duplicateMatches =
    newNormalizedPhone && input.phone
      ? await findDuplicateLeads(actor, {
          phone: input.phone,
          email: input.email ?? current.email,
          excludeLeadId: leadId,
        })
      : [];

  if (duplicateMatches.length > 0 && !input.allowDuplicate) {
    throw new AppError(
      "CONFLICT",
      "Changed contact details match an existing lead. Review the duplicate warning first.",
    );
  }

  try {
    await db.$transaction(async (tx) => {
      if (newNormalizedPhone) {
        await lockPhone(tx, newNormalizedPhone);
        const existing = await tx.lead.findFirst({
          where: {
            normalizedPhone: newNormalizedPhone,
            deletedAt: null,
            id: { not: leadId },
          },
          select: { leadNumber: true },
        });

        if (existing && !input.allowDuplicate) {
          throw new AppError(
            "CONFLICT",
            `A lead with this phone number now exists (${existing.leadNumber}).`,
          );
        }
      }

      await tx.lead.update({ where: { id: leadId }, data });

      if (input.priority && input.priority !== current.priority) {
        await addLeadActivity(tx, {
          leadId,
          actorId: actor.id,
          type: "PRIORITY_CHANGED",
          summary: `Priority changed from ${current.priority} to ${input.priority}`,
          metadata: { from: current.priority, to: input.priority },
        });
      }

      if (input.nextFollowUpAt !== undefined) {
        await addLeadActivity(tx, {
          leadId,
          actorId: actor.id,
          type: "FOLLOW_UP_UPDATED",
          summary: data.nextFollowUpAt
            ? "Follow-up date updated"
            : "Follow-up date cleared",
        });
      }

      const genericFields = changed.filter(
        (field) => field !== "priority" && field !== "follow-up date",
      );

      if (genericFields.length > 0) {
        await addLeadActivity(tx, {
          leadId,
          actorId: actor.id,
          type: "UPDATED",
          summary: `Updated ${genericFields.join(", ")}`,
          metadata: { fields: genericFields.join(",") },
        });
      }

      if (duplicateMatches.length > 0 && input.allowDuplicate) {
        await recordDuplicateDecisions(
          tx,
          duplicateMatches.map((duplicate) => ({
            leadId,
            matchedLeadId: duplicate.id,
            reason: duplicate.reason,
          })),
          "OVERRIDDEN",
          actor.id,
        );
      }
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("CONFLICT", "The lead could not be saved.");
  }

  await recordAudit({
    actorId: actor.id,
    action: "LEAD_UPDATED",
    entityType: "lead",
    entityId: leadId,
    metadata: { fields: changed.join(",") },
    ipAddress,
  });

  if (duplicateMatches.length > 0 && input.allowDuplicate) {
    await recordAudit({
      actorId: actor.id,
      action: "LEAD_DUPLICATE_OVERRIDE",
      entityType: "lead",
      entityId: leadId,
      ipAddress,
    });
  }
}

export async function changeLeadStatus(
  actor: Actor,
  leadId: string,
  status: LeadStatus,
  reason?: string,
  ipAddress?: string | null,
): Promise<void> {
  if (!can(actor.role, "leads.edit") && !can(actor.role, "leads.editAssigned")) {
    throw new AppError("FORBIDDEN", "You cannot change this lead's status.");
  }

  if (!LEAD_STATUSES.includes(status)) {
    throw new AppError("INVALID", "Choose a valid status.");
  }

  assertAgentStatusAllowed(actor, status);

  const lead = await requireLeadView(actor, leadId);

  if (lead.deletedAt) {
    throw new AppError("CONFLICT", "Archived leads cannot be changed.");
  }

  if (lead.status === status) {
    return;
  }

  await db.$transaction(async (tx) => {
    await tx.lead.update({ where: { id: leadId }, data: { status } });
    await tx.leadStatusHistory.create({
      data: {
        leadId,
        fromStatus: lead.status,
        toStatus: status,
        changedById: actor.id,
        reason: reason || null,
      },
    });
    await addLeadActivity(tx, {
      leadId,
      actorId: actor.id,
      type: "STATUS_CHANGED",
      summary: `Status changed from ${LEAD_STATUS_LABELS[lead.status]} to ${LEAD_STATUS_LABELS[status]}`,
      metadata: { from: lead.status, to: status },
    });
  });

  await recordAudit({
    actorId: actor.id,
    action: "LEAD_STATUS_CHANGED",
    entityType: "lead",
    entityId: leadId,
    metadata: { from: lead.status, to: status },
    ipAddress,
  });
}

export async function changeLeadPriority(
  actor: Actor,
  leadId: string,
  priority: LeadPriority,
  ipAddress?: string | null,
): Promise<void> {
  if (!can(actor.role, "leads.edit") && !can(actor.role, "leads.editAssigned")) {
    throw new AppError("FORBIDDEN", "You cannot change this lead's priority.");
  }

  if (!LEAD_PRIORITIES.includes(priority)) {
    throw new AppError("INVALID", "Choose a valid priority.");
  }

  const lead = await requireLeadView(actor, leadId);

  if (lead.deletedAt) {
    throw new AppError("CONFLICT", "Archived leads cannot be changed.");
  }

  if (lead.priority === priority) return;

  await db.$transaction(async (tx) => {
    await tx.lead.update({ where: { id: leadId }, data: { priority } });
    await addLeadActivity(tx, {
      leadId,
      actorId: actor.id,
      type: "PRIORITY_CHANGED",
      summary: `Priority changed from ${lead.priority} to ${priority}`,
      metadata: { from: lead.priority, to: priority },
    });
  });

  await recordAudit({
    actorId: actor.id,
    action: "LEAD_PRIORITY_CHANGED",
    entityType: "lead",
    entityId: leadId,
    metadata: { from: lead.priority, to: priority },
    ipAddress,
  });
}

export async function assignLead(
  actor: Actor,
  leadId: string,
  input: AssignmentInput,
  ipAddress?: string | null,
): Promise<void> {
  requirePermission(actor, "leads.assign");
  const lead = await requireLeadView(actor, leadId);

  if (lead.deletedAt) {
    throw new AppError("CONFLICT", "Archived leads cannot be reassigned.");
  }

  const assignment = await resolveAssignment(actor, input);
  const wasAssigned = Boolean(lead.assignedToId || lead.assignedTeamId);

  if (
    assignment.agentId === lead.assignedToId &&
    assignment.teamId === lead.assignedTeamId
  ) {
    return;
  }

  let agentName: string | null = null;

  if (assignment.agentId) {
    const agent = await db.user.findUnique({
      where: { id: assignment.agentId },
      select: { name: true },
    });
    agentName = agent?.name ?? null;
  }

  await db.$transaction(async (tx) => {
    await tx.lead.update({
      where: { id: leadId },
      data: {
        assignedToId: assignment.agentId,
        assignedTeamId: assignment.teamId,
      },
    });
    await tx.leadAssignment.create({
      data: {
        leadId,
        fromUserId: lead.assignedToId,
        fromTeamId: lead.assignedTeamId,
        toUserId: assignment.agentId,
        toTeamId: assignment.teamId,
        assignedById: actor.id,
        reason: input.reason || null,
      },
    });
    await addLeadActivity(tx, {
      leadId,
      actorId: actor.id,
      type: wasAssigned ? "REASSIGNED" : "ASSIGNED",
      summary: agentName
        ? `Assigned to ${agentName}`
        : assignment.teamId
          ? "Assigned to team queue"
          : "Assignment cleared",
    });
  });

  await recordAudit({
    actorId: actor.id,
    action: wasAssigned ? "LEAD_REASSIGNED" : "LEAD_ASSIGNED",
    entityType: "lead",
    entityId: leadId,
    metadata: {
      fromUserId: lead.assignedToId,
      toUserId: assignment.agentId,
      toTeamId: assignment.teamId,
    },
    ipAddress,
  });
}

export async function archiveLead(
  actor: Actor,
  leadId: string,
  ipAddress?: string | null,
): Promise<void> {
  requirePermission(actor, "leads.archive");
  const lead = await requireLeadView(actor, leadId);

  if (lead.deletedAt) {
    throw new AppError("CONFLICT", "This lead is already archived.");
  }

  await db.$transaction(async (tx) => {
    await tx.lead.update({ where: { id: leadId }, data: { deletedAt: new Date() } });
    await addLeadActivity(tx, {
      leadId,
      actorId: actor.id,
      type: "ARCHIVED",
      summary: "Lead archived",
    });
  });

  await recordAudit({
    actorId: actor.id,
    action: "LEAD_ARCHIVED",
    entityType: "lead",
    entityId: leadId,
    ipAddress,
  });
}

export async function addLeadNote(
  actor: Actor,
  leadId: string,
  body: string,
  ipAddress?: string | null,
): Promise<void> {
  if (!can(actor.role, "leads.edit") && !can(actor.role, "leads.editAssigned")) {
    throw new AppError("FORBIDDEN", "You cannot add notes.");
  }

  await requireLeadView(actor, leadId);
  const noteBody = body.trim();

  if (noteBody.length < 2 || noteBody.length > 2000) {
    throw new AppError("INVALID", "Enter a note of 2 to 2000 characters.");
  }

  await db.$transaction(async (tx) => {
    await tx.leadNote.create({
      data: { leadId, authorId: actor.id, body: noteBody },
    });
    await addLeadActivity(tx, {
      leadId,
      actorId: actor.id,
      type: "NOTE_ADDED",
      summary: "Note added",
    });
  });

  await recordAudit({
    actorId: actor.id,
    action: "LEAD_NOTE_ADDED",
    entityType: "lead",
    entityId: leadId,
    ipAddress,
  });
}

export async function addLeadTag(
  actor: Actor,
  leadId: string,
  tagId: string,
): Promise<void> {
  requirePermission(actor, "leads.tag");
  await requireLeadView(actor, leadId);

  const tag = await db.leadTag.findFirst({
    where: { id: tagId, isActive: true },
    select: { id: true, name: true },
  });

  if (!tag) throw new AppError("INVALID", "Choose an active tag.");

  const existing = await db.leadTagAssignment.findUnique({
    where: { leadId_tagId: { leadId, tagId } },
    select: { id: true },
  });

  if (existing) return;

  await db.$transaction(async (tx) => {
    await tx.leadTagAssignment.create({
      data: { leadId, tagId, assignedById: actor.id },
    });
    await addLeadActivity(tx, {
      leadId,
      actorId: actor.id,
      type: "TAG_ADDED",
      summary: `Tag added: ${tag.name}`,
    });
  });
}

export async function removeLeadTag(
  actor: Actor,
  leadId: string,
  tagId: string,
): Promise<void> {
  requirePermission(actor, "leads.tag");
  await requireLeadView(actor, leadId);

  const assignment = await db.leadTagAssignment.findUnique({
    where: { leadId_tagId: { leadId, tagId } },
    select: { id: true, tag: { select: { name: true } } },
  });

  if (!assignment) return;

  await db.$transaction(async (tx) => {
    await tx.leadTagAssignment.delete({ where: { id: assignment.id } });
    await addLeadActivity(tx, {
      leadId,
      actorId: actor.id,
      type: "TAG_REMOVED",
      summary: `Tag removed: ${assignment.tag.name}`,
    });
  });
}

export async function setNextFollowUp(
  actor: Actor,
  leadId: string,
  value: string,
  ipAddress?: string | null,
): Promise<void> {
  if (!can(actor.role, "leads.edit") && !can(actor.role, "leads.editAssigned")) {
    throw new AppError("FORBIDDEN", "You cannot schedule a follow-up.");
  }

  await requireLeadView(actor, leadId);
  const next = value.trim() ? toDate(value, "follow-up date") : null;

  if (!next && !value.trim()) {
    // Clearing the date is intentional.
  } else if (next && next.getTime() < Date.now() - 60_000) {
    throw new AppError("INVALID", "Choose a future follow-up date.");
  }

  await db.$transaction(async (tx) => {
    await tx.lead.update({
      where: { id: leadId },
      data: { nextFollowUpAt: next },
    });
    await addLeadActivity(tx, {
      leadId,
      actorId: actor.id,
      type: "FOLLOW_UP_UPDATED",
      summary: next ? "Follow-up scheduled" : "Follow-up date cleared",
    });
  });

  await recordAudit({
    actorId: actor.id,
    action: "LEAD_UPDATED",
    entityType: "lead",
    entityId: leadId,
    metadata: { fields: "nextFollowUpAt" },
    ipAddress,
  });
}

export async function listLeads(
  actor: Actor,
  query: LeadListQuery = {},
): Promise<{
  leads: Array<{
    id: string;
    leadNumber: string;
    fullName: string;
    phone: string;
    email: string | null;
    companyName: string | null;
    businessName: string | null;
    status: LeadStatus;
    priority: LeadPriority;
    source: { id: string; name: string };
    assignedTo: { id: string; name: string } | null;
    assignedTeam: { id: string; name: string } | null;
    createdAt: Date;
    lastActivityAt: Date;
  }>;
  total: number;
  scopeTotal: number;
  page: number;
  pageSize: number;
  pageCount: number;
}> {
  const scope = await leadAccessWhere(actor);
  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(50, Math.max(10, query.pageSize ?? 20));
  const clauses: Prisma.LeadWhereInput[] = [{ deletedAt: null }, scope];

  if (query.q) {
    clauses.push({
      OR: [
        { fullName: { contains: query.q, mode: "insensitive" } },
        { phone: { contains: query.q } },
        { normalizedPhone: { contains: query.q.replace(/\D/g, "") } },
        { email: { contains: query.q, mode: "insensitive" } },
        { companyName: { contains: query.q, mode: "insensitive" } },
        { businessName: { contains: query.q, mode: "insensitive" } },
        { leadNumber: { contains: query.q, mode: "insensitive" } },
      ],
    });
  }

  if (query.status) clauses.push({ status: query.status });
  if (query.priority) clauses.push({ priority: query.priority });
  if (query.sourceId) clauses.push({ sourceId: query.sourceId });
  if (query.assignedToId) clauses.push({ assignedToId: query.assignedToId });
  if (query.teamId) clauses.push({ assignedTeamId: query.teamId });

  const from = toDate(query.from, "start date");
  const to = toDate(query.to, "end date");

  if (from) clauses.push({ createdAt: { gte: from } });

  if (to) {
    const end = new Date(to);
    end.setHours(23, 59, 59, 999);
    clauses.push({ createdAt: { lte: end } });
  }

  const where: Prisma.LeadWhereInput = { AND: clauses };
  const sort = query.sort ?? "createdAt";
  const direction = query.direction ?? "desc";

  const [rows, total, scopeTotal] = await Promise.all([
    db.lead.findMany({
      where,
      orderBy: [{ [sort]: direction }, { id: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        leadNumber: true,
        fullName: true,
        phone: true,
        email: true,
        companyName: true,
        businessName: true,
        status: true,
        priority: true,
        createdAt: true,
        source: { select: { id: true, name: true } },
        assignedTo: { select: { id: true, name: true } },
        assignedTeam: { select: { id: true, name: true } },
        activities: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { createdAt: true },
        },
      },
    }),
    db.lead.count({ where }),
    db.lead.count({
      where: { AND: [{ deletedAt: null }, scope] },
    }),
  ]);

  return {
    leads: rows.map((row) => ({
      ...row,
      lastActivityAt: row.activities[0]?.createdAt ?? row.createdAt,
    })),
    total,
    scopeTotal,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function getLeadDetail(actor: Actor, leadId: string) {
  if (!isUuid(leadId)) {
    throw new AppError("NOT_FOUND", "Lead not found.");
  }

  const scope = await leadAccessWhere(actor);
  const lead = await db.lead.findFirst({
    where: { AND: [{ id: leadId }, scope] },
    include: {
      source: true,
      assignedTo: { select: { id: true, name: true, email: true } },
      assignedTeam: { select: { id: true, name: true } },
      createdBy: { select: { id: true, name: true } },
      tags: {
        include: { tag: true },
        orderBy: { createdAt: "asc" },
      },
      notes: {
        include: { author: { select: { id: true, name: true } } },
        orderBy: { createdAt: "desc" },
      },
      activities: {
        include: { actor: { select: { id: true, name: true } } },
        orderBy: { createdAt: "desc" },
        take: 60,
      },
      assignments: {
        include: {
          fromUser: { select: { id: true, name: true } },
          toUser: { select: { id: true, name: true } },
          fromTeam: { select: { id: true, name: true } },
          toTeam: { select: { id: true, name: true } },
          assignedBy: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
      },
      statusHistory: {
        include: { changedBy: { select: { id: true, name: true } } },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!lead) {
    throw new AppError("NOT_FOUND", "Lead not found.");
  }

  return lead;
}

export async function getLeadAssignmentOptions(actor: Actor): Promise<{
  teams: Array<{ id: string; name: string }>;
  agents: Array<{ id: string; name: string; email: string; teamId: string }>;
}> {
  requirePermission(actor, "leads.assign");

  const isAdmin = can(actor.role, "leads.viewAll");
  const teams = await db.team.findMany({
    where: {
      isActive: true,
      ...(isAdmin ? {} : { managerId: actor.id }),
    },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const teamIds = teams.map((team) => team.id);

  const agents = await db.user.findMany({
    where: {
      role: "AGENT",
      isActive: true,
      teamMembership: {
        is: {
          teamId: { in: teamIds },
          team: { isActive: true },
        },
      },
    },
    select: {
      id: true,
      name: true,
      email: true,
      teamMembership: { select: { teamId: true } },
    },
    orderBy: { name: "asc" },
  });

  return {
    teams,
    agents: agents
      .filter((agent) => agent.teamMembership)
      .map((agent) => ({
        id: agent.id,
        name: agent.name,
        email: agent.email,
        teamId: agent.teamMembership!.teamId,
      })),
  };
}

export async function getLeadFilterOptions(actor: Actor): Promise<{
  sources: Array<{ id: string; name: string }>;
  teams: Array<{ id: string; name: string }>;
  agents: Array<{ id: string; name: string }>;
  tags: Array<{ id: string; name: string }>;
}> {
  const scope = await leadAccessWhere(actor);
  const isAdmin = can(actor.role, "leads.viewAll");
  const isManager = can(actor.role, "leads.viewTeam");

  const [sources, teams, agents, tags] = await Promise.all([
    db.leadSource.findMany({
      where: { isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    db.team.findMany({
      where: isAdmin
        ? { isActive: true }
        : isManager
          ? { managerId: actor.id, isActive: true }
          : { members: { some: { userId: actor.id } }, isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    db.user.findMany({
      where: {
        isActive: true,
        ...(isAdmin
          ? { role: "AGENT" }
          : isManager
            ? { teamMembership: { is: { team: { managerId: actor.id } } } }
            : { id: actor.id }),
      },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    db.leadTag.findMany({
      where: { isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);

  void scope;

  return { sources, teams, agents, tags };
}

async function assertAllAccessible(actor: Actor, leadIds: string[]): Promise<string[]> {
  const ids = [...new Set(leadIds)];

  if (ids.length === 0) {
    throw new AppError("INVALID", "Select at least one lead.");
  }

  if (ids.length > 50) {
    throw new AppError("INVALID", "Select no more than 50 leads at a time.");
  }

  const scope = await leadAccessWhere(actor);
  const accessible = await db.lead.findMany({
    where: { AND: [{ id: { in: ids }, deletedAt: null }, scope] },
    select: { id: true },
  });

  if (accessible.length !== ids.length) {
    throw new AppError(
      "FORBIDDEN",
      "One or more selected leads are outside your access.",
    );
  }

  return ids;
}

export async function bulkAssignLeads(
  actor: Actor,
  leadIds: string[],
  input: AssignmentInput,
  ipAddress?: string | null,
): Promise<number> {
  requirePermission(actor, "leads.assign");
  const ids = await assertAllAccessible(actor, leadIds);
  await resolveAssignment(actor, input);

  for (const id of ids) {
    await assignLead(actor, id, input, ipAddress);
  }

  return ids.length;
}

export async function bulkChangeStatus(
  actor: Actor,
  leadIds: string[],
  status: LeadStatus,
  ipAddress?: string | null,
): Promise<number> {
  const ids = await assertAllAccessible(actor, leadIds);
  assertAgentStatusAllowed(actor, status);

  for (const id of ids) {
    await changeLeadStatus(actor, id, status, "Bulk update", ipAddress);
  }

  return ids.length;
}

export async function bulkChangePriority(
  actor: Actor,
  leadIds: string[],
  priority: LeadPriority,
  ipAddress?: string | null,
): Promise<number> {
  const ids = await assertAllAccessible(actor, leadIds);

  for (const id of ids) {
    await changeLeadPriority(actor, id, priority, ipAddress);
  }

  return ids.length;
}

export async function bulkAddTag(
  actor: Actor,
  leadIds: string[],
  tagId: string,
): Promise<number> {
  const ids = await assertAllAccessible(actor, leadIds);

  for (const id of ids) {
    await addLeadTag(actor, id, tagId);
  }

  return ids.length;
}

export async function bulkArchiveLeads(
  actor: Actor,
  leadIds: string[],
  ipAddress?: string | null,
): Promise<number> {
  requirePermission(actor, "leads.archive");
  const ids = await assertAllAccessible(actor, leadIds);

  for (const id of ids) {
    await archiveLead(actor, id, ipAddress);
  }

  return ids.length;
}
