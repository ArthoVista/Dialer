-- CreateEnum
CREATE TYPE "CampaignType" AS ENUM ('INBOUND', 'OUTBOUND', 'CALLBACK', 'FOLLOW_UP', 'CUSTOM');

-- CreateEnum
CREATE TYPE "CampaignStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'ACTIVE', 'PAUSED', 'COMPLETED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "CampaignPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'URGENT');

-- CreateEnum
CREATE TYPE "CampaignLeadStatus" AS ENUM ('QUEUED', 'IN_PROGRESS', 'COMPLETED', 'SKIPPED', 'EXCLUDED');

-- CreateEnum
CREATE TYPE "LeadPriorityMode" AS ENUM ('FIFO', 'PRIORITY_FIRST', 'RECENT_FIRST');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'CAMPAIGN_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'CAMPAIGN_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'CAMPAIGN_SCHEDULED';
ALTER TYPE "AuditAction" ADD VALUE 'CAMPAIGN_ACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'CAMPAIGN_PAUSED';
ALTER TYPE "AuditAction" ADD VALUE 'CAMPAIGN_COMPLETED';
ALTER TYPE "AuditAction" ADD VALUE 'CAMPAIGN_ARCHIVED';
ALTER TYPE "AuditAction" ADD VALUE 'CAMPAIGN_LEAD_ADDED';
ALTER TYPE "AuditAction" ADD VALUE 'CAMPAIGN_LEAD_REMOVED';
ALTER TYPE "AuditAction" ADD VALUE 'CAMPAIGN_LEAD_STATUS_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'CAMPAIGN_AGENT_ASSIGNED';
ALTER TYPE "AuditAction" ADD VALUE 'CAMPAIGN_AGENT_REMOVED';
ALTER TYPE "AuditAction" ADD VALUE 'CAMPAIGN_TEAM_ASSIGNED';
ALTER TYPE "AuditAction" ADD VALUE 'CAMPAIGN_TEAM_REMOVED';
ALTER TYPE "AuditAction" ADD VALUE 'CAMPAIGN_RULES_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'CAMPAIGN_SCHEDULE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'CAMPAIGN_SCRIPT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'CAMPAIGN_SCRIPT_ACTIVATED';

-- CreateTable
CREATE TABLE "Campaign" (
    "id" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "campaignCode" VARCHAR(40) NOT NULL,
    "description" VARCHAR(2000),
    "objective" VARCHAR(1000),
    "campaignType" "CampaignType" NOT NULL DEFAULT 'OUTBOUND',
    "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "priority" "CampaignPriority" NOT NULL DEFAULT 'MEDIUM',
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "timezone" VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
    "createdById" UUID NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Campaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CampaignAgent" (
    "id" UUID NOT NULL,
    "campaignId" UUID NOT NULL,
    "agentId" UUID NOT NULL,
    "assignedById" UUID,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CampaignAgent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CampaignTeam" (
    "id" UUID NOT NULL,
    "campaignId" UUID NOT NULL,
    "teamId" UUID NOT NULL,
    "assignedById" UUID,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CampaignTeam_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CampaignLead" (
    "id" UUID NOT NULL,
    "campaignId" UUID NOT NULL,
    "leadId" UUID NOT NULL,
    "addedById" UUID,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "CampaignLeadStatus" NOT NULL DEFAULT 'QUEUED',
    "priority" "LeadPriority" NOT NULL DEFAULT 'MEDIUM',
    "lastAttemptAt" TIMESTAMP(3),
    "attemptsCount" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "removedAt" TIMESTAMP(3),
    "removedById" UUID,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CampaignLead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CampaignRule" (
    "id" UUID NOT NULL,
    "campaignId" UUID NOT NULL,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "retryIntervalMinutes" INTEGER NOT NULL DEFAULT 60,
    "leadPriorityMode" "LeadPriorityMode" NOT NULL DEFAULT 'FIFO',
    "allowCallbacks" BOOLEAN NOT NULL DEFAULT true,
    "allowFollowUps" BOOLEAN NOT NULL DEFAULT true,
    "respectDoNotCall" BOOLEAN NOT NULL DEFAULT true,
    "timezone" VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
    "configuration" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CampaignRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CampaignSchedule" (
    "id" UUID NOT NULL,
    "campaignId" UUID NOT NULL,
    "dayOfWeek" INTEGER NOT NULL,
    "startTime" VARCHAR(5) NOT NULL,
    "endTime" VARCHAR(5) NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "timezone" VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CampaignSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallingScript" (
    "id" UUID NOT NULL,
    "campaignId" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "content" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "createdById" UUID NOT NULL,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CallingScript_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Campaign_campaignCode_key" ON "Campaign"("campaignCode");

-- CreateIndex
CREATE INDEX "Campaign_status_idx" ON "Campaign"("status");

-- CreateIndex
CREATE INDEX "Campaign_campaignType_idx" ON "Campaign"("campaignType");

-- CreateIndex
CREATE INDEX "Campaign_priority_idx" ON "Campaign"("priority");

-- CreateIndex
CREATE INDEX "Campaign_startDate_idx" ON "Campaign"("startDate");

-- CreateIndex
CREATE INDEX "Campaign_endDate_idx" ON "Campaign"("endDate");

-- CreateIndex
CREATE INDEX "Campaign_createdById_idx" ON "Campaign"("createdById");

-- CreateIndex
CREATE INDEX "Campaign_createdAt_idx" ON "Campaign"("createdAt");

-- CreateIndex
CREATE INDEX "Campaign_name_idx" ON "Campaign"("name");

-- CreateIndex
CREATE INDEX "CampaignAgent_campaignId_isActive_idx" ON "CampaignAgent"("campaignId", "isActive");

-- CreateIndex
CREATE INDEX "CampaignAgent_agentId_isActive_idx" ON "CampaignAgent"("agentId", "isActive");

-- CreateIndex
CREATE INDEX "CampaignTeam_campaignId_isActive_idx" ON "CampaignTeam"("campaignId", "isActive");

-- CreateIndex
CREATE INDEX "CampaignTeam_teamId_isActive_idx" ON "CampaignTeam"("teamId", "isActive");

-- CreateIndex
CREATE INDEX "CampaignLead_campaignId_status_idx" ON "CampaignLead"("campaignId", "status");

-- CreateIndex
CREATE INDEX "CampaignLead_campaignId_isActive_idx" ON "CampaignLead"("campaignId", "isActive");

-- CreateIndex
CREATE INDEX "CampaignLead_leadId_idx" ON "CampaignLead"("leadId");

-- CreateIndex
CREATE INDEX "CampaignLead_addedAt_idx" ON "CampaignLead"("addedAt");

-- CreateIndex
CREATE UNIQUE INDEX "CampaignRule_campaignId_key" ON "CampaignRule"("campaignId");

-- CreateIndex
CREATE INDEX "CampaignSchedule_campaignId_isEnabled_idx" ON "CampaignSchedule"("campaignId", "isEnabled");

-- CreateIndex
CREATE UNIQUE INDEX "CampaignSchedule_campaignId_dayOfWeek_key" ON "CampaignSchedule"("campaignId", "dayOfWeek");

-- CreateIndex
CREATE INDEX "CallingScript_campaignId_isActive_idx" ON "CallingScript"("campaignId", "isActive");

-- CreateIndex
CREATE INDEX "CallingScript_campaignId_version_idx" ON "CallingScript"("campaignId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "CallingScript_campaignId_version_key" ON "CallingScript"("campaignId", "version");

-- AddForeignKey
ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignAgent" ADD CONSTRAINT "CampaignAgent_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignAgent" ADD CONSTRAINT "CampaignAgent_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignAgent" ADD CONSTRAINT "CampaignAgent_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignTeam" ADD CONSTRAINT "CampaignTeam_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignTeam" ADD CONSTRAINT "CampaignTeam_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignTeam" ADD CONSTRAINT "CampaignTeam_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignLead" ADD CONSTRAINT "CampaignLead_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignLead" ADD CONSTRAINT "CampaignLead_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignLead" ADD CONSTRAINT "CampaignLead_addedById_fkey" FOREIGN KEY ("addedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignRule" ADD CONSTRAINT "CampaignRule_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignSchedule" ADD CONSTRAINT "CampaignSchedule_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallingScript" ADD CONSTRAINT "CallingScript_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallingScript" ADD CONSTRAINT "CallingScript_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallingScript" ADD CONSTRAINT "CallingScript_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Prevent duplicate active associations (soft-removal rows stay for history).
CREATE UNIQUE INDEX "CampaignAgent_active_unique"
  ON "CampaignAgent"("campaignId", "agentId") WHERE "isActive" = true;
CREATE UNIQUE INDEX "CampaignTeam_active_unique"
  ON "CampaignTeam"("campaignId", "teamId") WHERE "isActive" = true;
CREATE UNIQUE INDEX "CampaignLead_active_unique"
  ON "CampaignLead"("campaignId", "leadId") WHERE "isActive" = true;
