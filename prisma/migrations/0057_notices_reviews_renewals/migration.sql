-- AlterTable
ALTER TABLE "Plan" ADD COLUMN     "renewsAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Rating" ADD COLUMN     "reportedAt" TIMESTAMP(3),
ADD COLUMN     "reportReason" TEXT,
ADD COLUMN     "reportedBy" TEXT,
ADD COLUMN     "reportedByName" TEXT,
ADD COLUMN     "heldAt" TIMESTAMP(3),
ADD COLUMN     "heldReason" TEXT,
ADD COLUMN     "heldByName" TEXT,
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedByName" TEXT;

-- AlterTable
ALTER TABLE "ReferralEarning" ADD COLUMN     "reversedAt" TIMESTAMP(3),
ADD COLUMN     "reversedPence" INTEGER,
ADD COLUMN     "reversalId" TEXT,
ADD COLUMN     "reversedReason" TEXT;

-- CreateTable
CREATE TABLE "OutboundEmail" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "planId" TEXT,
    "kind" TEXT NOT NULL,
    "toEmail" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutboundEmail_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Rating_reportedAt_idx" ON "Rating"("reportedAt");

-- CreateIndex
CREATE INDEX "OutboundEmail_customerId_createdAt_idx" ON "OutboundEmail"("customerId", "createdAt");

-- AlterTable
ALTER TABLE "OutboundSms" ADD COLUMN     "customerId" TEXT;

-- CreateIndex
CREATE INDEX "OutboundSms_customerId_sendAfter_idx" ON "OutboundSms"("customerId", "sendAfter");

-- Texts sent before this column: linked to the customer who has that number in the engineer's book now.
UPDATE "OutboundSms" s SET "customerId" = c."id" FROM "Customer" c
WHERE s."customerId" IS NULL AND c."engineerId" = s."engineerId" AND c."phone" = s."toPhone" AND s."consentBasis" IS DISTINCT FROM 'engineer-account';

-- Engineer terms 6.3.2: the repair reason's button no longer names breakdowns.
UPDATE "VisitReasonContent" SET "label" = 'Repair' WHERE "reason" = 'breakdown' AND "label" = 'Breakdown / repair';

-- Cooling-off ends at the end of the 14th UK day after sign-up (Consumer Contracts Regulations 2013, reg. 30), not sign-up + 14 x 24 hours.
UPDATE "Plan"
SET "coolingOffEndsAt" = (((((("coolingOffEndsAt" - interval '14 days') AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/London')::date + 15)::timestamp AT TIME ZONE 'Europe/London') AT TIME ZONE 'UTC') - interval '1 millisecond'
WHERE "coolingOffEndsAt" IS NOT NULL;
