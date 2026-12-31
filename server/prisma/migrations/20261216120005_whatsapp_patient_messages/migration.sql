-- CreateEnum
CREATE TYPE "WaMessageKind" AS ENUM ('INVOICE_THANKS', 'CAMPAIGN', 'OCCASION', 'BIRTHDAY', 'TEST');

-- CreateEnum
CREATE TYPE "WaMessageCategory" AS ENUM ('SERVICE', 'MARKETING');

-- CreateEnum
CREATE TYPE "WaMessageStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'CANCELLED', 'SKIPPED');

-- AlterTable
ALTER TABLE "patients" ADD COLUMN     "waConsentSource" TEXT DEFAULT 'تلقائي عند التسجيل',
ADD COLUMN     "waMarketingConsent" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "waMarketingConsentAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "waMarketingRevokedAt" TIMESTAMP(3),
ADD COLUMN     "waServiceConsent" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "waServiceConsentAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "waServiceRevokedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "wa_messages" (
    "id" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "kind" "WaMessageKind" NOT NULL,
    "category" "WaMessageCategory" NOT NULL,
    "patientId" TEXT,
    "invoiceId" TEXT,
    "phone" TEXT,
    "templateName" TEXT NOT NULL,
    "templateLanguage" TEXT NOT NULL,
    "params" JSONB NOT NULL,
    "body" TEXT NOT NULL,
    "status" "WaMessageStatus" NOT NULL DEFAULT 'PENDING',
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "platformId" TEXT,
    "sentAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "readAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wa_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "wa_messages_dedupeKey_key" ON "wa_messages"("dedupeKey");

-- CreateIndex
CREATE UNIQUE INDEX "wa_messages_platformId_key" ON "wa_messages"("platformId");

-- CreateIndex
CREATE INDEX "wa_messages_status_nextAttemptAt_idx" ON "wa_messages"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "wa_messages_patientId_createdAt_idx" ON "wa_messages"("patientId", "createdAt");

-- CreateIndex
CREATE INDEX "wa_messages_invoiceId_idx" ON "wa_messages"("invoiceId");

-- CreateIndex
CREATE INDEX "wa_messages_createdAt_idx" ON "wa_messages"("createdAt");

-- AddForeignKey
ALTER TABLE "wa_messages" ADD CONSTRAINT "wa_messages_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wa_messages" ADD CONSTRAINT "wa_messages_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Patients registered before WhatsApp: agreed from their registration (clinic policy).
UPDATE "patients" SET "waServiceConsentAt" = "createdAt", "waMarketingConsentAt" = "createdAt";
