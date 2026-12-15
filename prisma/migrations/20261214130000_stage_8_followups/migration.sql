-- CreateEnum
CREATE TYPE "FollowUpType" AS ENUM ('SCHEDULED_CALLBACK', 'SALES_FOLLOW_UP', 'INTERESTED_LEAD', 'DOCUMENT_COLLECTION', 'MEETING_FOLLOW_UP', 'OTHER');

-- CreateEnum
CREATE TYPE "FollowUpStatus" AS ENUM ('PENDING', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "FollowUpHistoryAction" AS ENUM ('CREATED', 'RESCHEDULED', 'COMPLETED', 'CANCELLED', 'NOTE_ADDED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'FOLLOWUP_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'FOLLOWUP_RESCHEDULED';
ALTER TYPE "AuditAction" ADD VALUE 'FOLLOWUP_COMPLETED';
ALTER TYPE "AuditAction" ADD VALUE 'FOLLOWUP_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'FOLLOWUP_NOTE_ADDED';

-- CreateTable
CREATE TABLE "FollowUp" (
    "id" UUID NOT NULL,
    "leadId" UUID NOT NULL,
    "agentId" UUID,
    "teamId" UUID,
    "campaignId" UUID,
    "callId" UUID,
    "type" "FollowUpType" NOT NULL DEFAULT 'SALES_FOLLOW_UP',
    "status" "FollowUpStatus" NOT NULL DEFAULT 'PENDING',
    "priority" "LeadPriority" NOT NULL DEFAULT 'MEDIUM',
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "notes" VARCHAR(2000),
    "completedAt" TIMESTAMP(3),
    "completedById" UUID,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" UUID,
    "cancelReason" VARCHAR(500),
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FollowUp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FollowUpHistory" (
    "id" UUID NOT NULL,
    "followUpId" UUID NOT NULL,
    "actorId" UUID,
    "action" "FollowUpHistoryAction" NOT NULL,
    "fromScheduledAt" TIMESTAMP(3),
    "toScheduledAt" TIMESTAMP(3),
    "note" VARCHAR(1000),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FollowUpHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FollowUp_agentId_status_scheduledAt_idx" ON "FollowUp"("agentId", "status", "scheduledAt");

-- CreateIndex
CREATE INDEX "FollowUp_leadId_scheduledAt_idx" ON "FollowUp"("leadId", "scheduledAt");

-- CreateIndex
CREATE INDEX "FollowUp_scheduledAt_status_idx" ON "FollowUp"("scheduledAt", "status");

-- CreateIndex
CREATE INDEX "FollowUp_campaignId_scheduledAt_idx" ON "FollowUp"("campaignId", "scheduledAt");

-- CreateIndex
CREATE INDEX "FollowUp_teamId_status_idx" ON "FollowUp"("teamId", "status");

-- CreateIndex
CREATE INDEX "FollowUp_callId_idx" ON "FollowUp"("callId");

-- CreateIndex
CREATE INDEX "FollowUpHistory_followUpId_createdAt_idx" ON "FollowUpHistory"("followUpId", "createdAt");

-- AddForeignKey
ALTER TABLE "LeadReservation" ADD CONSTRAINT "LeadReservation_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_callId_fkey" FOREIGN KEY ("callId") REFERENCES "TelephonyCall"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_completedById_fkey" FOREIGN KEY ("completedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUpHistory" ADD CONSTRAINT "FollowUpHistory_followUpId_fkey" FOREIGN KEY ("followUpId") REFERENCES "FollowUp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUpHistory" ADD CONSTRAINT "FollowUpHistory_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Backfill: one PENDING callback follow-up per lead that already has nextFollowUpAt.
INSERT INTO "FollowUp" ("id", "leadId", "agentId", "teamId", "type", "status", "priority", "scheduledAt", "createdById", "createdAt", "updatedAt")
SELECT gen_random_uuid(), l."id", l."assignedToId", l."assignedTeamId",
  CASE WHEN l."status" = 'CALLBACK' THEN 'SCHEDULED_CALLBACK'::"FollowUpType" ELSE 'SALES_FOLLOW_UP'::"FollowUpType" END,
  'PENDING'::"FollowUpStatus", l."priority", l."nextFollowUpAt", l."createdById", now(), now()
FROM "Lead" l
WHERE l."nextFollowUpAt" IS NOT NULL AND l."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "FollowUp" f WHERE f."leadId" = l."id" AND f."status" = 'PENDING');
