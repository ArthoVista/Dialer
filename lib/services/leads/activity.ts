import type { Prisma } from "@/lib/generated/prisma/client";
import type { LeadActivityType } from "@/lib/generated/prisma/enums";

interface ActivityInput {
  leadId: string;
  actorId?: string | null;
  type: LeadActivityType;
  summary: string;
  metadata?: Prisma.InputJsonValue;
}

export async function addLeadActivity(
  tx: Prisma.TransactionClient,
  input: ActivityInput,
): Promise<void> {
  await tx.leadActivity.create({
    data: {
      leadId: input.leadId,
      actorId: input.actorId ?? null,
      type: input.type,
      summary: input.summary,
      metadata: input.metadata,
    },
  });
}
