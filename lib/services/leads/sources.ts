import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/authorization";
import { requirePermission } from "@/lib/auth/authorization";
import { recordAudit } from "@/lib/auth/audit";

export interface LeadSourceInput {
  name: string;
  code: string;
  description?: string;
  isActive?: boolean;
}

export async function listActiveLeadSources(): Promise<
  Array<{ id: string; name: string; code: string }>
> {
  return db.leadSource.findMany({
    where: { isActive: true },
    select: { id: true, name: true, code: true },
    orderBy: { name: "asc" },
  });
}

export async function listLeadSources(actor: Actor): Promise<
  Array<{
    id: string;
    name: string;
    code: string;
    description: string | null;
    isActive: boolean;
    leadCount: number;
    createdAt: Date;
  }>
> {
  requirePermission(actor, "leads.manageSources");

  const rows = await db.leadSource.findMany({
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    include: { _count: { select: { leads: true } } },
  });

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    code: row.code,
    description: row.description,
    isActive: row.isActive,
    leadCount: row._count.leads,
    createdAt: row.createdAt,
  }));
}

async function assertSourceUnique(
  input: { name: string; code: string },
  excludeId?: string,
): Promise<void> {
  const existing = await db.leadSource.findFirst({
    where: {
      id: excludeId ? { not: excludeId } : undefined,
      OR: [{ name: input.name }, { code: input.code }],
    },
    select: { id: true, name: true, code: true },
  });

  if (existing) {
    throw new AppError(
      "CONFLICT",
      existing.code === input.code
        ? "A source with this code already exists."
        : "A source with this name already exists.",
    );
  }
}

export async function createLeadSource(
  actor: Actor,
  input: LeadSourceInput,
  ipAddress?: string | null,
): Promise<{ id: string }> {
  requirePermission(actor, "leads.manageSources");
  const code = input.code.trim().toUpperCase();
  await assertSourceUnique({ name: input.name, code });

  const source = await db.leadSource.create({
    data: {
      name: input.name,
      code,
      description: input.description || null,
      isActive: input.isActive ?? true,
    },
    select: { id: true },
  });

  await recordAudit({
    actorId: actor.id,
    action: "LEAD_SOURCE_CREATED",
    entityType: "lead_source",
    entityId: source.id,
    metadata: { code },
    ipAddress,
  });

  return source;
}

export async function updateLeadSource(
  actor: Actor,
  sourceId: string,
  input: LeadSourceInput,
  ipAddress?: string | null,
): Promise<void> {
  requirePermission(actor, "leads.manageSources");
  const existing = await db.leadSource.findUnique({
    where: { id: sourceId },
    select: { id: true },
  });

  if (!existing) throw new AppError("NOT_FOUND", "Lead source not found.");

  const code = input.code.trim().toUpperCase();
  await assertSourceUnique({ name: input.name, code }, sourceId);

  await db.leadSource.update({
    where: { id: sourceId },
    data: {
      name: input.name,
      code,
      description: input.description || null,
      isActive: input.isActive ?? true,
    },
  });

  await recordAudit({
    actorId: actor.id,
    action: "LEAD_SOURCE_UPDATED",
    entityType: "lead_source",
    entityId: sourceId,
    metadata: { code, isActive: input.isActive ?? true },
    ipAddress,
  });
}
