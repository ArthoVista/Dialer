-- Stage 10: call recording lifecycle, private storage metadata and retention.
-- Additive only. Existing rows keep their status. Nothing is deleted.

-- Extend the recording status enum without removing legacy values.
ALTER TYPE "CallRecordingStatus" ADD VALUE IF NOT EXISTS 'NOT_AVAILABLE';
ALTER TYPE "CallRecordingStatus" ADD VALUE IF NOT EXISTS 'PROCESSING';
ALTER TYPE "CallRecordingStatus" ADD VALUE IF NOT EXISTS 'DELETED';

-- Audit actions for recording access and cleanup.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'RECORDING_STORED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'RECORDING_PLAYED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'RECORDING_DOWNLOADED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'RECORDING_DELETED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'RECORDING_PROCESSING_FAILED';

ALTER TABLE "CallRecording"
  ADD COLUMN "segmentIndex" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "storageProvider" VARCHAR(32),
  ADD COLUMN "storageKey" VARCHAR(512),
  ADD COLUMN "mimeType" VARCHAR(64),
  ADD COLUMN "fileSizeBytes" INTEGER,
  ADD COLUMN "recordedAt" TIMESTAMP(3),
  ADD COLUMN "processingStartedAt" TIMESTAMP(3),
  ADD COLUMN "lastRetrievalAttemptAt" TIMESTAMP(3),
  ADD COLUMN "retrievalAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "failureReason" VARCHAR(300),
  ADD COLUMN "retentionExpiresAt" TIMESTAMP(3),
  ADD COLUMN "deletedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "CallRecording_storageKey_key" ON "CallRecording"("storageKey");
CREATE INDEX "CallRecording_retentionExpiresAt_idx" ON "CallRecording"("retentionExpiresAt");
