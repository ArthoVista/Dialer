-- CreateEnum
CREATE TYPE "CallDisposition" AS ENUM ('INTERESTED', 'NOT_INTERESTED', 'CALLBACK_REQUESTED', 'NO_ANSWER', 'BUSY', 'WRONG_NUMBER', 'NOT_REACHABLE', 'CONVERTED', 'OTHER');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'CALL_INITIATED';
ALTER TYPE "AuditAction" ADD VALUE 'CALL_INITIATION_FAILED';
ALTER TYPE "AuditAction" ADD VALUE 'CALL_DISPOSITION_SUBMITTED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LeadActivityType" ADD VALUE 'CALL_PLACED';
ALTER TYPE "LeadActivityType" ADD VALUE 'CALL_DISPOSITION';

-- AlterTable
ALTER TABLE "TelephonyCall" ADD COLUMN     "destinationNumber" VARCHAR(20),
ADD COLUMN     "disposition" "CallDisposition",
ADD COLUMN     "dispositionAt" TIMESTAMP(3),
ADD COLUMN     "dispositionById" UUID,
ADD COLUMN     "dispositionNotes" VARCHAR(2000);

-- CreateIndex
CREATE INDEX "TelephonyCall_disposition_createdAt_idx" ON "TelephonyCall"("disposition", "createdAt");

-- AddForeignKey
ALTER TABLE "TelephonyCall" ADD CONSTRAINT "TelephonyCall_dispositionById_fkey" FOREIGN KEY ("dispositionById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

