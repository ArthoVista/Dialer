-- CreateEnum
CREATE TYPE "TelephonyProviderName" AS ENUM ('EXOTEL');

-- CreateEnum
CREATE TYPE "TelephonyConnectionStatus" AS ENUM ('NOT_CONFIGURED', 'DISCONNECTED', 'CONNECTING', 'CONNECTED', 'ERROR');

-- CreateEnum
CREATE TYPE "TelephonyCallDirection" AS ENUM ('OUTBOUND', 'INBOUND');

-- CreateEnum
CREATE TYPE "TelephonyCallStatus" AS ENUM ('INITIATED', 'QUEUED', 'RINGING', 'IN_PROGRESS', 'ANSWERED', 'COMPLETED', 'FAILED', 'BUSY', 'NO_ANSWER', 'CANCELED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "TelephonyWebhookStatus" AS ENUM ('RECEIVED', 'PROCESSED', 'IGNORED', 'FAILED', 'DUPLICATE');

-- CreateEnum
CREATE TYPE "CallRecordingStatus" AS ENUM ('PENDING', 'AVAILABLE', 'FAILED', 'EXPIRED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'TELEPHONY_HEALTH_CHECKED';
ALTER TYPE "AuditAction" ADD VALUE 'TELEPHONY_TEST_CALL_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'TELEPHONY_TEST_CALL_FAILED';

-- CreateTable
CREATE TABLE "TelephonyProvider" (
    "id" UUID NOT NULL,
    "name" "TelephonyProviderName" NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT false,
    "connectionStatus" "TelephonyConnectionStatus" NOT NULL DEFAULT 'NOT_CONFIGURED',
    "lastHealthCheckAt" TIMESTAMP(3),
    "lastHealthCheckOk" BOOLEAN,
    "lastHealthCheckNote" VARCHAR(300),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TelephonyProvider_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentTelephonySession" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "providerId" UUID NOT NULL,
    "providerAgentRef" VARCHAR(128),
    "connectionStatus" "TelephonyConnectionStatus" NOT NULL DEFAULT 'DISCONNECTED',
    "connectedAt" TIMESTAMP(3),
    "disconnectedAt" TIMESTAMP(3),
    "lastHeartbeatAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgentTelephonySession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TelephonyCall" (
    "id" UUID NOT NULL,
    "providerId" UUID NOT NULL,
    "providerCallId" VARCHAR(64),
    "agentId" UUID,
    "leadId" UUID,
    "campaignId" UUID,
    "initiatedById" UUID,
    "direction" "TelephonyCallDirection" NOT NULL DEFAULT 'OUTBOUND',
    "status" "TelephonyCallStatus" NOT NULL DEFAULT 'INITIATED',
    "isTestCall" BOOLEAN NOT NULL DEFAULT false,
    "startedAt" TIMESTAMP(3),
    "answeredAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "durationSeconds" INTEGER,
    "failureReason" VARCHAR(300),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TelephonyCall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TelephonyWebhookEvent" (
    "id" UUID NOT NULL,
    "providerId" UUID NOT NULL,
    "callId" UUID,
    "providerEventId" VARCHAR(255) NOT NULL,
    "providerCallId" VARCHAR(64),
    "eventType" VARCHAR(64) NOT NULL,
    "status" "TelephonyWebhookStatus" NOT NULL DEFAULT 'RECEIVED',
    "processingError" VARCHAR(300),
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TelephonyWebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallRecording" (
    "id" UUID NOT NULL,
    "callId" UUID NOT NULL,
    "providerRef" VARCHAR(255),
    "status" "CallRecordingStatus" NOT NULL DEFAULT 'PENDING',
    "durationSeconds" INTEGER,
    "availableAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CallRecording_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TelephonyProvider_name_key" ON "TelephonyProvider"("name");

-- CreateIndex
CREATE INDEX "TelephonyProvider_connectionStatus_idx" ON "TelephonyProvider"("connectionStatus");

-- CreateIndex
CREATE INDEX "AgentTelephonySession_providerId_connectionStatus_idx" ON "AgentTelephonySession"("providerId", "connectionStatus");

-- CreateIndex
CREATE INDEX "AgentTelephonySession_userId_idx" ON "AgentTelephonySession"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "AgentTelephonySession_userId_providerId_key" ON "AgentTelephonySession"("userId", "providerId");

-- CreateIndex
CREATE INDEX "TelephonyCall_providerCallId_idx" ON "TelephonyCall"("providerCallId");

-- CreateIndex
CREATE INDEX "TelephonyCall_agentId_createdAt_idx" ON "TelephonyCall"("agentId", "createdAt");

-- CreateIndex
CREATE INDEX "TelephonyCall_status_createdAt_idx" ON "TelephonyCall"("status", "createdAt");

-- CreateIndex
CREATE INDEX "TelephonyCall_createdAt_idx" ON "TelephonyCall"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "TelephonyCall_providerId_providerCallId_key" ON "TelephonyCall"("providerId", "providerCallId");

-- CreateIndex
CREATE INDEX "TelephonyWebhookEvent_providerCallId_idx" ON "TelephonyWebhookEvent"("providerCallId");

-- CreateIndex
CREATE INDEX "TelephonyWebhookEvent_status_receivedAt_idx" ON "TelephonyWebhookEvent"("status", "receivedAt");

-- CreateIndex
CREATE INDEX "TelephonyWebhookEvent_receivedAt_idx" ON "TelephonyWebhookEvent"("receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "TelephonyWebhookEvent_providerId_providerEventId_key" ON "TelephonyWebhookEvent"("providerId", "providerEventId");

-- CreateIndex
CREATE INDEX "CallRecording_status_idx" ON "CallRecording"("status");

-- CreateIndex
CREATE INDEX "CallRecording_availableAt_idx" ON "CallRecording"("availableAt");

-- CreateIndex
CREATE UNIQUE INDEX "CallRecording_callId_providerRef_key" ON "CallRecording"("callId", "providerRef");

-- AddForeignKey
ALTER TABLE "AgentTelephonySession" ADD CONSTRAINT "AgentTelephonySession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentTelephonySession" ADD CONSTRAINT "AgentTelephonySession_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "TelephonyProvider"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelephonyCall" ADD CONSTRAINT "TelephonyCall_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "TelephonyProvider"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelephonyCall" ADD CONSTRAINT "TelephonyCall_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelephonyCall" ADD CONSTRAINT "TelephonyCall_initiatedById_fkey" FOREIGN KEY ("initiatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelephonyCall" ADD CONSTRAINT "TelephonyCall_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelephonyCall" ADD CONSTRAINT "TelephonyCall_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelephonyWebhookEvent" ADD CONSTRAINT "TelephonyWebhookEvent_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "TelephonyProvider"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelephonyWebhookEvent" ADD CONSTRAINT "TelephonyWebhookEvent_callId_fkey" FOREIGN KEY ("callId") REFERENCES "TelephonyCall"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallRecording" ADD CONSTRAINT "CallRecording_callId_fkey" FOREIGN KEY ("callId") REFERENCES "TelephonyCall"("id") ON DELETE CASCADE ON UPDATE CASCADE;
