-- CreateEnum
CREATE TYPE "ProgressiveSessionStatus" AS ENUM ('READY', 'PAUSED', 'WAITING', 'LEAD_RESERVED', 'CALL_INITIATING', 'CALL_ACTIVE', 'DISPOSITION_REQUIRED', 'STOPPED', 'ERROR');

-- CreateEnum
CREATE TYPE "LeadReservationStatus" AS ENUM ('ACTIVE', 'RELEASED', 'EXPIRED', 'CONSUMED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'PROGRESSIVE_CONFIG_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'PROGRESSIVE_SESSION_JOINED';
ALTER TYPE "AuditAction" ADD VALUE 'PROGRESSIVE_SESSION_LEFT';
ALTER TYPE "AuditAction" ADD VALUE 'PROGRESSIVE_SESSION_PAUSED';
ALTER TYPE "AuditAction" ADD VALUE 'PROGRESSIVE_SESSION_RESUMED';
ALTER TYPE "AuditAction" ADD VALUE 'PROGRESSIVE_LEAD_RESERVED';
ALTER TYPE "AuditAction" ADD VALUE 'PROGRESSIVE_LEAD_RELEASED';
ALTER TYPE "AuditAction" ADD VALUE 'PROGRESSIVE_CALL_INITIATED';
ALTER TYPE "AuditAction" ADD VALUE 'PROGRESSIVE_CALL_FAILED';
ALTER TYPE "AuditAction" ADD VALUE 'PROGRESSIVE_EXECUTION_PAUSED';
ALTER TYPE "AuditAction" ADD VALUE 'PROGRESSIVE_EXECUTION_RESUMED';
ALTER TYPE "AuditAction" ADD VALUE 'PROGRESSIVE_EXECUTION_STOPPED';

-- AlterTable
ALTER TABLE "CampaignRule" ADD COLUMN     "allowAgentPause" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "dailyAttemptLimitPerLead" INTEGER,
ADD COLUMN     "delayAfterCallSeconds" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "dialingMode" VARCHAR(20) NOT NULL DEFAULT 'MANUAL',
ADD COLUMN     "maxConsecutiveAttempts" INTEGER NOT NULL DEFAULT 20,
ADD COLUMN     "requireTelephonyReady" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "selectionStrategy" VARCHAR(20) NOT NULL DEFAULT 'FIFO';

-- CreateTable
CREATE TABLE "ProgressiveSession" (
    "id" UUID NOT NULL,
    "campaignId" UUID NOT NULL,
    "agentId" UUID NOT NULL,
    "status" "ProgressiveSessionStatus" NOT NULL DEFAULT 'READY',
    "currentCallId" UUID,
    "currentReservationId" UUID,
    "lastCallEndedAt" TIMESTAMP(3),
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stoppedAt" TIMESTAMP(3),
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProgressiveSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadReservation" (
    "id" UUID NOT NULL,
    "campaignId" UUID NOT NULL,
    "campaignLeadId" UUID NOT NULL,
    "leadId" UUID NOT NULL,
    "agentId" UUID NOT NULL,
    "sessionId" UUID,
    "callId" UUID,
    "status" "LeadReservationStatus" NOT NULL DEFAULT 'ACTIVE',
    "reservedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "releasedAt" TIMESTAMP(3),
    "releaseReason" VARCHAR(120),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeadReservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProgressiveAttempt" (
    "id" UUID NOT NULL,
    "campaignLeadId" UUID NOT NULL,
    "leadId" UUID NOT NULL,
    "campaignId" UUID NOT NULL,
    "agentId" UUID NOT NULL,
    "sessionId" UUID,
    "callId" UUID,
    "disposition" "CallDisposition",
    "attemptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "nextEligibleAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProgressiveAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProgressiveSession_campaignId_status_idx" ON "ProgressiveSession"("campaignId", "status");

-- CreateIndex
CREATE INDEX "ProgressiveSession_agentId_idx" ON "ProgressiveSession"("agentId");

-- CreateIndex
CREATE INDEX "ProgressiveSession_agentId_status_idx" ON "ProgressiveSession"("agentId", "status");

-- CreateIndex
CREATE INDEX "LeadReservation_campaignId_status_idx" ON "LeadReservation"("campaignId", "status");

-- CreateIndex
CREATE INDEX "LeadReservation_campaignLeadId_status_idx" ON "LeadReservation"("campaignLeadId", "status");

-- CreateIndex
CREATE INDEX "LeadReservation_agentId_status_idx" ON "LeadReservation"("agentId", "status");

-- CreateIndex
CREATE INDEX "LeadReservation_expiresAt_idx" ON "LeadReservation"("expiresAt");

-- CreateIndex
CREATE INDEX "ProgressiveAttempt_campaignLeadId_idx" ON "ProgressiveAttempt"("campaignLeadId");

-- CreateIndex
CREATE INDEX "ProgressiveAttempt_campaignId_attemptedAt_idx" ON "ProgressiveAttempt"("campaignId", "attemptedAt");

-- CreateIndex
CREATE INDEX "ProgressiveAttempt_agentId_attemptedAt_idx" ON "ProgressiveAttempt"("agentId", "attemptedAt");

-- AddForeignKey
ALTER TABLE "ProgressiveSession" ADD CONSTRAINT "ProgressiveSession_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgressiveSession" ADD CONSTRAINT "ProgressiveSession_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadReservation" ADD CONSTRAINT "LeadReservation_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadReservation" ADD CONSTRAINT "LeadReservation_campaignLeadId_fkey" FOREIGN KEY ("campaignLeadId") REFERENCES "CampaignLead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadReservation" ADD CONSTRAINT "LeadReservation_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadReservation" ADD CONSTRAINT "LeadReservation_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "ProgressiveSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadReservation" ADD CONSTRAINT "LeadReservation_callId_fkey" FOREIGN KEY ("callId") REFERENCES "TelephonyCall"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgressiveAttempt" ADD CONSTRAINT "ProgressiveAttempt_campaignLeadId_fkey" FOREIGN KEY ("campaignLeadId") REFERENCES "CampaignLead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgressiveAttempt" ADD CONSTRAINT "ProgressiveAttempt_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgressiveAttempt" ADD CONSTRAINT "ProgressiveAttempt_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgressiveAttempt" ADD CONSTRAINT "ProgressiveAttempt_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "ProgressiveSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgressiveAttempt" ADD CONSTRAINT "ProgressiveAttempt_callId_fkey" FOREIGN KEY ("callId") REFERENCES "TelephonyCall"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- One ACTIVE reservation per campaign lead (hard backstop against races).
CREATE UNIQUE INDEX "LeadReservation_active_unique"
ON "LeadReservation" ("campaignLeadId")
WHERE "status" = 'ACTIVE';
