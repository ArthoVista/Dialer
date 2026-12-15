import type { AuditAction } from "@/lib/generated/prisma/enums";
import { db } from "@/lib/db";
import { errorName, log } from "@/lib/observability/logger";

export interface AuditInput {
  actorId?: string | null;
  action: AuditAction;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, string | number | boolean | null>;
  ipAddress?: string | null;
}

/**
 * Audit writes must never include passwords, session tokens or credentials.
 * Callers pass only identifiers and changed field names.
 */
export async function recordAudit(input: AuditInput): Promise<void> {
  try {
    await db.auditLog.create({
      data: {
        actorId: input.actorId ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        metadata: input.metadata ?? undefined,
        ipAddress: input.ipAddress ?? null,
      },
    });
  } catch (error) {
    // Audit failure must not break the user's request, but it must be visible
    // in logs (error name only — never payloads or numbers).
    log("error", "audit_write_failed", { action: input.action, errorName: errorName(error) });
  }
}
