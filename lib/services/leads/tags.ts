import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/authorization";
import { requirePermission } from "@/lib/auth/authorization";
import { recordAudit } from "@/lib/auth/audit";

export async function listActiveLeadTags(): Promise<
  Array<{ id: string; name: string }>
> {
  return db.leadTag.findMany({
    where: { isActive: true },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
}

export async function listLeadTags(actor: Actor): Promise<
  Array<{
    id: string;
    name: string;
    isActive: boolean;
    leadCount: number;
    createdAt: Date;
  }>
> {
  requirePermission(actor, "leads.manageTags");

  const rows = await db.leadTag.findMany({
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    include: { _count: { select: { assignments: true } } },
  });

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    isActive: row.isActive,
    leadCount: row._count.assignments,
    createdAt: row.createdAt,
  }));
}

async function assertTagNameUnique(
  name: string,
  excludeId?: string,
): Promise<void> {
  const existing = await db.leadTag.findFirst({
    where: {
      name,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true },
  });

  if (existing) {
    throw new AppError("CONFLICT", "A tag with this name already exists.");
  }
}

export async function createLeadTag(
  actor: Actor,
  name: string,
  ipAddress?: string | null,
): Promise<{ id: string }> {
  requirePermission(actor, "leads.manageTags");
  await assertTagNameUnique(name);

  const tag = await db.leadTag.create({
    data: { name },
    select: { id: true },
  });

  await recordAudit({
    actorId: actor.id,
    action: "LEAD_TAG_CREATED",
    entityType: "lead_tag",
    entityId: tag.id,
    metadata: { name },
    ipAddress,
  });

  return tag;
}

export async function updateLeadTag(
  actor: Actor,
  tagId: string,
  input: { name: string; isActive?: boolean },
  ipAddress?: string | null,
): Promise<void> {
  requirePermission(actor, "leads.manageTags");
  const existing = await db.leadTag.findUnique({
    where: { id: tagId },
    select: { id: true },
  });

  if (!existing) throw new AppError("NOT_FOUND", "Tag not found.");

  await assertTagNameUnique(input.name, tagId);

  await db.leadTag.update({
    where: { id: tagId },
    data: { name: input.name, isActive: input.isActive ?? true },
  });

  await recordAudit({
    actorId: actor.id,
    action: "LEAD_TAG_UPDATED",
    entityType: "lead_tag",
    entityId: tagId,
    metadata: { name: input.name, isActive: input.isActive ?? true },
    ipAddress,
  });
}
