-- Stage 11: editable telephony configuration.
-- Additive only. No existing column, row or enum value is changed or removed.

CREATE TYPE "TelephonySettingGroup" AS ENUM ('EXOTEL', 'CALLING', 'RECORDING', 'STORAGE');

ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'TELEPHONY_SETTINGS_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'TELEPHONY_CONNECTION_TESTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'RECORDING_SETTINGS_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'RECORDING_ACTIVATION_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'CALLING_ACTIVATION_CHANGED';

CREATE TABLE "TelephonySetting" (
  "id" UUID NOT NULL,
  "group" "TelephonySettingGroup" NOT NULL,
  "key" VARCHAR(60) NOT NULL,
  "value" TEXT,
  "encryptedValue" TEXT,
  "isSecret" BOOLEAN NOT NULL DEFAULT false,
  "updatedById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TelephonySetting_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TelephonySetting_group_key_key"
  ON "TelephonySetting"("group", "key");
CREATE INDEX "TelephonySetting_group_idx"
  ON "TelephonySetting"("group");
