-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'VACATION_UNLOCK_REQUESTED';
ALTER TYPE "NotificationType" ADD VALUE 'VACATION_UNLOCK_DECIDED';
ALTER TYPE "NotificationType" ADD VALUE 'VACATION_UNLOCKED';

-- CreateTable
CREATE TABLE "VacationUnlockRequest" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "dates" DATE[],
    "reason" TEXT NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'SUBMITTED',
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decisionNote" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "VacationUnlockRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VacationUnlockRequest_companyId_status_idx" ON "VacationUnlockRequest"("companyId", "status");

-- CreateIndex
CREATE INDEX "VacationUnlockRequest_companyId_memberId_idx" ON "VacationUnlockRequest"("companyId", "memberId");

-- AddForeignKey
ALTER TABLE "VacationUnlockRequest" ADD CONSTRAINT "VacationUnlockRequest_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VacationUnlockRequest" ADD CONSTRAINT "VacationUnlockRequest_companyId_memberId_fkey" FOREIGN KEY ("companyId", "memberId") REFERENCES "Member"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VacationUnlockRequest" ADD CONSTRAINT "VacationUnlockRequest_companyId_decidedById_fkey" FOREIGN KEY ("companyId", "decidedById") REFERENCES "Member"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Database rules, as in the other request tables (Prisma ignores CHECKs).
ALTER TABLE "VacationUnlockRequest" ALTER COLUMN "dates" SET NOT NULL;
ALTER TABLE "VacationUnlockRequest" ADD CONSTRAINT "VacationUnlockRequest_dates_check"
  CHECK (cardinality("dates") > 0);
ALTER TABLE "VacationUnlockRequest" ADD CONSTRAINT "VacationUnlockRequest_reason_check"
  CHECK (length(trim("reason")) > 0);
ALTER TABLE "VacationUnlockRequest" ADD CONSTRAINT "VacationUnlockRequest_rejection_note_check"
  CHECK ("status" <> 'REJECTED' OR ("decisionNote" IS NOT NULL AND length(trim("decisionNote")) > 0));
