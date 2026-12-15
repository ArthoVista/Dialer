import type { Prisma } from "@/lib/generated/prisma/client";
import type {
  DuplicateDecision,
  DuplicateReason,
} from "@/lib/generated/prisma/enums";
import { db } from "@/lib/db";
import type { Actor } from "@/lib/auth/authorization";
import { normalizeEmail, normalizePhone } from "@/lib/leads/phone";
import { leadAccessWhere } from "@/lib/services/leads/access";

export interface DuplicateCandidate {
  id: string;
  leadNumber: string;
  fullName: string;
  phone: string;
  email: string | null;
  companyName: string | null;
  status: string;
  assignedToName: string | null;
  sourceName: string;
  reason: DuplicateReason;
  createdAt: Date;
}

interface DuplicateInput {
  phone: string;
  email?: string | null;
  excludeLeadId?: string;
}

/**
 * Duplicate checks are scoped like every other lead read, so a manager cannot
 * use them to discover another team's lead. Admin and Super Admin see all.
 */
export async function findDuplicateLeads(
  actor: Actor,
  input: DuplicateInput,
): Promise<DuplicateCandidate[]> {
  const phone = normalizePhone(input.phone);
  const email = normalizeEmail(input.email);

  if (!phone.ok) {
    return [];
  }

  const scope = await leadAccessWhere(actor);
  const matches: Prisma.LeadWhereInput[] = [
    { normalizedPhone: phone.normalized },
  ];

  if (email) {
    matches.push({ email });
  }

  const clauses: Prisma.LeadWhereInput[] = [
    scope,
    { deletedAt: null },
    { OR: matches },
  ];

  if (input.excludeLeadId) {
    clauses.push({ id: { not: input.excludeLeadId } });
  }

  const rows = await db.lead.findMany({
    where: { AND: clauses },
    orderBy: { createdAt: "desc" },
    take: 8,
    select: {
      id: true,
      leadNumber: true,
      fullName: true,
      phone: true,
      normalizedPhone: true,
      email: true,
      companyName: true,
      status: true,
      createdAt: true,
      assignedTo: { select: { name: true } },
      source: { select: { name: true } },
    },
  });

  return rows.map((row) => {
    const phoneMatch = row.normalizedPhone === phone.normalized;
    const emailMatch = Boolean(email && row.email === email);
    const reason: DuplicateReason =
      phoneMatch && emailMatch
        ? "PHONE_AND_EMAIL"
        : phoneMatch
          ? "PHONE"
          : "EMAIL";

    return {
      id: row.id,
      leadNumber: row.leadNumber,
      fullName: row.fullName,
      phone: row.phone,
      email: row.email,
      companyName: row.companyName,
      status: row.status,
      assignedToName: row.assignedTo?.name ?? null,
      sourceName: row.source.name,
      reason,
      createdAt: row.createdAt,
    };
  });
}

export async function recordDuplicateDecisions(
  tx: Prisma.TransactionClient,
  entries: Array<{
    leadId: string;
    matchedLeadId: string;
    reason: DuplicateReason;
  }>,
  decision: DuplicateDecision,
  actorId: string | null,
  importId?: string,
): Promise<void> {
  if (entries.length === 0) {
    return;
  }

  await tx.leadDuplicateMatch.createMany({
    data: entries.map((entry) => ({
      leadId: entry.leadId,
      matchedLeadId: entry.matchedLeadId,
      reason: entry.reason,
      decision,
      actorId,
      importId: importId ?? null,
    })),
  });
}
