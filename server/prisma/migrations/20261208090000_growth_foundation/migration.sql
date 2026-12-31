-- CreateEnum
CREATE TYPE "GrowthChannel" AS ENUM ('PHONE', 'WHATSAPP', 'MESSENGER', 'INSTAGRAM', 'WALK_IN', 'REFERRAL', 'OTHER');

-- CreateEnum
CREATE TYPE "GrowthLeadStatus" AS ENUM ('NEW', 'INTERESTED', 'APPOINTMENT_REQUESTED', 'APPOINTMENT_CONFIRMED', 'VISITED', 'NOT_INTERESTED', 'FOLLOW_UP', 'HUMAN_SUPPORT');

-- CreateEnum
CREATE TYPE "GrowthKnowledgeCategory" AS ENUM ('CLINIC', 'LOCATION', 'CONTACT', 'HOURS', 'SERVICE', 'FAQ', 'OBJECTION', 'OFFER', 'BOOKING_POLICY', 'INTAKE', 'STAFF', 'MARKETING', 'OTHER');

-- CreateEnum
CREATE TYPE "GrowthKnowledgeStatus" AS ENUM ('DRAFT', 'APPROVED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "GrowthQuestionStatus" AS ENUM ('OPEN', 'ANSWERED', 'DISMISSED');

-- CreateTable
CREATE TABLE "growth_services" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "audience" TEXT,
    "valueProposition" TEXT,
    "approach" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "growth_services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "growth_service_items" (
    "growthServiceId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "publishPrice" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "growth_service_items_pkey" PRIMARY KEY ("growthServiceId","serviceId")
);

-- CreateTable
CREATE TABLE "growth_knowledge" (
    "id" TEXT NOT NULL,
    "category" "GrowthKnowledgeCategory" NOT NULL,
    "title" TEXT NOT NULL,
    "question" TEXT,
    "content" TEXT NOT NULL,
    "growthServiceId" TEXT,
    "status" "GrowthKnowledgeStatus" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT,
    "updatedById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "growth_knowledge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "growth_leads" (
    "id" TEXT NOT NULL,
    "fullName" TEXT,
    "phone" TEXT,
    "source" "GrowthChannel" NOT NULL,
    "sourceDetail" TEXT,
    "growthServiceId" TEXT,
    "status" "GrowthLeadStatus" NOT NULL DEFAULT 'NEW',
    "interest" INTEGER,
    "requestedAt" TIMESTAMP(3),
    "requestNote" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "visitedAt" TIMESTAMP(3),
    "agentNotes" TEXT,
    "notes" TEXT,
    "lostReason" TEXT,
    "assignedToId" TEXT,
    "patientId" TEXT,
    "appointmentId" TEXT,
    "firstContactAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastContactAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "nextFollowUpAt" TIMESTAMP(3),
    "followUpAttempts" INTEGER NOT NULL DEFAULT 0,
    "doNotContact" BOOLEAN NOT NULL DEFAULT false,
    "doNotContactAt" TIMESTAMP(3),
    "marketingConsent" BOOLEAN NOT NULL DEFAULT false,
    "consentAt" TIMESTAMP(3),
    "mergedIntoId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "growth_leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "growth_lead_identities" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "channel" "GrowthChannel" NOT NULL,
    "externalId" TEXT NOT NULL,
    "displayName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "growth_lead_identities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "growth_lead_activities" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "channel" "GrowthChannel",
    "body" TEXT,
    "meta" JSONB,
    "actor" TEXT,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "growth_lead_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "growth_questions" (
    "id" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "context" TEXT,
    "channel" "GrowthChannel",
    "leadId" TEXT,
    "growthServiceId" TEXT,
    "status" "GrowthQuestionStatus" NOT NULL DEFAULT 'OPEN',
    "askedCount" INTEGER NOT NULL DEFAULT 1,
    "knowledgeId" TEXT,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "growth_questions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "growth_services_name_key" ON "growth_services"("name");

-- CreateIndex
CREATE INDEX "growth_service_items_serviceId_idx" ON "growth_service_items"("serviceId");

-- CreateIndex
CREATE INDEX "growth_knowledge_status_category_idx" ON "growth_knowledge"("status", "category");

-- CreateIndex
CREATE INDEX "growth_knowledge_growthServiceId_idx" ON "growth_knowledge"("growthServiceId");

-- CreateIndex
CREATE INDEX "growth_leads_phone_idx" ON "growth_leads"("phone");

-- CreateIndex
CREATE INDEX "growth_leads_status_idx" ON "growth_leads"("status");

-- CreateIndex
CREATE INDEX "growth_leads_source_idx" ON "growth_leads"("source");

-- CreateIndex
CREATE INDEX "growth_leads_lastContactAt_idx" ON "growth_leads"("lastContactAt");

-- CreateIndex
CREATE INDEX "growth_leads_assignedToId_idx" ON "growth_leads"("assignedToId");

-- CreateIndex
CREATE INDEX "growth_leads_patientId_idx" ON "growth_leads"("patientId");

-- CreateIndex
CREATE INDEX "growth_leads_mergedIntoId_idx" ON "growth_leads"("mergedIntoId");

-- CreateIndex
CREATE INDEX "growth_lead_identities_leadId_idx" ON "growth_lead_identities"("leadId");

-- CreateIndex
CREATE UNIQUE INDEX "growth_lead_identities_channel_externalId_key" ON "growth_lead_identities"("channel", "externalId");

-- CreateIndex
CREATE INDEX "growth_lead_activities_leadId_createdAt_idx" ON "growth_lead_activities"("leadId", "createdAt");

-- CreateIndex
CREATE INDEX "growth_questions_status_createdAt_idx" ON "growth_questions"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "growth_service_items" ADD CONSTRAINT "growth_service_items_growthServiceId_fkey" FOREIGN KEY ("growthServiceId") REFERENCES "growth_services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "growth_service_items" ADD CONSTRAINT "growth_service_items_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "growth_knowledge" ADD CONSTRAINT "growth_knowledge_growthServiceId_fkey" FOREIGN KEY ("growthServiceId") REFERENCES "growth_services"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "growth_leads" ADD CONSTRAINT "growth_leads_growthServiceId_fkey" FOREIGN KEY ("growthServiceId") REFERENCES "growth_services"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "growth_leads" ADD CONSTRAINT "growth_leads_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "growth_leads" ADD CONSTRAINT "growth_leads_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "growth_leads" ADD CONSTRAINT "growth_leads_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "growth_lead_identities" ADD CONSTRAINT "growth_lead_identities_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "growth_leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "growth_lead_activities" ADD CONSTRAINT "growth_lead_activities_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "growth_leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "growth_questions" ADD CONSTRAINT "growth_questions_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "growth_leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "growth_questions" ADD CONSTRAINT "growth_questions_growthServiceId_fkey" FOREIGN KEY ("growthServiceId") REFERENCES "growth_services"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "growth_questions" ADD CONSTRAINT "growth_questions_knowledgeId_fkey" FOREIGN KEY ("knowledgeId") REFERENCES "growth_knowledge"("id") ON DELETE SET NULL ON UPDATE CASCADE;
